#!/usr/bin/env node
/**
 * tnf-lessons-digest.cjs — Lessons-in-context injector for the self-improvement loop.
 *
 * Why: the lessons registry (~/.tnf/lessons-learned.md) was write-only — `tnf reflect`
 * and turn-end enforcement read it, but nothing LOADED lessons into agent context at
 * session start or before fleet work. The skill file SPECIFIED "Turn Zero: READ
 * handoff-current.json + lessons-learned.md", but a spec inside an unloaded skill is a
 * wish. This lib makes consumption mechanical: onboard and cycle preambles call it, and
 * the digest lands in the agent's context for free.
 *
 * Contract:
 *  - NEVER throws, NEVER exits non-zero. Lessons are context, not a gate. A missing or
 *    malformed registry yields an advisory note, and onboarding proceeds unchanged.
 *  - Parses the canonical heading format `### [YYYY-MM-DD] Title` (the only format
 *    `tnf reflect` counts — see lessons 2026-09-10/11 registry-format entries).
 *  - Surfaces: total count, last N entries (title + date + codified rule when present),
 *    entries with `Verified: N` (unverified) and `Amendment Proposed: Y` (pending).
 *
 * Usage:
 *   node scripts/lib/tnf-lessons-digest.cjs                    # human digest to stdout
 *   node scripts/lib/tnf-lessons-digest.cjs --json             # machine digest
 *   const digest = require('./tnf-lessons-digest.cjs'); digest.build({ recentLimit: 10 })
 */
'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { classifyLesson, CATEGORIES } = require('./tnf-lessons-classifier.cjs');

const REGISTRY_PATH = path.join(os.homedir(), '.tnf', 'lessons-learned.md');
const HEADING_RE = /^### \[(\d{4}-\d{2}-\d{2})\] (.+)$/;

function parseRegistry(registryPath = REGISTRY_PATH) {
  let raw;
  try {
    raw = fs.readFileSync(registryPath, 'utf8');
  } catch {
    return null;
  }
  const lines = raw.split('\n');
  const entries = [];
  let current = null;
  for (const line of lines) {
    const m = HEADING_RE.exec(line);
    if (m) {
      if (current) {
        if (!current.category) {
          const classified = classifyLesson(current);
          current.category = classified.category;
        }
        entries.push(current);
      }
      current = {
        date: m[1],
        title: m[2].trim(),
        rule: null,
        verified: null,
        amendment: null,
        category: null,
        tenant: null,
        line: line,
      };
    } else if (current) {
      const rule = /(?:Codified Rule|Rule)\s*:\s*(.+)/i.exec(line);
      if (rule && !current.rule) current.rule = rule[1].trim();
      const cat = /(?:Category|categories)\s*:\s*([a-zA-Z0-9_-]+)/i.exec(line);
      if (cat && !current.category) current.category = cat[1].trim().toLowerCase();
      const ten = /(?:Tenant|tenant_id)\s*:\s*([a-zA-Z0-9_-]+)/i.exec(line);
      if (ten && !current.tenant) current.tenant = ten[1].trim();
      if (!current.verified) {
        const v = /Verified\s*:\s*(Y|N)/i.exec(line);
        if (v) current.verified = v[1].toUpperCase();
      }
      if (!current.amendment) {
        const a = /Amendment Proposed\s*:\s*(Y|N)/i.exec(line);
        if (a) current.amendment = a[1].toUpperCase();
      }
    }
  }
  if (current) {
    if (!current.category) {
      const classified = classifyLesson(current);
      current.category = classified.category;
    }
    entries.push(current);
  }
  return entries;
}

/**
 * Build the digest. Options: { recentLimit, registryPath, category, tenant }.
 * Returns { ok, advisory?, total, filteredTotal, recentLimit, recent, unverified, pendingAmendments, byCategory }.
 */
function build({ recentLimit = 10, registryPath = REGISTRY_PATH, category = null, tenant = null } = {}) {
  let entries = parseRegistry(registryPath);
  if (!entries) {
    return {
      ok: true,
      advisory: `lessons registry not found at ${registryPath} — create it with the tnf-self-improvement-loop skill before session end`,
      total: 0,
      filteredTotal: 0,
      recentLimit,
      recent: [],
      unverified: [],
      pendingAmendments: [],
      byCategory: {},
    };
  }

  const byCategory = {};
  for (const e of entries) {
    const cat = e.category || 'general-operational';
    byCategory[cat] = (byCategory[cat] || 0) + 1;
  }

  const total = entries.length;
  if (category) {
    entries = entries.filter((e) => e.category === category.toLowerCase());
  }
  if (tenant) {
    entries = entries.filter((e) => !e.tenant || e.tenant === tenant);
  }

  const recent = entries.slice(-recentLimit).reverse().map((e) => ({
    date: e.date,
    title: e.title,
    rule: e.rule,
    category: e.category,
    tenant: e.tenant,
  }));
  const unverified = entries.filter((e) => e.verified === 'N').map((e) => e.title);
  const pendingAmendments = entries.filter((e) => e.amendment === 'Y').map((e) => e.title);
  return {
    ok: true,
    total,
    filteredTotal: entries.length,
    filterCategory: category,
    filterTenant: tenant,
    recentLimit,
    recent,
    unverified,
    pendingAmendments,
    byCategory,
  };
}

/** Human-readable digest block (for onboarding output / cycle preamble logs). */
function format(digest) {
  const out = [];
  if (digest.advisory) {
    out.push(`  (advisory) ${digest.advisory}`);
    return out;
  }
  const filterInfo = digest.filterCategory ? ` [filtered by category: ${digest.filterCategory}]` : '';
  out.push(`  registry: ${digest.total} lessons total (${digest.filteredTotal} matched${filterInfo}) | ${digest.unverified.length} unverified | ${digest.pendingAmendments.length} pending amendments`);
  
  if (digest.byCategory && Object.keys(digest.byCategory).length && !digest.filterCategory) {
    const catCounts = Object.entries(digest.byCategory).map(([k, v]) => `${k}: ${v}`).join(' | ');
    out.push(`  categories: ${catCounts}`);
  }

  out.push('  most recent lessons (read the registry before relying on stale knowledge):');
  for (const e of digest.recent) {
    const catTag = e.category ? ` [${e.category}]` : '';
    out.push(`   - [${e.date}]${catTag} ${e.title}`);
    if (e.rule) out.push(`       rule: ${e.rule}`);
  }
  if (digest.unverified.length) {
    out.push('  unverified lessons (check `Verified: N` claims against current reality before trusting):');
    for (const t of digest.unverified) out.push(`   - ${t}`);
  }
  if (digest.pendingAmendments.length) {
    out.push('  pending handoff amendments (proposed, awaiting operator acceptance):');
    for (const t of digest.pendingAmendments) out.push(`   - ${t}`);
  }
  return out;
}

function main() {
  const jsonMode = process.argv.includes('--json');
  const limitIdx = process.argv.indexOf('--recent-limit');
  const recentLimit = limitIdx !== -1 ? Number(process.argv[limitIdx + 1]) || 10 : 10;
  const catIdx = process.argv.indexOf('--category');
  const category = catIdx !== -1 ? process.argv[catIdx + 1] : null;
  const tenantIdx = process.argv.indexOf('--tenant');
  const tenant = tenantIdx !== -1 ? process.argv[tenantIdx + 1] : null;

  const digest = build({ recentLimit, category, tenant });
  if (jsonMode) {
    console.log(JSON.stringify(digest, null, 2));
  } else {
    console.log('=== Lessons Digest (self-improvement loop, consumption side) ===');
    for (const line of format(digest)) console.log(line);
  }
}

module.exports = { build, format, parseRegistry, REGISTRY_PATH, classifyLesson, CATEGORIES };
if (require.main === module) main();
