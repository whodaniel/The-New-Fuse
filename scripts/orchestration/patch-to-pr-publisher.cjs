#!/usr/bin/env node
/**
 * scripts/orchestration/patch-to-pr-publisher.cjs
 *
 * Provider-agnostic, Workspace-Isolation-compliant patch-to-PR publisher.
 *
 * Preserves and hardens the best pattern from `scripts/jules-publish-prs.cjs`
 * while retiring the unsafe shared-tree mutation path in `jules-pipeline.cjs`:
 *   1. Accepts unified diff patches or changeset JSON from ANY async coding
 *      provider (`agy`, `codex`, `claude`, `gemini`, `hermes`, `patch-file`,
 *      or archived `jules` exports).
 *   2. Scans every patch through TNF's Founder's Firewall (`secret-patterns.cjs`)
 *      BEFORE touching git, pushing, or opening a PR (fail-closed).
 *   3. Always applies patches inside an ephemeral isolated `git worktree`
 *      (`git worktree add -B <branch> <tmp> origin/<base>`) and removes the
 *      worktree in `finally` — NEVER mutating the shared live checkout.
 *   4. Supports dry-run `--mode plan` (default, zero writes/pushes) and
 *      `--mode publish`.
 *
 * Usage:
 *   node scripts/orchestration/patch-to-pr-publisher.cjs \
 *     --provider agy --session-id s-001 --patch /path/to/fix.diff --title "Fix X" --mode plan
 */

'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const REPO_ROOT = path.resolve(__dirname, '..', '..');
const { SECRET_PATTERNS } = require(path.join(REPO_ROOT, 'scripts/security/secret-patterns.cjs'));

const ALLOWED_PROVIDERS = new Set([
  'agy',
  'codex',
  'claude',
  'gemini',
  'hermes',
  'local-worktree',
  'patch-file',
  'jules',
]);

function run(bin, args, opts = {}) {
  return execFileSync(bin, args, {
    stdio: ['ignore', 'pipe', 'pipe'],
    encoding: 'utf8',
    ...opts,
  }).trim();
}

function sanitizeSegment(raw, fallback = 'session') {
  const clean = String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return clean || fallback;
}

/**
 * Scan a unified diff patch for secrets/credentials via Founder's Firewall.
 * Returns { clean: boolean, findings: Array<{rule, line}> }.
 */
function scanPatchForSecrets(patchText) {
  const findings = [];
  const raw = String(patchText || '');
  const lines = raw.split('\n');
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    // Scan added lines (and non-diff metadata) for leaked secrets; deleted lines
    // starting with '-' are removals unless someone passes raw non-diff text.
    if (line.startsWith('-') && !line.startsWith('---')) continue;
    for (const pattern of SECRET_PATTERNS) {
      if (pattern.re.test(line)) {
        findings.push({
          rule: pattern.class || 'secret_match',
          line: i + 1,
        });
      }
    }
  }
  return { clean: findings.length === 0, findings };
}

/**
 * Validate a changeset and produce an execution plan without side effects.
 */
function buildPublishPlan(spec) {
  const provider = String(spec.provider || 'patch-file').trim().toLowerCase();
  if (!ALLOWED_PROVIDERS.has(provider)) {
    return {
      publishable: false,
      reason: `unsupported_provider:${provider}`,
    };
  }

  const sessionId = sanitizeSegment(spec.sessionId, 'unknown');
  const patch = String(spec.unidiffPatch || '');
  if (!patch.trim()) {
    return {
      publishable: false,
      provider,
      sessionId,
      reason: 'empty_patch',
    };
  }

  const hasDiffHeader = /^diff --git /m.test(patch) || /^---\s+/m.test(patch);
  if (!hasDiffHeader) {
    return {
      publishable: false,
      provider,
      sessionId,
      reason: 'invalid_unidiff_header',
    };
  }

  const secretCheck = scanPatchForSecrets(patch);
  if (!secretCheck.clean) {
    return {
      publishable: false,
      provider,
      sessionId,
      reason: 'founders_firewall_secret_detected',
      secretFindings: secretCheck.findings,
    };
  }

  const branchPrefix = sanitizeSegment(spec.branchPrefix || `${provider}-auto`, 'agent-auto');
  const branch = spec.branch || `${branchPrefix}/${sessionId}`;
  const base = spec.base || 'main';
  const repo = spec.repo || 'whodaniel/tnf-monorepo';
  const title = String(spec.title || `[${provider}] Session ${sessionId}`).slice(0, 120);
  const suggestedCommitMessage =
    spec.suggestedCommitMessage || `chore(${provider}): apply async session ${sessionId}`;

  return {
    publishable: true,
    provider,
    sessionId,
    repo,
    base,
    branch,
    title,
    suggestedCommitMessage,
    sourceUrl: spec.sourceUrl || null,
    patchBytes: Buffer.byteLength(patch, 'utf8'),
    secretScan: 'CLEAN',
  };
}

function buildPrBody(plan) {
  const lines = [
    '## Async Coding Agent Changeset',
    '',
    `- **Provider:** \`${plan.provider}\``,
    `- **Session ID:** \`${plan.sessionId}\``,
  ];
  if (plan.sourceUrl) lines.push(`- **Source URL:** ${plan.sourceUrl}`);
  lines.push(`- **Branch:** \`${plan.branch}\``);
  lines.push(`- **Base:** \`${plan.base}\``);
  lines.push(`- **Founder's Firewall Pre-Push Scan:** ${plan.secretScan}`);
  lines.push('');
  lines.push('Published via `scripts/orchestration/patch-to-pr-publisher.cjs` (ephemeral worktree, zero shared-checkout mutation).');
  return lines.join('\n');
}

/**
 * Execute a verified publish plan inside an ephemeral isolated git worktree.
 */
function executePublishPlan(plan, unidiffPatch, opts = {}) {
  if (!plan.publishable) {
    return { ok: false, skipped: true, reason: plan.reason, plan };
  }

  const root = opts.repoRoot || run('git', ['rev-parse', '--show-toplevel']);
  const tmpBase = fs.mkdtempSync(path.join(os.tmpdir(), 'tnf-patch-pr-'));
  const wdir = path.join(tmpBase, plan.sessionId);
  const patchFile = path.join(tmpBase, `${plan.sessionId}.patch`);
  const bodyFile = path.join(tmpBase, `${plan.sessionId}-pr-body.md`);

  try {
    if (!opts.skipFetch) {
      run('git', ['-C', root, 'fetch', 'origin', plan.base]);
    }
    const baseRef = opts.baseRef || `origin/${plan.base}`;
    run('git', ['-C', root, 'worktree', 'add', '-B', plan.branch, wdir, baseRef]);

    fs.writeFileSync(patchFile, unidiffPatch, 'utf8');
    run('git', ['-C', wdir, 'apply', '--3way', '--index', patchFile]);

    // Check staged diff is non-empty
    let hasChanges = false;
    try {
      run('git', ['-C', wdir, 'diff', '--cached', '--quiet']);
    } catch {
      hasChanges = true;
    }
    if (!hasChanges) {
      return { ok: false, reason: 'empty_patch_after_apply', branch: plan.branch };
    }

    run('git', ['-C', wdir, 'commit', '-m', plan.suggestedCommitMessage]);

    if (opts.localDryRun) {
      const commitSha = run('git', ['-C', wdir, 'rev-parse', 'HEAD']);
      return {
        ok: true,
        localDryRun: true,
        branch: plan.branch,
        commitSha,
        prUrl: null,
      };
    }

    run('git', ['-C', wdir, 'push', '-u', 'origin', plan.branch]);
    fs.writeFileSync(bodyFile, buildPrBody(plan), 'utf8');
    const prUrl = run('gh', [
      'pr',
      'create',
      '--repo',
      plan.repo,
      '--base',
      plan.base,
      '--head',
      plan.branch,
      '--title',
      plan.title,
      '--body-file',
      bodyFile,
      '--draft',
    ]);

    return { ok: true, branch: plan.branch, prUrl };
  } catch (err) {
    return { ok: false, branch: plan.branch, error: String(err.message || err) };
  } finally {
    try {
      if (fs.existsSync(wdir)) {
        run('git', ['-C', root, 'worktree', 'remove', wdir, '--force']);
      }
    } catch {
      // ignore worktree cleanup error
    }
    try {
      if (opts.localDryRun && plan.branch) {
        run('git', ['-C', root, 'branch', '-D', plan.branch]);
      }
    } catch {
      // ignore local dry-run branch cleanup error
    }
    fs.rmSync(tmpBase, { recursive: true, force: true });
  }
}

function parseArgs(argv) {
  const out = {
    provider: 'patch-file',
    sessionId: '',
    patchFile: '',
    changesetFile: '',
    title: '',
    commitMessage: '',
    sourceUrl: '',
    repo: 'whodaniel/tnf-monorepo',
    base: 'main',
    branchPrefix: '',
    mode: 'plan',
    json: false,
    help: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--help' || a === '-h') out.help = true;
    else if (a === '--json') out.json = true;
    else if (a === '--provider') out.provider = argv[++i] || out.provider;
    else if (a === '--session-id') out.sessionId = argv[++i] || '';
    else if (a === '--patch') out.patchFile = argv[++i] || '';
    else if (a === '--changeset') out.changesetFile = argv[++i] || '';
    else if (a === '--title') out.title = argv[++i] || '';
    else if (a === '--commit-message') out.commitMessage = argv[++i] || '';
    else if (a === '--source-url') out.sourceUrl = argv[++i] || '';
    else if (a === '--repo') out.repo = argv[++i] || out.repo;
    else if (a === '--base') out.base = argv[++i] || out.base;
    else if (a === '--branch-prefix') out.branchPrefix = argv[++i] || '';
    else if (a === '--mode') out.mode = argv[++i] || 'plan';
    else throw new Error(`Unknown argument: ${a}`);
  }
  return out;
}

function main(argv = process.argv.slice(2)) {
  const opts = parseArgs(argv);
  if (opts.help) {
    console.log(
      [
        'Usage: node scripts/orchestration/patch-to-pr-publisher.cjs [options]',
        '  --changeset <json>       AsyncCodingChangeSet JSON file',
        '  --patch <diff>           Unified diff patch file',
        '  --provider <id>          agy|codex|claude|gemini|hermes|local-worktree|patch-file|jules',
        '  --session-id <id>        Session identifier',
        '  --title <title>          PR title',
        '  --commit-message <msg>   Commit message override',
        '  --repo <owner/repo>      Target GitHub repo (default: whodaniel/tnf-monorepo)',
        '  --base <branch>          Base branch (default: main)',
        '  --branch-prefix <prefix> Branch prefix (default: <provider>-auto)',
        '  --mode <plan|publish>    plan (dry-run, default) or publish',
        '  --json                   Output JSON',
      ].join('\n')
    );
    process.exit(0);
  }

  let spec;
  if (opts.changesetFile) {
    spec = JSON.parse(fs.readFileSync(opts.changesetFile, 'utf8'));
  } else {
    if (!opts.patchFile) {
      throw new Error('Provide either --changeset <json> or --patch <diff>');
    }
    spec = {
      provider: opts.provider,
      sessionId: opts.sessionId || path.basename(opts.patchFile, path.extname(opts.patchFile)),
      repo: opts.repo,
      base: opts.base,
      branchPrefix: opts.branchPrefix || undefined,
      title: opts.title || undefined,
      suggestedCommitMessage: opts.commitMessage || undefined,
      sourceUrl: opts.sourceUrl || undefined,
      unidiffPatch: fs.readFileSync(opts.patchFile, 'utf8'),
    };
  }

  const plan = buildPublishPlan(spec);
  if (opts.mode !== 'publish') {
    console.log(opts.json ? JSON.stringify({ mode: 'plan', plan }, null, 2) : `plan publishable=${plan.publishable} branch=${plan.branch || 'n/a'} reason=${plan.reason || 'ok'}`);
    process.exit(plan.publishable ? 0 : 1);
  }

  const result = executePublishPlan(plan, spec.unidiffPatch);
  console.log(opts.json ? JSON.stringify({ mode: 'publish', plan, result }, null, 2) : `publish ok=${result.ok} pr=${result.prUrl || 'n/a'} reason=${result.reason || result.error || 'ok'}`);
  process.exit(result.ok ? 0 : 1);
}

if (require.main === module) {
  try {
    main();
  } catch (err) {
    console.error(`patch-to-pr-publisher: ${err.message}`);
    process.exit(2);
  }
}

module.exports = {
  ALLOWED_PROVIDERS,
  sanitizeSegment,
  scanPatchForSecrets,
  buildPublishPlan,
  buildPrBody,
  executePublishPlan,
  parseArgs,
};
