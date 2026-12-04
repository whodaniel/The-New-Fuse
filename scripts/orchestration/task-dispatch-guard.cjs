#!/usr/bin/env node
/**
 * scripts/orchestration/task-dispatch-guard.cjs
 *
 * Provider-agnostic, zero-token capability-aware pre-dispatch task guard.
 *
 * Generalized from Google Jules's `scripts/jules-task-guard.sh` and
 * `isManualFrontendViewingTask()` ahead of the 2026-12-31 Jules wind-down.
 * Prevents wasting headless coding-agent runs on tasks that require browser
 * actuation, visual inspection, native GUI interaction, or live authenticated
 * sessions, and recommends the verified TNF modality instead.
 *
 * Usage:
 *   node scripts/orchestration/task-dispatch-guard.cjs --profile headless-coding --text "Refactor auth service"
 *   node scripts/orchestration/task-dispatch-guard.cjs --profile headless-coding --file task.md --json
 *   node scripts/orchestration/task-dispatch-guard.cjs --help
 */

'use strict';

const fs = require('node:fs');

const VALID_PROFILES = new Set([
  'headless-coding',
  'browser-vision',
  'local-gui',
  'research-readonly',
]);

const RULES = [
  {
    id: 'explicit-manual-frontend-qa',
    blockedProfiles: ['headless-coding', 'research-readonly'],
    test: (text) =>
      /\bmanual\s+(frontend|ui|ux|browser|website|testing|qa)\b/i.test(text),
    reason: 'Manual frontend/browser testing or viewing task detected.',
    recommendedSurface:
      'agent-browser (tnf browser) or live Chrome Browser Agent (:3007 federation)',
  },
  {
    id: 'explicit-visual-qa',
    blockedProfiles: ['headless-coding', 'research-readonly'],
    test: (text) =>
      /\bvisual\s+(qa|review|check|inspection|verification)\b/i.test(text),
    reason: 'Visual QA/inspection task requires rendered viewport verification.',
    recommendedSurface:
      'agent-browser / frontend-verification-qa-agent / Browser Agent',
  },
  {
    id: 'combined-browser-viewing-intent',
    blockedProfiles: ['headless-coding'],
    test: (text) => {
      const manualIntent =
        /\b(manual|manually|visual|visually|look at|view|see|browser|screenshot|screen recording|human qa|click through|ui review|ux review)\b/i;
      const frontendSurface =
        /\b(frontend|ui|ux|page|screen|route|component|website|web app|browser)\b/i;
      return manualIntent.test(text) && frontendSurface.test(text);
    },
    reason:
      'Browser/frontend viewing intent detected; do not route to a headless coding worker.',
    recommendedSurface:
      'agent-browser (tnf browser) or live signed-in Chrome Browser Agent',
  },
  {
    id: 'native-ios-mobile-mirror',
    blockedProfiles: ['headless-coding', 'browser-vision', 'research-readonly'],
    test: (text) =>
      /\b(iphone\s+screen|ios\s+device\s+mirror|quicktime\s+usb|tap\s+on\s+iphone)\b/i.test(
        text
      ),
    reason: 'Native iOS device vision/interaction task requires USB mirror surface.',
    recommendedSurface: 'TNF iPhone Vision Bridge (tnf mirror)',
  },
  {
    id: 'mutation-on-readonly-worker',
    blockedProfiles: ['research-readonly'],
    test: (text) =>
      /\b(git\s+push|deploy\s+to\s+production|wrangler\s+pages\s+deploy|run\s+migration|edit\s+files|apply\s+patch)\b/i.test(
        text
      ),
    reason: 'Write/deploy mutation intent detected for a read-only research worker.',
    recommendedSurface: 'agy / local-worktree coding worker with workspace lease',
  },
];

/**
 * Evaluate whether a task description is suitable for the target worker profile.
 * @param {string} text
 * @param {object} [opts]
 * @param {string} [opts.profile='headless-coding']
 */
function evaluateTaskDispatch(text, opts = {}) {
  const targetProfile = opts.profile || 'headless-coding';
  if (!VALID_PROFILES.has(targetProfile)) {
    throw new Error(
      `Invalid profile "${targetProfile}". Expected one of: ${Array.from(VALID_PROFILES).join(', ')}`
    );
  }

  const normalized = String(text || '');
  const matched = [];
  let blockedReason = null;
  let recommendedSurface = null;

  for (const rule of RULES) {
    if (!rule.blockedProfiles.includes(targetProfile)) continue;
    if (rule.test(normalized)) {
      matched.push(rule.id);
      if (!blockedReason) {
        blockedReason = rule.reason;
        recommendedSurface = rule.recommendedSurface;
      }
    }
  }

  return {
    allowed: matched.length === 0,
    targetProfile,
    blockedReason,
    recommendedSurface,
    matchedRules: matched,
  };
}

function parseArgs(argv) {
  const out = {
    profile: 'headless-coding',
    text: '',
    files: [],
    json: false,
    help: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') out.help = true;
    else if (arg === '--json') out.json = true;
    else if (arg === '--profile') out.profile = argv[++i] || 'headless-coding';
    else if (arg === '--text') out.text = argv[++i] || '';
    else if (arg === '--file') out.files.push(argv[++i] || '');
    else throw new Error(`Unknown argument: ${arg}`);
  }
  return out;
}

function main(argv = process.argv.slice(2)) {
  const opts = parseArgs(argv);
  if (opts.help) {
    console.log(
      'Usage: node scripts/orchestration/task-dispatch-guard.cjs [--profile headless-coding|browser-vision|local-gui|research-readonly] [--text "..."] [--file path] [--json]'
    );
    process.exit(0);
  }

  let aggregate = opts.text;
  for (const file of opts.files) {
    if (file && fs.existsSync(file)) {
      aggregate += `\n${fs.readFileSync(file, 'utf8')}`;
    }
  }

  const verdict = evaluateTaskDispatch(aggregate, { profile: opts.profile });
  if (opts.json) {
    console.log(JSON.stringify(verdict, null, 2));
  } else if (!verdict.allowed) {
    console.error(
      `BLOCKED [${verdict.targetProfile}]: ${verdict.blockedReason} Recommended: ${verdict.recommendedSurface}`
    );
  } else {
    console.log(`ALLOWED [${verdict.targetProfile}]`);
  }

  process.exit(verdict.allowed ? 0 : 1);
}

if (require.main === module) {
  try {
    main();
  } catch (err) {
    console.error(`task-dispatch-guard: ${err.message}`);
    process.exit(2);
  }
}

module.exports = {
  VALID_PROFILES,
  RULES,
  evaluateTaskDispatch,
  parseArgs,
};
