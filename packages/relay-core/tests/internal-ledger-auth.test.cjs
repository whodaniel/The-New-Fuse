const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const {
  buildInternalLedgerHeaders,
  isLoopbackLedgerUrl,
  resolveInternalIngestSecret,
} = require('../dist/utils/internal-ledger-auth.js');
const { TaskSchedulerService } = require('../dist/services/task-scheduler.service.js');

test('isLoopbackLedgerUrl distinguishes loopback hosts from remote hosts', () => {
  assert.equal(isLoopbackLedgerUrl('http://localhost:3001/api/unified-ledger/records'), true);
  assert.equal(isLoopbackLedgerUrl('http://127.0.0.1:3002/api/unified-ledger/internal/records'), true);
  assert.equal(isLoopbackLedgerUrl('https://api.thenewfuse.com/api/unified-ledger/records'), false);
});

test('resolveInternalIngestSecret uses explicit env over local files and restricts file fallback to loopback', () => {
  const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'tnf-internal-auth-'));
  const secretDir = path.join(tmpHome, '.tnf', 'secrets');
  fs.mkdirSync(secretDir, { recursive: true });
  fs.writeFileSync(
    path.join(secretDir, 'internal-ingest.env'),
    'TNF_INTERNAL_INGEST_SECRET=file-secret-value\n',
    'utf8'
  );

  const origHome = process.env.HOME;
  const origSecret = process.env.TNF_INTERNAL_INGEST_SECRET;
  const origAlt = process.env.UNIFIED_LEDGER_INTERNAL_SECRET;

  try {
    process.env.HOME = tmpHome;
    delete process.env.TNF_INTERNAL_INGEST_SECRET;
    delete process.env.UNIFIED_LEDGER_INTERNAL_SECRET;

    assert.equal(
      resolveInternalIngestSecret('http://127.0.0.1:3001/api/unified-ledger/internal/records'),
      'file-secret-value'
    );
    assert.equal(
      resolveInternalIngestSecret('https://api.thenewfuse.com/api/unified-ledger/internal/records'),
      undefined
    );

    process.env.TNF_INTERNAL_INGEST_SECRET = 'env-secret-value';
    assert.deepEqual(
      buildInternalLedgerHeaders(
        { 'content-type': 'application/json' },
        'https://api.thenewfuse.com/api/unified-ledger/internal/records'
      ),
      {
        'content-type': 'application/json',
        'x-tnf-internal-secret': 'env-secret-value',
      }
    );
  } finally {
    if (origHome === undefined) delete process.env.HOME;
    else process.env.HOME = origHome;
    if (origSecret === undefined) delete process.env.TNF_INTERNAL_INGEST_SECRET;
    else process.env.TNF_INTERNAL_INGEST_SECRET = origSecret;
    if (origAlt === undefined) delete process.env.UNIFIED_LEDGER_INTERNAL_SECRET;
    else process.env.UNIFIED_LEDGER_INTERNAL_SECRET = origAlt;
    fs.rmSync(tmpHome, { recursive: true, force: true });
  }
});

test('TaskSchedulerService queries internal ledger endpoint with x-tnf-internal-secret when available', async () => {
  const origSecret = process.env.TNF_INTERNAL_INGEST_SECRET;
  const origFetch = globalThis.fetch;
  const calls = [];

  process.env.TNF_INTERNAL_INGEST_SECRET = 'scheduler-secret';
  globalThis.fetch = async (url, options) => {
    calls.push({ url, options });
    return {
      ok: true,
      status: 200,
      async json() {
        return [{ id: 'task-internal-1', kind: 'task', status: 'queued' }];
      },
    };
  };

  try {
    const scheduler = new TaskSchedulerService(
      {
        TASK_POLL_INTERVAL_MS: 15000,
        TASK_QUEUE_COOLDOWN_MS: 120000,
        TASK_QUEUE_BATCH_SIZE: 5,
        LEDGER_API_BASE: 'http://localhost:3001',
        REDIS_KEYS: {
          TASKS: 'tnf:master:tasks:pending',
          TASKS_REALTIME: 'tnf:master:tasks:realtime',
          TASKS_PLANNING: 'tnf:master:tasks:planning',
          SUGGESTIONS: 'tnf:master:suggestions:votes',
          CHANGELOG: 'tnf:master:changelog:suggestions',
          KANBAN: 'tnf:master:kanban:delivery',
          LOGS: 'tnf:master:logs',
        },
      },
      () => {},
      { rawRedisClient: null, rawUpstashClient: null },
      async () => {}
    );

    const rows = await scheduler.fetchLedgerTasks();
    assert.equal(rows.length, 1);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, 'http://localhost:3001/api/unified-ledger/internal/records?kind=task');
    assert.equal(calls[0].options.headers['x-tnf-internal-secret'], 'scheduler-secret');
  } finally {
    globalThis.fetch = origFetch;
    if (origSecret === undefined) delete process.env.TNF_INTERNAL_INGEST_SECRET;
    else process.env.TNF_INTERNAL_INGEST_SECRET = origSecret;
  }
});
