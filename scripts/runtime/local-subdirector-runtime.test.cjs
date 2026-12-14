'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const vm = require('node:vm');

const runtime = fs.readFileSync(path.join(__dirname, 'local-subdirector-runtime.cjs'), 'utf8');

async function makeHarness(source = runtime) {
  let now = Date.UTC(2026, 0, 1);
  let interval;
  const timers = new Set();
  const files = new Map();
  const sockets = [];
  const errors = [];
  const flush = async () => {
    // Let the real runtime finish its awaited filesystem/inventory stubs.
    for (let i = 0; i < 2; i++) await new Promise(setImmediate);
  };

  class FakeDate extends Date {
    constructor(...args) { super(...(args.length ? args : [now])); }
    static now() { return now; }
  }
  class FakeSocket {
    constructor() { this.frames = []; sockets.push(this); }
    send(message) { this.frames.push(JSON.parse(message)); }
    close() {}
  }
  const processStub = {
    env: {
      LOCAL_SUBDIRECTOR_INTERVAL_MS: '1000',
      LOCAL_SUBDIRECTOR_STALL_THRESHOLD_MS: '1000',
      LOCAL_SUBDIRECTOR_WAKE_PING_COOLDOWN_MS: '12000',
      LOCAL_SUBDIRECTOR_STATE_DIR: '/test-state',
    },
    platform: 'linux', pid: 7,
    on() {},
    exit(code) { errors.push('unexpected exit ' + code); },
  };
  vm.runInNewContext(source, {
    require(id) {
      if (id === '../lib/tnf-single-instance-guard.cjs') return { singleInstanceGuard: () => ({ acquired: true }) };
      if (id === '../lib/tnf-fleet-mode.cjs') return { isFleetPaused: () => false };
      if (id === 'fs') return { existsSync: () => false };
      if (id === 'fs/promises') return {
        mkdir: async () => {},
        writeFile: async (p, value) => files.set(p, value),
        rename: async (src, dst) => { files.set(dst, files.get(src)); files.delete(src); },
        appendFile: async (p, value) => files.set(p, (files.get(p) || '') + value),
      };
      if (id === 'child_process') return { execFile: () => {} };
      if (id === 'util') return { promisify: () => async (command) => ({
        stdout: command === 'ps' ? '41 1 ttys041 codex codex work\n42 1 ttys042 claude claude work\n' : '',
      }) };
      return require(id);
    },
    process: processStub,
    WebSocket: FakeSocket,
    Date: FakeDate,
    console: { log() {}, warn() {}, error(...args) { errors.push(args.join(' ')); } },
    setInterval(callback) { interval = callback; return 1; },
    clearInterval() {},
    setTimeout(callback, ms) {
      const timer = { callback, at: now + ms };
      timers.add(timer);
      return timer;
    },
    clearTimeout(timer) { timers.delete(timer); },
  }, { filename: 'local-subdirector-runtime.cjs' });
  await flush();
  return {
    errors, sockets, flush,
    heartbeat: () => JSON.parse(files.get('/test-state/local-subdirector-heartbeat.json')),
    journal: () => (files.get('/test-state/local-subdirector-wake-events.jsonl') || '')
      .trim().split('\n').filter(Boolean).map(line => JSON.parse(line)),
    async tick(ms) {
      now += ms;
      for (const timer of [...timers]) {
        if (timer.at <= now) { timers.delete(timer); timer.callback(); }
      }
      await flush();
      interval();
      await flush();
    },
  };
}

test('a hung relay cannot stall heartbeat or terminal inventory, and retry is fair', async () => {
  const h = await makeHarness();
  assert.equal(h.heartbeat().cycle, 1);
  await h.tick(1000);
  assert.equal(h.heartbeat().cycle, 2);
  assert.equal(h.heartbeat().summary.stalledSessions, 2);
  assert.equal(h.sockets.length, 1);

  await h.tick(1000);
  assert.equal(h.heartbeat().cycle, 3);
  assert.equal(h.heartbeat().summary.observedSessions, 2);
  assert.equal(h.sockets.length, 1, 'at most one relay request in flight');
  assert.equal(h.journal().length, 0);

  await h.tick(4000);
  assert.equal(h.heartbeat().cycle, 4);
  assert.equal(h.heartbeat().summary.wakePublishFailures, 1);
  assert.equal(h.heartbeat().summary.wakePingsEmitted, 0);
  assert.equal(h.journal()[0].outcome, 'publish-failed');
  assert.equal(h.sockets.length, 2);
  h.sockets[1].onopen();
  await h.tick(200);
  assert.equal(h.heartbeat().summary.wakePingsEmitted, 1);
  assert.equal(h.journal()[1].outcome, 'published');
  assert.notEqual(h.journal()[0].targetAgentId, h.journal()[1].targetAgentId);
  assert.equal(h.sockets.length, 2, 'failed attempt respects cooldown');
  assert.deepEqual(h.errors, []);
});

test('socket send failure is audited and later scans recover without an extra retry', async () => {
  const h = await makeHarness();
  await h.tick(1000);
  h.sockets[0].send = () => { throw new Error('transient send rejection'); };
  h.sockets[0].onopen();
  await h.flush();
  await h.tick(1000);
  assert.equal(h.heartbeat().cycle, 3);
  assert.equal(h.heartbeat().summary.wakePublishFailures, 1);
  assert.equal(h.heartbeat().wakePings.length, 0);
  assert.equal(h.journal()[0].outcome, 'publish-failed');
  assert.equal(h.sockets.length, 2, 'different stalled session can try the relay');
  assert.deepEqual(h.errors, []);
});
