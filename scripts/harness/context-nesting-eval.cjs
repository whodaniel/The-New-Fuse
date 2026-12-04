#!/usr/bin/env node
/**
 * scripts/harness/context-nesting-eval.cjs
 *
 * Continuous trial-and-error refinement engine for TNF graduated context nesting.
 *
 * Records trajectory telemetry per nesting variant, scores variants on objective
 * empirical metrics (first-hop resource hit rate, task success, token efficiency,
 * read precision, compaction drift), selects active/exploration variants via
 * epsilon-greedy policy, and emits PROMOTE / HOLD / ROLLBACK verdicts +
 * structured Learning Candidates (`LC-*`) for TNF's self-evolution loop.
 *
 * Usage:
 *   node scripts/harness/context-nesting-eval.cjs select [--host agy] [--seed 0.5] [--json]
 *   node scripts/harness/context-nesting-eval.cjs evaluate [--trials <jsonl>] [--json]
 *   node scripts/harness/context-nesting-eval.cjs record --variant v2-tiered-matrix --host agy --injected-tokens 420 --first-hop-hits 3 --first-hop-attempts 3 --wasted-reads 0 --total-reads 5 --success true
 */

'use strict';

const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..', '..');
const REGISTRY_PATH = path.join(ROOT, 'data', 'harness', 'context-nesting-experiments.json');
const DEFAULT_TRIALS_PATH = path.join(ROOT, '.agent', 'runtime-logs', 'context-nesting-trials.jsonl');

function loadRegistry(registryPath = REGISTRY_PATH) {
  return JSON.parse(fs.readFileSync(registryPath, 'utf8'));
}

function clamp01(n) {
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(1, n));
}

/**
 * Record one empirical trajectory observation for a context nesting variant.
 */
function recordTrial(trial, trialsPath = DEFAULT_TRIALS_PATH) {
  const row = {
    ts: trial.ts || new Date().toISOString(),
    variantId: String(trial.variantId || 'v2-tiered-matrix'),
    host: String(trial.host || 'agy'),
    capsuleSha256: trial.capsuleSha256 || null,
    injectedTokens: Number(trial.injectedTokens || 0),
    firstHopHits: Number(trial.firstHopHits || 0),
    firstHopAttempts: Math.max(1, Number(trial.firstHopAttempts || 1)),
    wastedReads: Number(trial.wastedReads || 0),
    totalReads: Math.max(1, Number(trial.totalReads || 1)),
    taskSuccess: Boolean(trial.taskSuccess),
    conformancePass: trial.conformancePass !== false,
    compactionDrift: Boolean(trial.compactionDrift),
  };
  fs.mkdirSync(path.dirname(trialsPath), { recursive: true });
  fs.appendFileSync(trialsPath, `${JSON.stringify(row)}\n`, 'utf8');
  return row;
}

function readTrials(trialsPath = DEFAULT_TRIALS_PATH) {
  if (!fs.existsSync(trialsPath)) return [];
  return fs
    .readFileSync(trialsPath, 'utf8')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .map((line) => {
      try {
        return JSON.parse(line);
      } catch {
        return null;
      }
    })
    .filter(Boolean);
}

/**
 * Score a set of trials for one nesting variant using the registry's objective weights.
 */
function scoreVariantTrials(trials, registry) {
  const n = trials.length;
  if (n === 0) {
    return {
      trials: 0,
      firstHopResourceHitRate: 0,
      taskSuccessRate: 0,
      tokenEfficiency: 0,
      readPrecision: 0,
      compactionDriftRate: 0,
      compositeScore: 0,
    };
  }

  const maxBudget = registry.zoomDepths?.D0?.maxTokens || 700;
  const w = registry.scoringWeights || {
    firstHopResourceHitRate: 0.35,
    taskSuccessRate: 0.3,
    tokenEfficiency: 0.2,
    readPrecision: 0.15,
    compactionDriftPenalty: 0.25,
  };

  let sumHit = 0;
  let sumSuccess = 0;
  let sumTokEff = 0;
  let sumReadPrec = 0;
  let sumDrift = 0;

  for (const t of trials) {
    sumHit += clamp01((t.firstHopHits || 0) / Math.max(1, t.firstHopAttempts || 1));
    sumSuccess += t.taskSuccess && t.conformancePass !== false ? 1 : 0;
    sumTokEff += clamp01(1 - (t.injectedTokens || 0) / (maxBudget * 2));
    sumReadPrec += clamp01(1 - (t.wastedReads || 0) / Math.max(1, t.totalReads || 1));
    sumDrift += t.compactionDrift ? 1 : 0;
  }

  const firstHopResourceHitRate = Number((sumHit / n).toFixed(4));
  const taskSuccessRate = Number((sumSuccess / n).toFixed(4));
  const tokenEfficiency = Number((sumTokEff / n).toFixed(4));
  const readPrecision = Number((sumReadPrec / n).toFixed(4));
  const compactionDriftRate = Number((sumDrift / n).toFixed(4));

  const compositeScore = Number(
    (
      w.firstHopResourceHitRate * firstHopResourceHitRate +
      w.taskSuccessRate * taskSuccessRate +
      w.tokenEfficiency * tokenEfficiency +
      w.readPrecision * readPrecision -
      w.compactionDriftPenalty * compactionDriftRate
    ).toFixed(4)
  );

  return {
    trials: n,
    firstHopResourceHitRate,
    taskSuccessRate,
    tokenEfficiency,
    readPrecision,
    compactionDriftRate,
    compositeScore,
  };
}

/**
 * Evaluate all variants against the active baseline and emit PROMOTE / HOLD / ROLLBACK
 * decisions + structured Learning Candidates for TNF's self-evolution loop.
 */
function evaluateExperiments(trials, registry = loadRegistry()) {
  const policy = registry.selectionPolicy || {};
  const baselineId = policy.activeBaselineVariant || 'v2-tiered-matrix';
  const minTrials = Number(policy.minTrialsPerVariant || 5);
  const minLift = Number(policy.promotionMinLift || 0.03);
  const maxDrop = Number(policy.rollbackMaxDrop ?? -0.05);

  const byVariant = new Map();
  for (const v of registry.variants || []) {
    byVariant.set(v.id, []);
  }
  for (const t of trials) {
    if (!byVariant.has(t.variantId)) byVariant.set(t.variantId, []);
    byVariant.get(t.variantId).push(t);
  }

  const metrics = {};
  for (const [id, rows] of byVariant.entries()) {
    metrics[id] = scoreVariantTrials(rows, registry);
  }

  const baselineScore = metrics[baselineId]?.compositeScore || 0;
  const baselineTrials = metrics[baselineId]?.trials || 0;
  const decisions = [];
  const learningCandidates = [];

  for (const [id, m] of Object.entries(metrics)) {
    if (id === baselineId) {
      decisions.push({ variantId: id, verdict: 'BASELINE', delta: 0, ...m });
      continue;
    }
    const delta = Number((m.compositeScore - baselineScore).toFixed(4));
    let verdict = 'HOLD_INSUFFICIENT_TRIALS';
    if (m.trials >= minTrials && baselineTrials >= minTrials) {
      if (delta >= minLift) {
        verdict = 'PROMOTE';
        learningCandidates.push({
          id: `LC-CONTEXT-${id.toUpperCase()}`,
          action: 'PROMOTE_NESTING_VARIANT',
          variantId: id,
          baselineId,
          delta,
          rationale: `Variant ${id} outperformed ${baselineId} by +${delta} across ${m.trials} trials (hitRate=${m.firstHopResourceHitRate}, success=${m.taskSuccessRate}).`,
        });
      } else if (delta <= maxDrop) {
        verdict = 'ROLLBACK';
        learningCandidates.push({
          id: `LC-CONTEXT-ROLLBACK-${id.toUpperCase()}`,
          action: 'ROLLBACK_NESTING_VARIANT',
          variantId: id,
          baselineId,
          delta,
          rationale: `Variant ${id} regressed ${delta} below ${baselineId} across ${m.trials} trials (drift=${m.compactionDriftRate}); retire or revise hypothesis.`,
        });
      } else {
        verdict = 'HOLD_WITHIN_NOISE';
      }
    }
    decisions.push({ variantId: id, verdict, delta, ...m });
  }

  decisions.sort((a, b) => b.compositeScore - a.compositeScore);
  return {
    evaluatedAt: new Date().toISOString(),
    activeBaselineVariant: baselineId,
    totalTrials: trials.length,
    decisions,
    learningCandidates,
  };
}

/**
 * Epsilon-greedy variant selector for ongoing trial-and-error refinement.
 */
function selectVariant(opts = {}, registry = loadRegistry()) {
  const policy = registry.selectionPolicy || {};
  const baseline = policy.activeBaselineVariant || 'v2-tiered-matrix';
  const epsilon = Number(policy.explorationRateEpsilon ?? 0.15);
  const rand = typeof opts.randomValue === 'number' ? opts.randomValue : Math.random();
  const candidates = (registry.variants || []).map((v) => v.id).filter((id) => id !== baseline);

  if (candidates.length === 0 || rand >= epsilon) {
    return { variantId: baseline, mode: 'exploit-baseline', epsilon };
  }
  const idx = Math.min(
    candidates.length - 1,
    Math.floor((rand / Math.max(epsilon, 1e-9)) * candidates.length)
  );
  return { variantId: candidates[idx], mode: 'explore-candidate', epsilon };
}

function main(argv = process.argv.slice(2)) {
  const cmd = argv[0] || 'evaluate';
  const getArg = (flag, fallback = null) => {
    const idx = argv.indexOf(flag);
    return idx >= 0 && argv[idx + 1] ? argv[idx + 1] : fallback;
  };
  const asJson = argv.includes('--json');

  if (argv.includes('--help') || argv.includes('-h')) {
    console.log(
      [
        'Usage: node scripts/harness/context-nesting-eval.cjs <select|evaluate|record> [options]',
        '  select   [--host agy] [--seed 0.1] [--json]',
        '  evaluate [--trials <jsonl>] [--json]',
        '  record   --variant <id> --host <id> --injected-tokens <n> --first-hop-hits <n> --first-hop-attempts <n> --wasted-reads <n> --total-reads <n> --success <true|false>',
      ].join('\n')
    );
    process.exit(0);
  }

  const registry = loadRegistry();
  if (cmd === 'select') {
    const seedArg = getArg('--seed');
    const chosen = selectVariant(
      {
        host: getArg('--host', 'agy'),
        randomValue: seedArg !== null ? Number(seedArg) : undefined,
      },
      registry
    );
    console.log(asJson ? JSON.stringify(chosen, null, 2) : `selected=${chosen.variantId} mode=${chosen.mode}`);
    return;
  }

  if (cmd === 'record') {
    const row = recordTrial(
      {
        variantId: getArg('--variant', registry.selectionPolicy.activeBaselineVariant),
        host: getArg('--host', 'agy'),
        capsuleSha256: getArg('--sha256'),
        injectedTokens: Number(getArg('--injected-tokens', '0')),
        firstHopHits: Number(getArg('--first-hop-hits', '0')),
        firstHopAttempts: Number(getArg('--first-hop-attempts', '1')),
        wastedReads: Number(getArg('--wasted-reads', '0')),
        totalReads: Number(getArg('--total-reads', '1')),
        taskSuccess: getArg('--success', 'true') === 'true',
        conformancePass: getArg('--conformance', 'true') === 'true',
        compactionDrift: getArg('--drift', 'false') === 'true',
      },
      getArg('--trials', DEFAULT_TRIALS_PATH)
    );
    console.log(JSON.stringify({ ok: true, recorded: row }, null, 2));
    return;
  }

  const trials = readTrials(getArg('--trials', DEFAULT_TRIALS_PATH));
  const report = evaluateExperiments(trials, registry);
  console.log(JSON.stringify(report, null, 2));
}

if (require.main === module) {
  try {
    main();
  } catch (err) {
    console.error(`context-nesting-eval: ${err.message}`);
    process.exit(1);
  }
}

module.exports = {
  REGISTRY_PATH,
  DEFAULT_TRIALS_PATH,
  loadRegistry,
  recordTrial,
  readTrials,
  scoreVariantTrials,
  evaluateExperiments,
  selectVariant,
};
