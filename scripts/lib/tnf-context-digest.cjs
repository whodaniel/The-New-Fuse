#!/usr/bin/env node
/**
 * tnf-context-digest.cjs — the single Turn Zero / cycle-preamble injection surface.
 *
 * Composes the self-improvement loop (lessons registry) and the intelligence
 * pipeline (action queue) into one advisory digest: what past sessions learned,
 * and what the ingest->activation pipeline thinks is next. Both consumption sides
 * of knowledge that TNF previously only ever WROTE.
 *
 * Contract: never throws, never gates. Missing inputs degrade to advisory lines.
 *
 * Usage:
 *   node scripts/lib/tnf-context-digest.cjs          # human block to stdout
 *   node scripts/lib/tnf-context-digest.cjs --json   # { lessons, actionQueue }
 *   const { build, format } = require('./tnf-context-digest.cjs');
 */
'use strict';

const lessonsLib = require('./tnf-lessons-digest.cjs');
const queueLib = require('./tnf-action-queue-digest.cjs');

function build({ recentLimit = 10, topLimit = 5, category = null, tenant = null, task = null } = {}) {
  let matchedCategory = category;
  if (!matchedCategory && task && lessonsLib.classifyLesson) {
    const classified = lessonsLib.classifyLesson({ title: task });
    if (classified && classified.category && classified.confidence > 0.3) {
      matchedCategory = classified.category;
    }
  }

  return {
    lessons: lessonsLib.build({ recentLimit, category: matchedCategory, tenant }),
    actionQueue: queueLib.build({ topLimit }),
  };
}

function format(digest) {
  const out = [];
  out.push('=== Lessons Digest (self-improvement loop, consumption side) ===');
  out.push(...lessonsLib.format(digest.lessons));
  out.push('');
  out.push('=== Intelligence Action Queue Digest (ingest -> execution, consumption side) ===');
  out.push(...queueLib.format(digest.actionQueue));
  return out;
}

function main() {
  const jsonMode = process.argv.includes('--json');
  const num = (flag, def) => {
    const i = process.argv.indexOf(flag);
    return i !== -1 ? Number(process.argv[i + 1]) || def : def;
  };
  const str = (flag, def = null) => {
    const i = process.argv.indexOf(flag);
    return i !== -1 && process.argv[i + 1] ? process.argv[i + 1] : def;
  };
  const digest = build({
    recentLimit: num('--recent-limit', 10),
    topLimit: num('--top-limit', 5),
    category: str('--category'),
    tenant: str('--tenant'),
    task: str('--task'),
  });
  if (jsonMode) {
    console.log(JSON.stringify(digest, null, 2));
  } else {
    for (const line of format(digest)) console.log(line);
  }
}

module.exports = { build, format };
if (require.main === module) main();
