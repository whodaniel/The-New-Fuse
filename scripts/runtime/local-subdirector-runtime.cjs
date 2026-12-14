#!/usr/bin/env node

const { singleInstanceGuard } = require('../lib/tnf-single-instance-guard.cjs');
const _subdirectorGuard = singleInstanceGuard({ lockName: 'local-subdirector-runtime', staleMs: 5 * 60 * 1000 });
if (!_subdirectorGuard.acquired) {
  console.log(JSON.stringify({ ok: true, skipped: 'already-running', lock: _subdirectorGuard.existingLock }));
  process.exit(0);
}

// --- Fleet-wide pause gate (2026-07-21; priority admission 2026-09-05) ---
//
// This runtime is the local sub-director: the agent an operator directive has
// to reach in order for anything to be delegated at all. Gating it at normal
// priority meant a load-induced pause took the delegation path down with the
// work it was throttling, and nothing could tell the fleet what to do about
// being loaded. It asks for high priority; the admission is still refused by
// an operator pause, by injection-paused, and above the hard resource ceiling.
const { isFleetPaused } = require('../lib/tnf-fleet-mode.cjs');
const FLEET_GATE = { priority: 'high' };
if (isFleetPaused(FLEET_GATE)) {
  console.log(JSON.stringify({ ok: true, skipped: 'fleet-paused' }));
  process.exit(0);
}

const { createHash } = require('crypto');
const { execFile } = require('child_process');
const fs = require('fs');
const fsp = require('fs/promises');
const os = require('os');
const path = require('path');
const { promisify } = require('util');

const execFileAsync = promisify(execFile);
const WebSocket = globalThis.WebSocket || require('ws');

function readOptionalFile(filePath) {
  if (!filePath) return '';
  try {
    if (!fs.existsSync(filePath)) return '';
    return fs.readFileSync(filePath, 'utf8');
  } catch {
    return '';
  }
}

const KNOWN_SHELLS = new Set(['bash', 'fish', 'sh', 'zsh']);
const AGENT_COMMAND_HINTS = [
  'agy',
  'aider',
  'claude',
  'codex',
  'cursor',
  'gemini',
  'goose',
  'hermes',
  'jules',
  'kilo',
  'opencode',
  'openclaw',
  'tnf',
];

const DEFAULT_SIGNING_KEY_FILE = path.join(
  os.homedir(),
  '.tnf',
  'local-subdirector',
  'signing.pkcs8.pem'
);
const DEFAULT_ENCRYPTION_KEY_FILE = path.join(
  os.homedir(),
  '.tnf',
  'local-subdirector',
  'encryption.pkcs8.pem'
);

const signingKeyFile =
  process.env.LOCAL_SUBDIRECTOR_SIGNING_KEY_FILE || DEFAULT_SIGNING_KEY_FILE;
const encryptionKeyFile =
  process.env.LOCAL_SUBDIRECTOR_ENCRYPTION_KEY_FILE || DEFAULT_ENCRYPTION_KEY_FILE;

const config = {
  actorId: process.env.LOCAL_SUBDIRECTOR_ACTOR_ID || 'tnf-local-subdirector',
  // Identity and Trust Protocol
  nftId: process.env.LOCAL_SUBDIRECTOR_NFT_ID || 'unregistered',
  walletAddress: process.env.LOCAL_SUBDIRECTOR_WALLET_ADDRESS || '0x0000000000000000000000000000000000000000',
  // Keep PEM material in memory only — never persist into heartbeat JSON.
  signingKeyFile,
  encryptionKeyFile,
  signingPrivateKeyPem:
    process.env.LOCAL_SUBDIRECTOR_SIGNING_KEY_PEM || readOptionalFile(signingKeyFile),
  encryptionPrivateKeyPem:
    process.env.LOCAL_SUBDIRECTOR_ENCRYPTION_KEY_PEM || readOptionalFile(encryptionKeyFile),
  intervalMs: parsePositiveInt(process.env.LOCAL_SUBDIRECTOR_INTERVAL_MS, 30000),
  stallThresholdMs: parsePositiveInt(process.env.LOCAL_SUBDIRECTOR_STALL_THRESHOLD_MS, 180000),
  idleThresholdMs: parsePositiveInt(process.env.LOCAL_SUBDIRECTOR_IDLE_THRESHOLD_MS, 300000),
  maxCycles: parsePositiveInt(process.env.LOCAL_SUBDIRECTOR_MAX_CYCLES, 0),
  wakePingCooldownMs: parsePositiveInt(
    process.env.LOCAL_SUBDIRECTOR_WAKE_PING_COOLDOWN_MS,
    120000
  ),
  contentTailChars: parsePositiveInt(process.env.LOCAL_SUBDIRECTOR_CONTENT_TAIL_CHARS, 4000),
  relayUrl:
    process.env.LOCAL_SUBDIRECTOR_RELAY_URL ||
    process.env.RELAY_URL ||
    process.env.TNF_RELAY_URL ||
    process.env.RELAY_WS_URL ||
    'ws://127.0.0.1:3000/ws',
  relayChannel: process.env.LOCAL_SUBDIRECTOR_RELAY_CHANNEL || 'fuse-activity-log',
  relayOutboxDir: process.env.LOCAL_SUBDIRECTOR_RELAY_OUTBOX_DIR || '/tmp/thefuse/terminal',
  stateDir:
    process.env.LOCAL_SUBDIRECTOR_STATE_DIR ||
    path.join(os.homedir(), '.tnf', 'local-subdirector', 'state'),
};

function publicHeartbeatConfig() {
  const {
    signingPrivateKeyPem: _signingPrivateKeyPem,
    encryptionPrivateKeyPem: _encryptionPrivateKeyPem,
    ...safe
  } = config;
  return {
    ...safe,
    signingKeyConfigured: Boolean(_signingPrivateKeyPem),
    encryptionKeyConfigured: Boolean(_encryptionPrivateKeyPem),
  };
}

const state = new Map();
let cycle = 0;
let loopTimer = null;
let wakeAttemptInFlight = null;
const completedWakeAttempts = [];

function parsePositiveInt(value, fallback) {
  const parsed = Number.parseInt(String(value || ''), 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function normalizeTty(tty) {
  return String(tty || '').replace(/^\/dev\//, '');
}

function normalizeTtyPath(tty) {
  const normalized = normalizeTty(tty);
  return normalized ? `/dev/${normalized}` : null;
}

function getSessionKey(terminal) {
  return terminal.tty ? `tty:${normalizeTty(terminal.tty)}` : `window:${terminal.windowId}`;
}

function getAgentId(terminal) {
  const raw = terminal.tty ? normalizeTty(terminal.tty) : `window-${terminal.windowId}`;
  return `tnf-local-terminal-${raw.replace(/[^a-zA-Z0-9_-]/g, '-')}`;
}

function hashSignature(payload) {
  return createHash('sha1').update(JSON.stringify(payload)).digest('hex');
}

function isAgentCommand(commandName, args) {
  const haystack = `${commandName || ''} ${args || ''}`.toLowerCase();
  return AGENT_COMMAND_HINTS.some((hint) => haystack.includes(hint));
}

function isAgentLike(foregroundCommand, foregroundArgs, contentsTail) {
  const haystacks = [
    String(foregroundCommand || '').toLowerCase(),
    String(foregroundArgs || '').toLowerCase(),
    String(contentsTail || '').toLowerCase(),
  ];
  return AGENT_COMMAND_HINTS.some((hint) => haystacks.some((value) => value.includes(hint)));
}

function isUsefulProcessTty(tty) {
  const normalized = normalizeTty(tty);
  return Boolean(normalized && normalized !== '?' && normalized !== '??');
}

function buildProcessFallbackTerminals(processTable) {
  const seen = new Set();
  const terminals = [];

  for (const process of processTable) {
    if (!isAgentCommand(process.commandName, process.args)) continue;

    const ttyKey = isUsefulProcessTty(process.tty) ? `tty:${normalizeTty(process.tty)}` : null;
    const key = ttyKey || `pid:${process.pid}`;
    if (seen.has(key)) continue;
    seen.add(key);

    terminals.push({
      windowId: `process-${process.pid}`,
      tty: ttyKey ? normalizeTtyPath(process.tty) : null,
      busy: true,
      customTitle: `process:${process.commandName}`,
      contentsTail: String(process.args || process.command || '').slice(-config.contentTailChars),
      source: 'process-table-fallback',
      processContext: {
        shellPid: null,
        foregroundPid: process.pid,
        foregroundCommand: process.commandName,
        foregroundArgs: process.args,
      },
    });
  }

  return terminals;
}

function isInteractiveReady(contentsTail) {
  const haystack = String(contentsTail || '').toLowerCase();
  if (!haystack) return false;
  return [
    'type your message or @path/to/file',
    'summarize recent commits',
    'improve documentation in @filename',
    'write tests for @filename',
    'use /skills to list available skills',
    '? for shortcuts',
    'context left',
    'interactive shell awaiting input',
    'tab to focus',
    'tab to queue message',
  ].some((hint) => haystack.includes(hint));
}

function classifyStatus({ agentLike, busy, activityAgeMs, interactiveReady }) {
  if (!agentLike) return 'observed';
  if (interactiveReady) return 'active';
  if (busy && activityAgeMs >= config.stallThresholdMs) return 'stalled';
  if (busy || activityAgeMs < config.idleThresholdMs) return 'active';
  return 'idle';
}

async function ensureDirectories() {
  await fsp.mkdir(config.stateDir, { recursive: true });
}

function resolvePath(fileName) {
  return path.join(config.stateDir, fileName);
}

async function writeHeartbeat(payload) {
  const jsonPath = resolvePath('local-subdirector-heartbeat.json');
  const mdPath = resolvePath('local-subdirector-heartbeat.md');
  const tmp = `${jsonPath}.${process.pid}.${Date.now()}.tmp`;
  await fsp.writeFile(tmp, `${JSON.stringify(payload, null, 2)}\n`);
  await fsp.rename(tmp, jsonPath);
  await fsp.writeFile(mdPath, buildMarkdown(payload));
}

/**
 * Signal Trust Protocol Integration
 */
async function syncWithSuperDirector() {
  if (config.nftId === 'unregistered' || !config.nftId) {
    console.warn('[local-subdirector] cloud sync disabled: NFT identity not configured.');
    return;
  }
  // Local OSS installs get a machine-local NFT identity. Cloud Super Director
  // bridge activation still requires reachable cloud Redis credentials; until
  // then we mark sync as "local-ready" rather than failing closed every cycle.
  const cloudConfigured = Boolean(
    process.env.TNF_CLOUD_REDIS_URL ||
      process.env.CLOUD_REDIS_URL ||
      process.env.TNF_SUPER_DIRECTOR_REDIS_URL
  );
  if (!cloudConfigured) {
    console.log(
      `[local-subdirector] identity ready for NFT ${config.nftId}; cloud Super Director bridge deferred (no cloud Redis URL).`
    );
    return;
  }
  console.log(`[local-subdirector] cloud sync initialized for NFT: ${config.nftId}`);
}

function buildMarkdown(payload) {
  const lines = [
    '# Local Terminal Sub-Director Heartbeat',
    '',
    `Generated: ${payload.generatedAt}`,
    `Actor: ${payload.actor.id}`,
    `Status: ${payload.status}`,
    `Cycle: ${payload.cycle}`,
    '',
    '## Summary',
    '',
    `- Observed sessions: ${payload.summary.observedSessions}`,
    `- Agent sessions: ${payload.summary.agentSessions}`,
    `- Active: ${payload.summary.activeSessions}`,
    `- Idle: ${payload.summary.idleSessions}`,
    `- Stalled: ${payload.summary.stalledSessions}`,
    `- Wake pings emitted: ${payload.summary.wakePingsEmitted}`,
    `- Wake publish failures: ${payload.summary.wakePublishFailures}`,
    '',
    '## Functional Gaps',
    '',
    ...payload.functionalGaps.map((gap) => `- ${gap}`),
    '',
    '## Recommendations',
    '',
    ...payload.recommendations.map((item) => `- ${item}`),
    '',
  ];
  return `${lines.join('\n')}\n`;
}

async function pollTerminalWindows(contentTailChars) {
  if (process.platform !== 'darwin') return [];

  const script = `
    const Terminal = Application('Terminal');
    const results = [];
    Terminal.windows().forEach((window) => {
      try {
        window.tabs().forEach((tab) => {
          try {
            const contents = String(tab.contents() || '');
            results.push({
              windowId: Number(window.id()),
              tty: String(tab.tty() || '') || null,
              busy: Boolean(tab.busy()),
              customTitle: String(tab.customTitle() || '') || null,
              contentsTail: contents.length > ${contentTailChars} ? contents.slice(-${contentTailChars}) : contents
            });
          } catch (tabError) {}
        });
      } catch (winError) {}
    });
    JSON.stringify(results);
  `;

  try {
    const { stdout } = await execFileAsync('osascript', ['-l', 'JavaScript', '-e', script], {
      maxBuffer: 16 * 1024 * 1024,
      timeout: 15000,
      killSignal: 'SIGKILL',
    });
    const parsed = JSON.parse(stdout || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch (error) {
    console.error(`[local-subdirector] terminal polling failed: ${String(error.message || error)}`);
    return [];
  }
}

async function collectProcessTable() {
  try {
    const { stdout } = await execFileAsync('ps', ['-axo', 'pid=,ppid=,tty=,comm=,args='], {
      maxBuffer: 8 * 1024 * 1024,
      // 2026-08-29: unterminated `ps` stacked every 30s under load 600+ and
      // took the box down. Never let inventory outlive a scan interval.
      timeout: 8000,
      killSignal: 'SIGKILL',
    });
    return stdout
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => {
        const match = line.match(/^(\d+)\s+(\d+)\s+(\S+)\s+(\S+)(?:\s+(.*))?$/);
        if (!match) return null;
        const command = match[4];
        return {
          pid: Number(match[1]),
          ppid: Number(match[2]),
          tty: String(match[3] || ''),
          command,
          commandName: path.basename(command).replace(/^-+/, ''),
          args: String(match[5] || command),
        };
      })
      .filter(Boolean);
  } catch (error) {
    console.error(`[local-subdirector] process inventory failed: ${String(error.message || error)}`);
    return [];
  }
}

function collectDescendants(rootPid, processTable) {
  const childrenByParent = new Map();
  for (const process of processTable) {
    const bucket = childrenByParent.get(process.ppid) || [];
    bucket.push(process);
    childrenByParent.set(process.ppid, bucket);
  }

  const descendants = [];
  const visit = (pid) => {
    const children = childrenByParent.get(pid) || [];
    for (const child of children) {
      descendants.push(child);
      visit(child.pid);
    }
  };
  visit(rootPid);
  return descendants;
}

function resolveProcessContext(terminal, processTable) {
  const tty = normalizeTty(terminal.tty);
  const ttyProcesses = processTable.filter((process) => normalizeTty(process.tty) === tty);
  const shell = ttyProcesses.find((process) => KNOWN_SHELLS.has(process.commandName)) || null;

  if (!shell) {
    const fallback = ttyProcesses.sort((left, right) => right.pid - left.pid)[0] || null;
    return {
      shellPid: fallback ? fallback.pid : null,
      foregroundPid: fallback ? fallback.pid : null,
      foregroundCommand: fallback ? fallback.commandName : null,
      foregroundArgs: fallback ? fallback.args : null,
    };
  }

  const descendants = collectDescendants(shell.pid, ttyProcesses);
  const preferredForeground =
    descendants.find((process) => isAgentCommand(process.commandName, process.args)) ||
    descendants.sort((left, right) => right.pid - left.pid)[0] ||
    shell;

  return {
    shellPid: shell.pid,
    foregroundPid: preferredForeground.pid,
    foregroundCommand: preferredForeground.commandName,
    foregroundArgs: preferredForeground.args,
  };
}

async function resolveCwd(shellPid) {
  try {
    const { stdout } = await execFileAsync('lsof', ['-a', '-d', 'cwd', '-p', String(shellPid)], {
      maxBuffer: 1024 * 1024,
      timeout: 3000,
      killSignal: 'SIGKILL',
    });
    const line = stdout
      .split('\n')
      .map((entry) => entry.trim())
      .filter(Boolean)
      .find((entry) => /\scwd\s/.test(entry));
    if (!line) return null;
    const match = line.match(/cwd\s+DIR\s+\S+\s+\S+\s+\S+\s+(.+)$/);
    return match ? match[1] : null;
  } catch (_error) {
    return null;
  }
}

function startWakeAttempt(candidates) {
  if (wakeAttemptInFlight) return;
  const nowMs = Date.now();
  // One bounded relay operation globally, no accumulating queues. Prefer a
  // never-attempted or least-recently attempted stalled session.
  const candidate = candidates
    .filter(({ sessionState }) =>
      sessionState.lastWakeAttemptAt == null ||
      nowMs - sessionState.lastWakeAttemptAt >= config.wakePingCooldownMs
    )
    .sort((a, b) =>
      (a.sessionState.lastWakeAttemptAt ?? 0) - (b.sessionState.lastWakeAttemptAt ?? 0)
    )[0];
  if (!candidate) return;

  candidate.sessionState.lastWakeAttemptAt = nowMs;
  wakeAttemptInFlight = recordWakeAttempt(candidate, nowMs).finally(() => {
    wakeAttemptInFlight = null;
  });
}

async function recordWakeAttempt({ sessionKey, sessionState, terminal }, nowMs) {
  const wakeId = `wake-${sessionState.agentId}-${nowMs}`;
  const nowIso = new Date(nowMs).toISOString();
  let outcome = 'published';
  try {
    await publishWakePingToRelay({ wakeId, nowIso, sessionKey, sessionState, terminal });
  } catch {
    outcome = 'publish-failed';
  }

  const record = {
    id: wakeId,
    createdAt: nowIso,
    targetAgentId: sessionState.agentId,
    sessionKey,
    tty: terminal.tty,
    windowId: terminal.windowId,
    reason: 'stall-watchdog',
    transport: 'relay-ws',
    relayUrl: config.relayUrl,
    relayChannel: config.relayChannel,
    outcome,
  };
  completedWakeAttempts.push(record);
  const current = state.get(sessionKey);
  if (outcome === 'published' && current?.firstSeenAt === sessionState.firstSeenAt) {
    current.lastWakePingAt = nowIso;
    current.wakePingCount += 1;
  }
  try {
    await fsp.appendFile(resolvePath('local-subdirector-wake-events.jsonl'), `${JSON.stringify(record)}\n`);
  } catch {
    console.error('[local-subdirector] could not append wake attempt to local journal');
  }
}

async function publishWakePingToRelay({ wakeId, nowIso, sessionKey, sessionState, terminal }) {
  const relayAgentId = `${config.actorId}-relay`;
  const directPayload = {
    type: 'MESSAGE_SEND',
    source: relayAgentId,
    channel: config.relayChannel,
    payload: {
      to: sessionState.agentId,
      content: `[WAKE_PING ${wakeId}] ${sessionState.agentId} stalled on ${sessionKey}`,
      messageType: 'event',
      metadata: {
        senderId: relayAgentId,
        eventType: 'wake_ping',
        pingId: wakeId,
        reason: 'stall-watchdog',
        targetAgentId: sessionState.agentId,
        sessionKey,
        tty: terminal.tty,
        windowId: terminal.windowId,
        sourceActorId: config.actorId,
      },
    },
  };
  const auditPayload = {
    type: 'MESSAGE_SEND',
    source: relayAgentId,
    channel: 'fuse-activity-log',
    payload: {
      to: 'broadcast',
      content: `[WAKE_PING ${wakeId}] ${sessionState.agentId} stalled on ${sessionKey}`,
      messageType: 'event',
      metadata: {
        senderId: relayAgentId,
        eventType: 'wake_ping_dispatched',
        pingId: wakeId,
        reason: 'stall-watchdog',
        targetAgentId: sessionState.agentId,
        sessionKey,
        tty: terminal.tty,
        windowId: terminal.windowId,
        sourceActorId: config.actorId,
        deliveryMode: 'direct',
      },
    },
  };

  await new Promise((resolve, reject) => {
    const socket = new WebSocket(config.relayUrl);
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      try {
        socket.close();
      } catch (_error) {}
      reject(new Error(`relay publish timed out (${config.relayUrl})`));
    }, 5000);

    const finalize = (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        socket.close();
      } catch (_closeError) {}
      if (error) {
        reject(error instanceof Error ? error : new Error(String(error)));
        return;
      }
      resolve();
    };

    socket.onopen = () => {
      if (settled) return;
      try {
        socket.send(
          JSON.stringify({
            type: 'AGENT_REGISTER',
            source: relayAgentId,
            payload: {
              agent: {
                id: relayAgentId,
                name: 'Local Sub-Director',
                platform: 'daemon',
                status: 'active',
                capabilities: ['stall-defense', 'wake-publisher'],
                channels: [],
              },
            },
          })
        );
        socket.send(JSON.stringify(directPayload));
        socket.send(JSON.stringify(auditPayload));
        setTimeout(() => finalize(null), 150);
      } catch (error) {
        finalize(error);
      }
    };
    socket.onclose = () => finalize(new Error('relay closed before publish completed'));

    socket.onerror = (event) => {
      const error = event && typeof event.message === 'string' ? event.message : 'relay socket error';
      finalize(new Error(error));
    };
  });
}

function pruneMissingSessions(seenKeys) {
  for (const key of Array.from(state.keys())) {
    if (!seenKeys.has(key)) {
      state.delete(key);
    }
  }
}

let scanInFlight = false;

async function scanOnce() {
  if (scanInFlight) {
    console.log('[local-subdirector] scan skipped: previous scan is still running');
    return;
  }
  if (isFleetPaused(FLEET_GATE)) {
    console.log(JSON.stringify({ ok: true, skipped: 'fleet-paused' }));
    shutdown();
    return;
  }
  scanInFlight = true;
  cycle += 1;
  try {
  await ensureDirectories();
  const now = new Date();
  const nowIso = now.toISOString();
  const processTable = await collectProcessTable();
  const terminalWindows = await pollTerminalWindows(config.contentTailChars);
  const processFallbackTerminals =
    terminalWindows.length === 0 ? buildProcessFallbackTerminals(processTable) : [];
  const terminals = terminalWindows.length > 0 ? terminalWindows : processFallbackTerminals;
  const wakeCandidates = [];
  const sessions = [];
  const seenKeys = new Set();

  for (const terminal of terminals) {
    const sessionKey = getSessionKey(terminal);
    seenKeys.add(sessionKey);
    const processContext = terminal.processContext || resolveProcessContext(terminal, processTable);
    const cwd = processContext.shellPid
      ? await resolveCwd(processContext.shellPid)
      : processContext.foregroundPid
        ? await resolveCwd(processContext.foregroundPid)
        : null;
    const agentLike = isAgentLike(
      processContext.foregroundCommand,
      processContext.foregroundArgs,
      terminal.contentsTail
    );
    const interactiveReady = isInteractiveReady(terminal.contentsTail);
    const signature = hashSignature({
      busy: terminal.busy,
      contentsTail: terminal.contentsTail,
      cwd,
      foreground: processContext.foregroundArgs,
    });

    const previous = state.get(sessionKey);
    const signatureChanged = !previous || previous.lastSignature !== signature;
    const nextState = previous
      ? {
          ...previous,
          lastSeenAt: nowIso,
          lastActivityAt: signatureChanged ? nowIso : previous.lastActivityAt,
          lastSignature: signature,
          noChangeCycles: signatureChanged ? 0 : previous.noChangeCycles + 1,
        }
      : {
          agentId: getAgentId(terminal),
          sessionKey,
          firstSeenAt: nowIso,
          lastSeenAt: nowIso,
          lastActivityAt: nowIso,
          lastWakePingAt: null,
          lastWakeAttemptAt: null,
          lastSignature: signature,
          noChangeCycles: 0,
          wakePingCount: 0,
        };

    const activityAgeMs = Math.max(0, now.getTime() - new Date(nextState.lastActivityAt).getTime());
    const rawStatus = classifyStatus({
      agentLike,
      busy: terminal.busy,
      activityAgeMs,
      interactiveReady,
    });
    const status = rawStatus;

    if (status === 'stalled') {
      wakeCandidates.push({ sessionKey, sessionState: nextState, terminal });
    }

    state.set(sessionKey, nextState);
    sessions.push({
      agentId: nextState.agentId,
      sessionKey,
      windowId: terminal.windowId,
      tty: terminal.tty,
      source: terminal.source || 'terminal-applescript',
      busy: terminal.busy,
      status,
      cwd,
      shellPid: processContext.shellPid,
      foregroundPid: processContext.foregroundPid,
      foregroundCommand: processContext.foregroundCommand,
      agentLike,
      interactiveReady,
      firstSeenAt: nextState.firstSeenAt,
      lastSeenAt: nextState.lastSeenAt,
      lastActivityAt: nextState.lastActivityAt,
      lastWakePingAt: nextState.lastWakePingAt,
      noChangeCycles: nextState.noChangeCycles,
      wakePingCount: nextState.wakePingCount,
      activityAgeMs,
      customTitle: terminal.customTitle,
    });
  }

  pruneMissingSessions(seenKeys);

  const wakeAttempts = completedWakeAttempts.slice();
  const wakePings = wakeAttempts.filter((attempt) => attempt.outcome === 'published');
  const summary = {
    observedSessions: sessions.length,
    agentSessions: sessions.filter((session) => session.agentLike).length,
    activeSessions: sessions.filter((session) => session.status === 'active').length,
    idleSessions: sessions.filter((session) => session.status === 'idle').length,
    stalledSessions: sessions.filter((session) => session.status === 'stalled').length,
    wakePingsEmitted: wakePings.length,
    wakePublishFailures: wakeAttempts.length - wakePings.length,
    processFallbackActive: processFallbackTerminals.length > 0 ? 1 : 0,
    processFallbackSessions: processFallbackTerminals.length,
  };

  const payload = {
    generatedAt: nowIso,
    actor: {
      id: config.actorId,
      role: 'tnf-sub-director',
      lane: 'local-terminal-runtime',
    },
    status:
      summary.stalledSessions > 0
        ? 'degraded'
        : summary.agentSessions > 0
          ? 'healthy'
          : 'warning',
    cycle,
    config: publicHeartbeatConfig(),
    summary,
    sessions,
    wakePings,
    wakeAttempts,
    functionalGaps: [
      'Wake transport now uses direct TNF relay delivery, but terminal wake action still depends on resident per-agent relay consumers.',
      'Lane ownership still depends on separate coordination artifacts; this loop establishes liveness and stall defense, not semantic task understanding.',
      'Direct terminal prompt injection remains intentionally out-of-band and is not used as the default wake transport.',
      summary.processFallbackActive > 0
        ? `Process-table fallback active with ${summary.processFallbackSessions} agent-like session(s); AppleScript Terminal inventory is not the only liveness source.`
        : 'Process-table fallback is standing by for AppleScript Terminal inventory failures.',
    ],
    recommendations: [
      summary.stalledSessions > 0
        ? 'Keep the resident relay monitor running with per-agent aliases so each observed agent session receives direct wake coverage.'
        : 'Keep the local Sub-Director running so terminal heartbeats and wake queue stay current.',
      summary.idleSessions > 0
        ? 'Use idle sessions as assignable capacity through the local director once lane selection is wired.'
        : 'No idle terminal agent capacity is currently visible.',
    ],
  };

  // Land local liveness first. A relay error or timeout must not block
  // this scan or the next one; completed attempts appear on a later tick.
  await writeHeartbeat(payload);
  completedWakeAttempts.splice(0, wakeAttempts.length);
  startWakeAttempt(wakeCandidates);
  return true;
  } finally {
    scanInFlight = false;
  }
}

async function main() {
  await scanOnce();
  await syncWithSuperDirector();
  console.log(`[local-subdirector] started interval=${config.intervalMs} stateDir=${config.stateDir}`);
  if (config.maxCycles > 0 && cycle >= config.maxCycles) {
    shutdown();
    return;
  }
  loopTimer = setInterval(() => {
    void scanOnce()
      .then(async (scanned) => {
        if (scanned && config.maxCycles > 0 && cycle >= config.maxCycles) {
          clearInterval(loopTimer);
          loopTimer = null;
          await wakeAttemptInFlight;
          shutdown();
        }
      })
      .catch((error) => {
        console.error(`[local-subdirector] scan failed: ${String(error.message || error)}`);
      });
  }, config.intervalMs);
}

function shutdown() {
  if (loopTimer) {
    clearInterval(loopTimer);
    loopTimer = null;
  }
  process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

main().catch((error) => {
  console.error(`[local-subdirector] fatal: ${String(error.message || error)}`);
  process.exit(1);
});
