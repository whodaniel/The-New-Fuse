#!/usr/bin/env node
/**
 * tnf-action-queue-digest.cjs — Intelligence action queue, consumption side.
 *
 * Why: the ingest pipeline (scripts/autonomy/tnf_intelligence_ingest.py) classifies
 * knowledge into procedural/strategic/governance artifacts, and
 * activate_intelligence_actions.py promotes them into action queues under
 * data/ingestion-runs/*-action-queue.json — but those queues are WRITE-ONLY: no
 * session or cycle ever reads them back at decision time. Same write-only pattern
 * the lessons registry had before the lessons digest existed. This lib closes that
 * gap by surfacing the most recent queue's shape + top next actions wherever the
 * lessons digest is injected (onboard, full-auto cycle preamble).
 *
 * Contract (mirrors scripts/lib/tnf-lessons-digest.cjs):
 *  - NEVER throws, NEVER exits non-zero. The queue is context, not a gate.
 *  - Picks the most recent queue by generatedAt (falls back to file mtime).
 *  - Summarizes: totals, status/priority/lane breakdowns, dispatch-eligible count,
 *    and the top N next actions (dispatch-eligible first, priority > confidence >
 *    relevance) with id/title/lane/ownerHint so an agent can act without loading
 *    the 689-task file.
 *
 * Usage:
 *   node scripts/lib/tnf-action-queue-digest.cjs            # human digest
 *   node scripts/lib/tnf-action-queue-digest.cjs --json     # machine digest
 *   const q = require('./tnf-action-queue-digest.cjs'); q.build({ topLimit: 5 })
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const QUEUE_DIR = path.join(process.cwd(), 'data', 'ingestion-runs');
const PRIORITY_RANK = { critical: 0, high: 1, medium: 2, low: 3 };

function listQueues(dir = QUEUE_DIR) {
  let names;
  try {
    names = fs.readdirSync(dir);
  } catch {
    return [];
  }
  const queues = [];
  for (const name of names) {
    if (!name.endsWith('-action-queue.json')) continue;
    const full = path.join(dir, name);
    try {
      const parsed = JSON.parse(fs.readFileSync(full, 'utf8'));
      queues.push({
        file: name,
        path: full,
        generatedAt: parsed.generatedAt || null,
        mtime: fs.statSync(full).mtimeMs,
        tasks: Array.isArray(parsed.tasks) ? parsed.tasks : [],
      });
    } catch {
      /* malformed queue file — skip, advisory surface only */
    }
  }
  return queues;
}

function pickMostRecent(queues) {
  if (!queues.length) return null;
  const sorted = [...queues].sort((a, b) => {
    if (a.generatedAt && b.generatedAt) return b.generatedAt.localeCompare(a.generatedAt);
    if (a.generatedAt) return -1;
    if (b.generatedAt) return 1;
    return b.mtime - a.mtime;
  });
  return sorted[0];
}

/** Operative queue = the one with actual dispatch-eligible work; recency breaks ties.
 *  A newer queue with 0 eligible tasks is informational, not operative (observed:
 *  apple-notes queue: 60 tasks, all pending/0 eligible; ai6 run: 0 tasks total). */
function pickCurrent(queues) {
  if (!queues.length) return null;
  const scored = [...queues].sort((a, b) => {
    const ea = a.tasks.filter((t) => t.dispatchEligible).length;
    const eb = b.tasks.filter((t) => t.dispatchEligible).length;
    if (ea !== eb) return eb - ea;
    if (a.generatedAt && b.generatedAt) return b.generatedAt.localeCompare(a.generatedAt);
    return b.mtime - a.mtime;
  });
  return scored[0];
}

function countBy(tasks, key) {
  const counts = {};
  for (const t of tasks) {
    const v = t[key] == null ? 'unknown' : String(t[key]);
    counts[v] = (counts[v] || 0) + 1;
  }
  return counts;
}

/**
 * Build the digest. Options: { topLimit, queueDir }.
 * Returns { ok, advisory?, queueFile, generatedAt, total, status, priority,
 *           lanes, dispatchEligible, otherQueues, top }.
 */
function build({ topLimit = 5, queueDir = QUEUE_DIR } = {}) {
  const queues = listQueues(queueDir);
  if (!queues.length) {
    return {
      ok: true,
      advisory: `no action queues under ${queueDir} — run scripts/autonomy/activate_intelligence_actions.py after an ingestion run to generate one`,
      queueFile: null,
      total: 0,
      status: {},
      priority: {},
      lanes: {},
      dispatchEligible: 0,
      otherQueues: [],
      top: [],
    };
  }
  const current = pickCurrent(queues);
  const tasks = current.tasks;
  const eligible = tasks.filter((t) => t.dispatchEligible);
  const mostRecent = pickMostRecent(queues);
  const recencyWarning = mostRecent && mostRecent !== current
    ? `operative queue is NOT the most recent on disk (newer: ${mostRecent.file}, generatedAt ${mostRecent.generatedAt || 'unknown'}, ${mostRecent.tasks.filter((t) => t.dispatchEligible).length} dispatch-eligible) — judge staleness before acting`
    : null;
  const rank = (t) => PRIORITY_RANK[String(t.priority || '').toLowerCase()] ?? 9;
  const top = [...eligible]
    .sort((a, b) => rank(a) - rank(b) || (b.confidence || 0) - (a.confidence || 0) || (b.relevance || 0) - (a.relevance || 0))
    .slice(0, topLimit)
    .map((t) => ({
      id: t.id,
      title: t.title,
      priority: t.priority,
      status: t.status,
      lane: t.lane,
      ownerHint: t.ownerHint || null,
      confidence: t.confidence,
    }));
  return {
    ok: true,
    queueFile: current.file,
    generatedAt: current.generatedAt,
    total: tasks.length,
    status: countBy(tasks, 'status'),
    priority: countBy(tasks, 'priority'),
    lanes: countBy(tasks, 'lane'),
    dispatchEligible: eligible.length,
    otherQueues: queues.filter((q) => q !== current).map((q) => ({ file: q.file, total: q.tasks.length, generatedAt: q.generatedAt })),
    note: tasks.length === 0 ? 'selected queue is empty; empty queues are skipped in favor of ones carrying work' : null,
    recencyWarning,
    top,
  };
}

/** Human-readable digest block. */
function format(digest) {
  const out = [];
  if (digest.advisory) {
    out.push(`  (advisory) ${digest.advisory}`);
    return out;
  }
  const status = Object.entries(digest.status).map(([k, v]) => `${k}:${v}`).join(' ');
  const priority = Object.entries(digest.priority).map(([k, v]) => `${k}:${v}`).join(' ');
  const lanes = Object.entries(digest.lanes).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([k, v]) => `${k}:${v}`).join(' ');
  if (digest.note) out.push(`  (note) ${digest.note}`);
  if (digest.recencyWarning) out.push(`  (staleness) ${digest.recencyWarning}`);
  out.push(`  queue: ${digest.queueFile} (generatedAt ${digest.generatedAt || 'unknown'}) — ${digest.total} tasks | ${status} | ${priority} | dispatch-eligible: ${digest.dispatchEligible}`);
  out.push(`  top lanes: ${lanes}`);
  if (digest.otherQueues.length) {
    out.push(`  older queues on disk: ${digest.otherQueues.map((q) => `${q.file} (${q.total})`).join(', ')}`);
  }
  out.push('  top next actions (from the intelligence pipeline — verify staleness before acting):');
  for (const t of digest.top) {
    out.push(`   - [${t.priority}/${t.status}] ${t.title}  (${t.lane}${t.ownerHint ? `, owner hint: ${t.ownerHint}` : ''})`);
  }
  return out;
}

function main() {
  const jsonMode = process.argv.includes('--json');
  const idx = process.argv.indexOf('--top-limit');
  const topLimit = idx !== -1 ? Number(process.argv[idx + 1]) || 5 : 5;
  const digest = build({ topLimit });
  if (jsonMode) {
    console.log(JSON.stringify(digest, null, 2));
  } else {
    console.log('=== Intelligence Action Queue Digest (ingest -> execution, consumption side) ===');
    for (const line of format(digest)) console.log(line);
  }
}

module.exports = { build, format, listQueues, QUEUE_DIR };
if (require.main === module) main();
