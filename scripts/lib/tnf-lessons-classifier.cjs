#!/usr/bin/env node
/**
 * tnf-lessons-classifier.cjs — Categorical classifier & dual-axis router
 * for TNF recursive self-improvement loops.
 *
 * Implements the Lateral Filter (Categorical Taxonomy) from
 * TNF_RECURSIVE_LOGICAL_FILTERING_PROTOCOL.md and bridges multi-tenant isolation
 * (User-Data/<tenant>/) with cross-session category indexes (lessons_learned/categories/x).
 *
 * Usage:
 *   const { classifyLesson, routeLesson, CATEGORIES } = require('./tnf-lessons-classifier.cjs');
 */
'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

/**
 * Canonical taxonomy for TNF operational lessons.
 */
const CATEGORIES = {
  'git-shared-checkout': {
    label: 'Git Concurrency & Shared Checkout',
    description: 'Worktree isolation, stash avoidance, dirty working tree, race conditions, branch switching.',
    keywords: ['worktree', 'git', 'checkout', 'stash', 'merge', 'rebase', 'commit', 'branch', 'HEAD', 'detached', 'untracked', 'index', 'clobber', 'co-tenant', 'critical-section', 'cherry-pick'],
    weight: 1.0,
  },
  'deployment-verification': {
    label: 'Deployment & Production Verification',
    description: 'Cloudflare workers, Wrangler, live asset verification, canary checks, bundle guard, gcloud.',
    keywords: ['deploy', 'deployment', 'wrangler', 'cloudflare', 'bundle', 'canary', 'served', 'production', 'gcloud', 'exit code', 'live asset', '403', 'tls', 'proxy', 'release'],
    weight: 1.0,
  },
  'multitenant-isolation': {
    label: 'Multi-Tenant & Sovereign Isolation',
    description: 'User-Data ownership wall, tenant pointers, sovereign entities, RLS policies, workspace sandboxes.',
    keywords: ['tenant', 'multitenant', 'multitenancy', 'user-data', 'ownership wall', 'sovereign', 'rls', 'row level security', 'vault', 'entity_id', 'sandbox', 'isolation', 'boundary', 'scope'],
    weight: 1.0,
  },
  'communication-channels': {
    label: 'Communication Channels & Synaptic Bus',
    description: 'Relay server, Redis pubsub, WebSocket federation, channel bridges, cross-agent messaging.',
    keywords: ['channel', 'redis', 'pubsub', 'relay', 'websocket', 'bridge', 'synaptic', 'bus', 'fuse connect', 'listenership', 'delivery', 'durability', 'messaging'],
    weight: 1.0,
  },
  'agent-resilience': {
    label: 'Agent Resilience & Process Health',
    description: 'Deadlock rescue, process freezing, SIGSTOP/SIGCONT, watchdog timeouts, heartbeat stalls.',
    keywords: ['deadlock', 'sigstop', 'sigcont', 'freeze', 'stall', 'heartbeat', 'watchdog', 'timeout', 'spinner', 'kill', 'teardown', 'hung', 'crash', 'idle'],
    weight: 1.0,
  },
  'gate-and-verification': {
    label: 'Gates & Preflight Verification',
    description: 'Turn Zero, Turn End, schema gates, preflight checks, lifecycle verification, audit proofs.',
    keywords: ['gate', 'turn zero', 'turn end', 'mandate', 'preflight', 'schema', 'audit', 'verification', 'receipt', 'digest', 'check', 'proves', 'false pass'],
    weight: 1.0,
  },
  'architecture-and-governance': {
    label: 'Architecture & System Governance',
    description: 'Book of Axioms, prime directives, protocol ladder, taxonomy, attribution cornerstone.',
    keywords: ['axiom', 'protocol', 'directive', 'governance', 'doctrine', 'sovereignty', 'attribution', 'tenet', 'charter', 'authority', 'manifesto'],
    weight: 1.0,
  },
  'tooling-and-runtime': {
    label: 'Tooling & Execution Runtime',
    description: 'pnpm, node, typescript, compiler errors, jest/vitest, mcp tools, cli shims.',
    keywords: ['pnpm', 'node', 'package', 'dependency', 'node_modules', 'typescript', 'tsc', 'compiler', 'lint', 'eslint', 'vitest', 'jest', 'mcp', 'cli'],
    weight: 1.0,
  },
  'general-operational': {
    label: 'General Operational Wisdom',
    description: 'Uncategorized operational lessons and general learnings.',
    keywords: ['lesson', 'operational', 'workflow', 'correction', 'wisdom'],
    weight: 0.5,
  },
};

/**
 * Tokenize string into lowercase alphanumeric words.
 */
function tokenize(text) {
  if (!text || typeof text !== 'string') return [];
  return text
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 2);
}

/**
 * Classifies a lesson based on title, content, or explicit metadata.
 *
 * @param {Object|string} input - Lesson object or raw markdown text
 * @returns {Object} { category, label, confidence, scores, matchedKeywords }
 */
function classifyLesson(input) {
  let title = '';
  let content = '';
  let explicitCategory = null;

  if (typeof input === 'string') {
    content = input;
    const catMatch = input.match(/(?:Category|categories)\s*:\s*([a-zA-Z0-9_-]+)/i);
    if (catMatch) explicitCategory = catMatch[1].trim().toLowerCase();
    const titleMatch = input.match(/^#+\s*(?:\[[^\]]+\]\s*)?(.+)$/m);
    if (titleMatch) title = titleMatch[1].trim();
  } else if (input && typeof input === 'object') {
    title = input.title || '';
    content = `${input.title || ''} ${input.context || ''} ${input.mistake || ''} ${input.correction || ''} ${input.rule || ''} ${input.content || ''}`;
    if (input.category) explicitCategory = String(input.category).trim().toLowerCase();
  }

  // If valid explicit category matches existing taxonomy, return with full confidence
  if (explicitCategory && CATEGORIES[explicitCategory]) {
    return {
      category: explicitCategory,
      label: CATEGORIES[explicitCategory].label,
      confidence: 1.0,
      scores: { [explicitCategory]: 1.0 },
      matchedKeywords: [explicitCategory],
      explicit: true,
    };
  }

  const tokens = tokenize(content);
  const titleTokens = new Set(tokenize(title));
  const scores = {};
  const matched = {};

  for (const [catKey, catDef] of Object.entries(CATEGORIES)) {
    if (catKey === 'general-operational') continue;
    let score = 0;
    matched[catKey] = [];

    for (const kw of catDef.keywords) {
      const kwTokens = kw.toLowerCase().split(/\s+/);
      const isMulti = kwTokens.length > 1;

      if (isMulti) {
        if (content.toLowerCase().includes(kw)) {
          score += 3.0 * catDef.weight;
          matched[catKey].push(kw);
          if (title.toLowerCase().includes(kw)) {
            score += 4.0;
          }
        }
      } else {
        const word = kwTokens[0];
        const occurrences = tokens.filter((t) => t === word).length;
        if (occurrences > 0) {
          score += (occurrences * 1.0) * catDef.weight;
          matched[catKey].push(word);
          if (titleTokens.has(word)) {
            score += 2.5;
          }
        }
      }
    }

    scores[catKey] = score;
  }

  // Find category with highest score
  let bestCategory = 'general-operational';
  let bestScore = 0;

  for (const [catKey, score] of Object.entries(scores)) {
    if (score > bestScore) {
      bestScore = score;
      bestCategory = catKey;
    }
  }

  const totalScore = Object.values(scores).reduce((a, b) => a + b, 0);
  const confidence = totalScore > 0 ? Math.min(1.0, Math.round((bestScore / Math.max(bestScore, 5)) * 100) / 100) : 0.1;

  return {
    category: bestCategory,
    label: CATEGORIES[bestCategory]?.label || 'General Operational',
    confidence,
    scores,
    matchedKeywords: matched[bestCategory] || [],
    explicit: false,
  };
}

/**
 * Ensures category index directories and category index files exist.
 *
 * @param {string} root - Repository root path
 * @returns {string} Path to categories directory
 */
function ensureCategoricalStructure(root) {
  const categoriesDir = path.join(root, 'docs', 'protocols', 'lessons', 'categories');
  fs.mkdirSync(categoriesDir, { recursive: true });

  for (const [catKey, catDef] of Object.entries(CATEGORIES)) {
    const catDir = path.join(categoriesDir, catKey);
    fs.mkdirSync(catDir, { recursive: true });

    const indexFile = path.join(catDir, 'INDEX.md');
    if (!fs.existsSync(indexFile)) {
      fs.writeFileSync(
        indexFile,
        `# Category: ${catDef.label} (\`lessons_learned/categories/${catKey}\`)

\`[CLASS:PRIME] [STATUS:ACTIVE] [DOC_TYPE:CATEGORY_INDEX] [VISIBILITY:COLLECTIVE]\`

> **Description:** ${catDef.description}

## Indexed Lessons

`,
        'utf8'
      );
    }
  }

  return categoriesDir;
}

/**
 * Routes a lesson into both:
 * 1. The categorical index under docs/protocols/lessons/categories/<category>/INDEX.md
 * 2. The tenant vault under User-Data/<tenant>/intelligence-artifacts/ if tenant provided
 *
 * @param {Object} params
 * @param {string} params.repoRoot - Root of TNF repo
 * @param {string} params.lessonFile - Relative or absolute path to lesson markdown file
 * @param {string} params.title - Lesson title
 * @param {string} [params.category] - Explicit category (or auto-classified)
 * @param {string} [params.tenant] - Committed tenant label (lane or agent identity; default 'collective')
 * @param {string} [params.vaultTenant] - Private vault key (OS login or TNF_LESSON_VAULT_TENANT); never written to the repo
 * @returns {Object} { category, categoryIndexPath, tenantRouted, tenantPath }
 */
/**
 * The private vault key is the OS login that owns ../User-Data/<login>/ — it is
 * resolved here, never written into a committed file. Override with
 * TNF_LESSON_VAULT_TENANT (tests, or a vault that is not the current user's).
 */
function resolveVaultTenant() {
  if (process.env.TNF_LESSON_VAULT_TENANT) return process.env.TNF_LESSON_VAULT_TENANT;
  try {
    return os.userInfo().username;
  } catch {
    return null;
  }
}

/**
 * `tenant` is the COMMITTED label (lane or agent identity, default
 * `collective`); `vaultTenant` is the private routing key. They were one value
 * until 2026-10-20, which stamped the operator's login into every new lesson
 * and index entry — see the owner-identifier rule.
 */
function routeLesson({ repoRoot, lessonFile, title, category, tenant = 'collective', vaultTenant = resolveVaultTenant() }) {
  ensureCategoricalStructure(repoRoot);

  const fullLessonPath = path.isAbsolute(lessonFile) ? lessonFile : path.join(repoRoot, lessonFile);
  let lessonContent = '';
  try {
    lessonContent = fs.readFileSync(fullLessonPath, 'utf8');
  } catch {
    lessonContent = title;
  }

  const classification = category && CATEGORIES[category]
    ? { category, label: CATEGORIES[category].label }
    : classifyLesson(lessonContent);

  const resolvedCategory = classification.category;
  const catIndexPath = path.join(repoRoot, 'docs', 'protocols', 'lessons', 'categories', resolvedCategory, 'INDEX.md');

  // Relative link to lesson file from category index dir
  const relPath = path.relative(path.dirname(catIndexPath), fullLessonPath);
  const entryDate = new Date().toISOString().slice(0, 10);
  const entryLine = `- [${title || path.basename(lessonFile, '.md')}](${relPath}) — recorded ${entryDate} (tenant: \`${tenant || 'collective'}\`)\n`;

  let existingIndex = fs.readFileSync(catIndexPath, 'utf8');
  if (!existingIndex.includes(path.basename(fullLessonPath))) {
    fs.appendFileSync(catIndexPath, entryLine, 'utf8');
  }

  let tenantRouted = false;
  let tenantPath = null;

  if (vaultTenant) {
    const userVault = path.resolve(repoRoot, '..', 'User-Data', vaultTenant, 'intelligence-artifacts');
    if (fs.existsSync(userVault)) {
      tenantPath = path.join(userVault, 'lessons-learned.json');
      let tenantLessons = [];
      try {
        if (fs.existsSync(tenantPath)) {
          tenantLessons = JSON.parse(fs.readFileSync(tenantPath, 'utf8'));
        }
      } catch {
        tenantLessons = [];
      }

      tenantLessons.push({
        id: path.basename(lessonFile, '.md'),
        title: title || path.basename(lessonFile, '.md'),
        category: resolvedCategory,
        lesson_file: path.relative(repoRoot, fullLessonPath),
        recorded_at: new Date().toISOString(),
      });

      fs.writeFileSync(tenantPath, JSON.stringify(tenantLessons, null, 2), 'utf8');
      tenantRouted = true;
    }
  }

  return {
    category: resolvedCategory,
    categoryIndexPath: path.relative(repoRoot, catIndexPath),
    tenantRouted,
    tenantPath: tenantPath ? path.relative(repoRoot, tenantPath) : null,
  };
}

module.exports = {
  CATEGORIES,
  resolveVaultTenant,
  classifyLesson,
  ensureCategoricalStructure,
  routeLesson,
  tokenize,
};
