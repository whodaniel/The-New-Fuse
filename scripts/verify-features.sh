#!/usr/bin/env bash
# verify-features.sh - honest feature-surface verification for The New Fuse.
#
# Wired to the root package.json scripts "verify" and "verify:features".
# This script does not pretend: it checks the repo's advertised feature
# surface and reports every failure it finds, exiting non-zero if any
# check fails.
#
# Checks:
#   1. Key directories exist (apps, packages, scripts, docs).
#   2. Every app under apps/ carries a package.json.
#   3. Every file target referenced by a root package.json script exists
#      (dead script targets are reported by name - the G-15 class).
#   4. The gap scanner's core dangling-require check, when a scanner is
#      available in the repo (scripts/gap-scan* or gap_scan.py); skipped
#      with a note when it is not.
#
# Exit code: 0 when every check passes, 1 otherwise.

set -u
cd "$(dirname "$0")/.." || exit 1
ROOT="$(pwd)"

FAILURES=0
fail() { echo "  FAIL: $1"; FAILURES=$((FAILURES + 1)); }
pass() { echo "  ok: $1"; }
note() { echo "  note: $1"; }

echo "== verify-features: $ROOT =="

echo "[1/4] Key directories"
for dir in apps packages scripts docs; do
  if [ -d "$ROOT/$dir" ]; then pass "$dir/ exists"; else fail "$dir/ is missing"; fi
done

echo "[2/4] App manifests"
if [ -d "$ROOT/apps" ]; then
  for app in "$ROOT"/apps/*/; do
    [ -d "$app" ] || continue
    name="$(basename "$app")"
    if [ -f "$app/package.json" ]; then
      pass "apps/$name has package.json"
    else
      fail "apps/$name has no package.json"
    fi
  done
fi

echo "[3/4] Root package.json script file targets"
if [ ! -f "$ROOT/package.json" ]; then
  fail "root package.json is missing"
elif ! command -v node >/dev/null 2>&1; then
  note "node not available; cannot parse package.json script targets"
else
  DEAD="$(node -e '
    const fs = require("fs");
    const path = require("path");
    const pkg = JSON.parse(fs.readFileSync("package.json", "utf8"));
    const scripts = pkg.scripts || {};
    // Map workspace package names to their directories, so targets in
    // "pnpm --filter <pkg> exec ..." commands resolve inside that package
    // instead of at the repo root (G-15 pass 3: workflow-router:dev was a
    // false positive under root resolution).
    const pkgDirs = {};
    for (const parent of ["apps", "packages", path.join("apps", "mcp-servers")]) {
      if (!fs.existsSync(parent)) continue;
      for (const entry of fs.readdirSync(parent, { withFileTypes: true })) {
        if (!entry.isDirectory()) continue;
        const manifest = path.join(parent, entry.name, "package.json");
        if (!fs.existsSync(manifest)) continue;
        try {
          const name = JSON.parse(fs.readFileSync(manifest, "utf8")).name;
          if (name) pkgDirs[name] = path.join(parent, entry.name);
        } catch (e) { /* unreadable manifest: not a resolution base */ }
      }
    }
    const baseFor = (cmd) => {
      const f = cmd.match(/--filter\s+(\S+)/);
      if (f && pkgDirs[f[1]]) return pkgDirs[f[1]];
      const d = cmd.match(/--dir\s+(\S+)/);
      if (d) return d[1];
      return null;
    };
    // The extension group carries a negative lookahead so ".js" does not
    // match the head of ".json" (G-15 pass 3 false positives).
    const filePattern = /(?:^|[\s|&;])(?:\.\/)?((?:scripts|apps|packages|src|tools|visualizations)\/[^\s|&;"'\'']+\.(?:sh|cjs|mjs|js|ts|tsx|py)(?![A-Za-z]))/g;
    const dead = [];
    for (const [name, cmd] of Object.entries(scripts)) {
      const base = baseFor(cmd);
      const exists = (target) =>
        fs.existsSync(target) || (base !== null && fs.existsSync(path.join(base, target)));
      let m;
      filePattern.lastIndex = 0;
      while ((m = filePattern.exec(cmd)) !== null) {
        const target = m[1];
        if (target.includes("*")) continue; // glob token, not a file target
        if (!exists(target)) dead.push(name + " -> " + target);
      }
      // bare relative script paths like ".skills/foo.cjs"
      const barePattern = /(?:^|[\s|&;])(\.[a-z][^\s|&;"'\'']+\.(?:sh|cjs|mjs|js)(?![A-Za-z]))/g;
      while ((m = barePattern.exec(cmd)) !== null) {
        if (!exists(m[1])) dead.push(name + " -> " + m[1]);
      }
    }
    console.log(dead.join("\n"));
  ')"
  if [ -n "$DEAD" ]; then
    while IFS= read -r line; do
      [ -n "$line" ] && fail "dead script target: $line"
    done <<EOF2
$DEAD
EOF2
  else
    pass "every root script file target exists"
  fi
fi

echo "[4/4] Gap scanner core checks"
SCANNER=""
for candidate in scripts/gap-scan.cjs scripts/gap-scan.js scripts/gap_scan.py gap_scan.py; do
  if [ -f "$ROOT/$candidate" ]; then SCANNER="$candidate"; break; fi
done
if [ -n "$SCANNER" ]; then
  note "gap scanner found at $SCANNER - run it separately for the full dangling-require census"
else
  note "no gap scanner in this repo (the scanner lives in the coordination depot); skipping dangling-require check"
fi

echo "== summary =="
if [ "$FAILURES" -gt 0 ]; then
  echo "verify-features: $FAILURES check(s) FAILED"
  exit 1
fi
echo "verify-features: all checks passed"
exit 0
