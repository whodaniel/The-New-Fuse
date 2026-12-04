#!/usr/bin/env node
/* eslint-disable no-console */
/**
 * Materialize `.skills/` as a verified VIEW of `.agent/skills/` authority.
 *
 * Directory symlinks are blocked by lint-staged (cannot backup beyond a
 * directory symlink). This adapter keeps real directories and copies
 * SKILL.md (+ optional sidecar files) from flat authority
 * `.agent/skills/<name>/` into `.skills/<name>/` when both trees share a name.
 *
 * Usage
 *   node scripts/skills/sync-skills-view.cjs            # write views + VIEW.json
 *   node scripts/skills/sync-skills-view.cjs --check    # report drift only (exit 1 on mismatch)
 *   node scripts/skills/sync-skills-view.cjs --json
 */

'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const ROOT = path.resolve(__dirname, '..', '..');
const AUTHORITY = path.join(ROOT, '.agent', 'skills');
const VIEW_ROOT = path.join(ROOT, '.skills');
const VIEW_META = path.join(VIEW_ROOT, 'VIEW.json');

const SIDECARS = new Set([
  'SKILL.md',
  'agents',
  'references',
  'scripts',
  'templates',
  'examples',
  'resources',
]);

function hashFile(abs) {
  return crypto.createHash('sha256').update(fs.readFileSync(abs)).digest('hex').slice(0, 16);
}

function listFlatSkillDirs(base) {
  if (!fs.existsSync(base)) return [];
  return fs
    .readdirSync(base, { withFileTypes: true })
    .filter((d) => d.isDirectory() && !d.name.startsWith('.'))
    .map((d) => d.name)
    .filter((name) => fs.existsSync(path.join(base, name, 'SKILL.md')));
}

function copyFile(src, dest) {
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(src, dest);
}

function syncTree(srcDir, destDir, relative = '') {
  const here = path.join(srcDir, relative);
  if (!fs.existsSync(here)) return { files: 0 };
  const st = fs.statSync(here);
  if (st.isFile()) {
    copyFile(here, path.join(destDir, relative));
    return { files: 1 };
  }
  let files = 0;
  for (const entry of fs.readdirSync(here, { withFileTypes: true })) {
    if (entry.name.startsWith('.')) continue;
    const rel = relative ? path.join(relative, entry.name) : entry.name;
    if (!relative && !SIDECARS.has(entry.name) && entry.name !== 'SKILL.md') {
      // Only promote known skill payload dirs at the top of a skill folder.
      if (entry.isDirectory()) continue;
    }
    const child = syncTree(srcDir, destDir, rel);
    files += child.files;
  }
  return { files };
}

function main(argv) {
  const checkOnly = argv.includes('--check');
  const asJson = argv.includes('--json');

  const authNames = new Set(listFlatSkillDirs(AUTHORITY));
  const viewNames = new Set(listFlatSkillDirs(VIEW_ROOT));
  const shared = [...authNames].filter((n) => viewNames.has(n)).sort();

  const mismatches = [];
  const synced = [];
  const missingAuthority = [...viewNames].filter((n) => !authNames.has(n)).sort();

  for (const name of shared) {
    const authSkill = path.join(AUTHORITY, name, 'SKILL.md');
    const viewSkill = path.join(VIEW_ROOT, name, 'SKILL.md');
    const ah = hashFile(authSkill);
    const vh = hashFile(viewSkill);
    if (ah === vh) {
      synced.push({ name, status: 'match', hash: ah });
      continue;
    }
    mismatches.push({ name, authority: ah, view: vh });
    if (!checkOnly) {
      const { files } = syncTree(path.join(AUTHORITY, name), path.join(VIEW_ROOT, name));
      synced.push({ name, status: 'updated', hash: ah, files });
    }
  }

  const meta = {
    role: 'verified-view',
    authorityRoot: '.agent/skills',
    viewRoot: '.skills',
    policy: 'Edit skill bodies only under .agent/skills. Regenerate views with sync-skills-view.cjs.',
    symlinkPolicy: 'directory-symlinks-forbidden-by-lint-staged',
    generatedAt: new Date().toISOString(),
    sharedNames: shared.length,
    mismatchedBefore: mismatches.length,
    viewOnlyNames: missingAuthority.length,
    checkOnly,
  };

  if (!checkOnly) {
    fs.mkdirSync(VIEW_ROOT, { recursive: true });
    fs.writeFileSync(VIEW_META, `${JSON.stringify(meta, null, 2)}\n`, 'utf8');
    // Tiny per-skill marker (file, not a directory symlink).
    for (const name of shared) {
      const marker = path.join(VIEW_ROOT, name, '.tnf-view.json');
      fs.writeFileSync(
        marker,
        `${JSON.stringify(
          {
            viewOf: `.agent/skills/${name}`,
            role: 'verified-view',
            syncedAt: meta.generatedAt,
          },
          null,
          2,
        )}\n`,
        'utf8',
      );
    }
  }

  const report = {
    ...meta,
    mismatches: checkOnly ? mismatches : mismatches.map((m) => ({ ...m, action: 'synced' })),
    viewOnlySample: missingAuthority.slice(0, 20),
  };

  if (asJson) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(
      `skills-view: shared=${shared.length} mismatch=${mismatches.length} viewOnly=${missingAuthority.length} mode=${checkOnly ? 'check' : 'sync'}`,
    );
    if (mismatches.length) {
      for (const m of mismatches.slice(0, 30)) {
        console.log(`  ${checkOnly ? 'DRIFT' : 'SYNCED'} ${m.name} auth=${m.authority} view=${m.view}`);
      }
      if (mismatches.length > 30) console.log(`  … +${mismatches.length - 30} more`);
    }
    if (!checkOnly) console.log(`wrote ${path.relative(ROOT, VIEW_META)}`);
  }

  if (checkOnly && mismatches.length) process.exit(1);
}

main(process.argv.slice(2));
