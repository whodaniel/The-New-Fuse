#!/usr/bin/env python3
"""Generate apps/frontend/src/data/visualizerRegister.json from the visualizer
fold-in census/register document:

  ~/workspace/goals/bridge-all-my-ai-platforms-into-one-hub/files/
    visualizer-fold-in-and-layout-schema-2026-12-13.md

The register document is the single source of truth. This script parses its
three tables (section 2 modality census, section 3 fold-in map V-01..V-47,
section 4.2 recovered entries R-01..R-30) and emits the JSON the super-admin
Visualizers surface (src/pages/Admin/VisualizersAdmin.tsx) renders.

The LINKS overlay below is the only hand-maintained part: live routes and
embed targets verified against apps/frontend/src/ComprehensiveRouter.tsx and
apps/frontend/public/visualizations/ on 2026-12-13. Entries not listed here
are summary-only on the surface (V2-only, local-only, external-repo, or
not-yet-hosted surfaces), which the register itself records.

Usage:
  python3 apps/frontend/scripts/generate-visualizer-register.py [census.md] [out.json]
Defaults: census = the bridge goal file above; out = ../src/data/visualizerRegister.json
relative to this script.
"""
import json
import re
import sys
from pathlib import Path

DEFAULT_CENSUS = Path.home() / (
    "workspace/goals/bridge-all-my-ai-platforms-into-one-hub/files/"
    "visualizer-fold-in-and-layout-schema-2026-12-13.md"
)
QUADRANT_STATE = Path.home() / (
    "workspace/goals/bridge-all-my-ai-platforms-into-one-hub/files/quadrant-tui-state.json"
)

# Live routes / embeds verified 2026-12-13 against ComprehensiveRouter.tsx
# and public/visualizations/ in this repo.
LINKS = {
    "V-02": {"route": "/visualizations/master-graph"},
    "V-05": {"route": "/admin/control-panel"},
    "V-07": {"route": "/admin/system-metrics"},
    "V-08": {"route": "/admin/api-analytics"},
    "V-12": {"route": "/analytics"},
    "V-17": {"route": "/visualizations/terminals"},
    "V-22": {"route": "/graph-demo"},
    "V-36": {"route": "/agents"},
    "V-41": {"route": "https://poker.ai-arcade.xyz", "external": True},
    "R-01": {"route": "/workflows/nexus"},
    "R-04": {"route": "/llm-rankings"},
    "R-06": {"route": "/visualizations"},
    "R-07": {
        "route": "/visualizations/surface?src=/visualizations/dashboard.html",
        "embed": "/visualizations/dashboard.html",
    },
    "R-09": {"route": "/macro-timeline"},
    "R-10": {"route": "/platform-parity"},
    "R-13": {"route": "/fairtable"},
    "R-14": {"route": "/terminals/mirror"},
    "R-30": {
        "route": "/visualizations/surface?src=/visualizations/quadrant-tui-2026-12-13.html",
        "embed": "/visualizations/quadrant-tui-2026-12-13.html",
    },
}


def clean(text: str) -> str:
    text = text.replace("**", "")
    text = re.sub(r"`([^`]*)`", r"\1", text)
    text = re.sub(r"\s+", " ", text)
    return text.strip()


def split_row(line: str):
    # Table rows in the census contain no escaped pipes.
    cells = [c.strip() for c in line.strip().strip("|").split("|")]
    return cells


def norm_state(raw: str) -> str:
    t = clean(raw).upper()
    if t.startswith("REALIZED"):
        return "REALIZED"
    if t.startswith("GAP"):
        return "GAP"
    if t.startswith("FOLDED"):
        return "FOLDED"
    if t.startswith("BINDING DESIGNED"):
        return "BINDING DESIGNED"
    return clean(raw)


def main() -> int:
    census_path = Path(sys.argv[1]) if len(sys.argv) > 1 else DEFAULT_CENSUS
    out_path = (
        Path(sys.argv[2])
        if len(sys.argv) > 2
        else Path(__file__).resolve().parent.parent / "src" / "data" / "visualizerRegister.json"
    )
    lines = census_path.read_text(encoding="utf-8").splitlines()

    modalities = {}  # id -> {id,name,exposes,group}
    entries = []
    group = ""
    section = ""
    for line in lines:
        if line.startswith("## "):
            section = line
        m = re.match(r"### 2\.(\d)\s+(.*)", line)
        if m:
            group = clean(m.group(2))
        if not line.startswith("|"):
            continue
        cells = split_row(line)
        if not cells:
            continue
        first = cells[0]
        # --- modality census rows (section 2) ---
        if re.fullmatch(r"M-\d+", first) and len(cells) >= 3 and "## 2" in section:
            modalities[first] = {
                "id": first,
                "name": clean(cells[1]),
                "exposes": clean(cells[2]),
                "group": group,
            }
            continue
        # --- original register rows (section 3) ---
        vm = re.fullmatch(r"(V-\d+)\s+(.*)", first)
        if vm and len(cells) >= 4:
            mods = re.findall(r"M-\d+", cells[1])
            entries.append(
                {
                    "id": vm.group(1),
                    "name": clean(vm.group(2)),
                    "kind": "registered",
                    "modalities": mods,
                    "foldInState": norm_state(cells[2]),
                    "description": "",
                    "insight": "",
                    "foldInDetail": clean(cells[3]),
                    "source": "",
                }
            )
            continue
        # --- recovered rows (section 4.2) ---
        if re.fullmatch(r"R-\d+", first) and len(cells) >= 4:
            surface = cells[1]
            name_m = re.match(r"\*\*(.+?)\*\*", surface)
            if name_m:
                name = clean(name_m.group(1))
                rest = surface[name_m.end():]
            else:
                parts = re.split(r"\s+—\s+", surface, maxsplit=1)
                name = clean(parts[0])
                rest = parts[1] if len(parts) > 1 else ""
            rest = rest.lstrip(" —-").strip()
            sources = re.findall(r"`([^`]+)`", surface)
            mods = list(dict.fromkeys(re.findall(r"M-\d+", surface + " " + cells[2])))
            state = norm_state(cells[3])
            description = clean(rest)
            fold_detail = clean(cells[3])
            if state == "REALIZED":
                # The surface cell still carries the pre-realization "not
                # located" text; the state cell carries what was built.
                description = re.sub(
                    r"^REALIZED\s+[\d-]+ — ", "", fold_detail
                )
                fold_detail = clean(rest)
            entries.append(
                {
                    "id": first,
                    "name": name,
                    "kind": "recovered",
                    "modalities": mods,
                    "foldInState": state,
                    "description": description,
                    "insight": clean(cells[2]),
                    "foldInDetail": fold_detail,
                    "source": "; ".join(sources[:3]),
                }
            )
            continue

    # V-entry descriptions: what each surface exposes, per its modalities (S2).
    for e in entries:
        if e["kind"] == "registered":
            seen = []
            for mid in e["modalities"]:
                mod = modalities.get(mid)
                if mod and mod["exposes"] not in seen:
                    seen.append(mod["exposes"])
            e["description"] = " · ".join(seen)
        link = LINKS.get(e["id"])
        if link:
            e["route"] = link["route"]
            if link.get("external"):
                e["external"] = True
            if link.get("embed"):
                e["embed"] = link["embed"]

    # R-30 state summary from its adjacent state artifact.
    if QUADRANT_STATE.exists():
        state = json.loads(QUADRANT_STATE.read_text(encoding="utf-8"))
        for e in entries:
            if e["id"] == "R-30":
                e["stateSummary"] = {
                    "schema": state.get("schema"),
                    "generatedAtUtc": state.get("generated_at_utc"),
                    "quadrants": [q.get("title") for q in state.get("quadrants", [])],
                }

    counts = {}
    for e in entries:
        counts[e["foldInState"]] = counts.get(e["foldInState"], 0) + 1

    doc = {
        "spec": "tnf.visualizer-register/1",
        "generatedFrom": census_path.name,
        "sourceDocument": (
            "bridge goal files: visualizer-fold-in-and-layout-schema-2026-12-13.md "
            "(regenerate with apps/frontend/scripts/generate-visualizer-register.py)"
        ),
        "totals": {
            "entries": len(entries),
            "modalities": len(modalities),
            "byState": counts,
            "liveLinked": sum(1 for e in entries if e.get("route")),
        },
        "totalsNote": (
            "byState is parsed from the register's per-entry rows. The source "
            "document's headline counts (FOLDED 13 / BINDING DESIGNED 53 / GAP 11, "
            "with R-30's REALIZED counted inside them) differ by one entry in "
            "three buckets from the row-level parse (14 / 52 / 10 + 1 REALIZED); "
            "the rows are authoritative here."
        ),
        "modalities": [modalities[k] for k in sorted(modalities)],
        "entries": entries,
    }
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(doc, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"entries={len(entries)} modalities={len(modalities)} states={counts} -> {out_path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
