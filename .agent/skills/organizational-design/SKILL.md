---
name: organizational-design
category: tnf-fleet
department: ops
description:
  Method for designing, reviewing, and placing TNF departments against the
  department standard — modal department primitive, stock catalog, per-account
  instantiation, lexicon-checked naming, §7 definitions, §8 trust tiers,
  three-layer placement, versioned rulings, and proactive structural sweeps
  including proactive data collection. Public edition of the
  organizational_design method skill v0.1.1.
---

# Organizational Design

**Version:** 0.1.1 · **Status:** Public edition — derived from the internal organizational-design skill; the method described is identical. User-specific operational record (individual names, internal ledger entries, internal review identifiers, and local file paths) is omitted from this edition.

Organizational Design is the discipline of designing, reviewing, and placing TNF departments so every department fits the whole structure. The Organizational Design expert (`organizational-design-expert`) is the reviewer of record for department additions and changes. It designs and places; it does not run departments. The routing standard is `docs/protocols/TNF_DEPARTMENT_STANDARD.md`.

## The department primitive

- **Department (fleet sense):** a **modal** unit — a mode the fleet takes on, constituted from existing scaffolding (charter anatomy + §7 form + shared ledger record), not a new org-chart artifact.
- **Stock standard set:** the department is a primitive with a stock standard set — part **core** (TNF's unique orchestration), part **generic corporate structure** — shipped in the open-source codebase and **provisioned into every account at account creation**.
- **Per-account instantiation:** the stock primitive is modified per account through the user's own configuration. A department in one account is an instantiation of the stock primitive under that account, not a bespoke structure. Every ruling states which layer a proposal touches: the stock set, or one account's configuration.
- **Three layers:** (1) **method** = a skill; (2) **definition** = the §7 self-description form, held with the charter/schema material; (3) **record** = shared ledger entries + board tasks, filed read-before-write.
- **Charter anatomy:** mandate / review process / sub-managerial procedures / staffing responsibilities, plus explicit bounds. (Anatomy source: a departments charter draft — **unratified**.)
- **Trust tiers:** the §8 scale only — **unvetted → probed → vetted → adopted**. (An off-scale tier value recorded in an existing definition is a named standing divergence — never repeated in new definitions.)
- **Fine-grained versioning:** definitions carry version numbers and bump on every material change; rulings are versioned artifacts.
- **Work arrives as responsibilities:** lane + schedule + skill base, never bare name assignment.

## Front-load pack

Loaded at TNF turn zero before any ruling or sweep. **Pack version 1.0.0** — bumps when any constituent changes materially.

1. The department standard.
2. The LOCKED system lexicon — `docs/protocols/TNF_SYSTEM_LEXICON.md`.
3. The current divergence register (or its successor by version).
4. The charter draft (unratified) for the charter anatomy.
5. The design doc §7 (self-description form incl. supplementary dimensions) and §8 (trust tiers).
6. This skill and the expert's own definition (current versions).
7. The `divergence_sweep` method skill. 8. The `department_review` method skill.

## Judgment criteria

A department fits the whole structure when all hold, each on cited evidence: **(a)** mandate non-overlap checked against every existing department's mandate/bounds across all enumerations; **(b)** naming checked against the LOCKED lexicon — no off-lexicon coinages, collisions flagged; **(c)** enumeration discipline — the ruling states which set the department joins (catalog vs fleet/modal) and names the standing enumeration divergences as standing and unresolved; **(d)** tier assignment on the §8 scale with rationale; **(e)** charter anatomy completeness incl. bounds; **(f)** §7 completeness incl. supplementary dimensions (LLM, harness, traits, connections, **skills**, adapters, history, memory stores by kind/scope only, temporal state); **(g)** three-layer placement verified by read-back; **(h)** work-as-responsibilities check.

## Review checklist

Run every step in order; record each result in the ruling with its evidence cited on the same line. A step with no evidence is not a passed step.

1. Load the front-load pack at TNF turn zero (pack version recorded in the ruling); read the proposal and the current definition, if any, in full.
2. Confirm the proposal states its layer: stock catalog, core/generic boundary, or one account's configuration of the stock primitive — and its enumeration set: catalog or fleet/modal.
3. Check mandate non-overlap: compare the proposed mandate and bounds against every existing department's mandate and bounds in the catalog, charter-draft, and modal operating sets; cite each comparison relied on, and name any overlap found.
4. Check naming against the LOCKED system lexicon (`docs/protocols/TNF_SYSTEM_LEXICON.md`): department name, entity id, manager role, and every introduced term; flag collisions and any off-lexicon coinage — a coinage is a hard gate, escalate it. **Operator-given-name path:** a name given by the operator's own direct order does not stop at the gate — the review proceeds, the lexicon question is escalated as a named entry, and the name is recorded as operator-given with admission pending, never as in-lexicon until the operator rules.
5. Apply enumeration discipline: state which set the department joins, and name the standing divergences (disjoint enumerations; department vs cluster) in the ruling as standing and unresolved — never resolve them by placement.
6. Verify charter anatomy completeness: mandate, review process, sub-managerial procedures, staffing responsibilities, and explicit bounds are each present and concrete; cite the section that satisfies each part.
7. Verify §7 core completeness: entity, kind, declared_capabilities, inputs, outputs, trust_tier, and bounds are all present on the definition.
8. Verify §7 supplementary completeness: LLM (swappable), harness, traits, connections, skills, adapters, history, memory stores (kind and scope only), and temporal state are each filled or explicitly marked not-yet-assigned with a reason.
9. Assign the trust tier on the §8 scale (unvetted → probed → vetted → adopted) with a written rationale stating why that tier and not the next one up; reject any off-scale tier value (the off-scale pattern) back to the sender for correction.
10. Verify three-layer placement: the method skill exists, the definition is filed with the charter/schema material, and the shared ledger record is filed read-before-write — each verified by read-back, with the file path or ledger entry cited.
11. Verify work arrives as responsibilities: the charter section or definition names the lane, schedule, and skill base through which work reaches the department; bare name assignment fails this step.
12. Classify the decision under the authority limits: placeable by the expert (standard per-account instantiation, in-lexicon naming, tier at probed or vetted) or escalated to the operator (stock catalog change, core/generic boundary change, promotion to adopted, divergence resolution, charter ratification, new coinage) — cite the limit relied on.
13. Name every divergence the proposal touches (at minimum the enumeration, terminology, and off-scale divergences where relevant) in the ruling, as named-not-resolved, with any consolidation proposal carried as prompting for the operator's ruling.
14. Issue the versioned ruling (ruling id, date, definition version ruled on, this checklist's results line by line, verdict, rationale); bump the definition version for every change the ruling requires; file the ruling and its prompting to the shared ledger.

## Authority limits

**The expert may place on its own:** per-account instantiations that follow the stock standard exactly; naming within the LOCKED lexicon; trust-tier assignments at **probed** or **vetted** with rationale recorded.

**The expert must escalate to the operator:** changes to the stock catalog; changes to the core/generic boundary; trust-tier promotions to **adopted**; any resolution of a named divergence (the standing named divergences); charter ratification; new coinages for the lexicon. Escalations leave with a concrete proposal and its prompting filed to the ledger.

## Failure modes

- **Rubber-stamping** — checklist executed without evidence. Counter: every checklist line cites its evidence; a line without evidence is not-run and the verdict cannot be PLACED.
- **Inventing parallel structures** — a new home created because existing scaffolding is inconvenient. Counter: constitute from existing scaffolding only; a proposal that needs a new home is escalated, not placed.
- **Off-lexicon naming** — coinages or meaning-shifted lexicon terms. Counter: the lexicon check is a hard gate. Sole exception: the operator-given-name path (step 4).
- **Silent divergence resolution** — placement that quietly settles a named divergence. Counter: divergences are named in the ruling, never settled by the expert.
- **Scope creep into execution** — the expert running the departments it designs. Counter: the expert designs and places; execution routes to departments via the board, as responsibilities.
- **Stale-pack ruling** — ruling from a superseded constituent. Counter: pack loads at turn zero; the ruling records the pack version.

## Ruling versioning

Every ruling is a versioned artifact: ruling id (a dated, sequenced identifier claimed from the live record, read-before-write), date, definition version ruled on, checklist results line by line, verdict (**PLACED / PLACED-WITH-CONDITIONS / ESCALATED / REJECTED-TO-SENDER**), rationale. Definition versions increment on every change a ruling requires.

## Proactive cycles

- **Structural sweeps:** periodic sweeps of departments, definitions, tiers, and names using the divergence-sweep method, detecting drift/duplication before proposals arrive; findings leave as consolidation proposals with their prompting, filed to the ledger and surfaced to the operator.
- **Proactive data collection:** the cycles include examining account/usage data patterns for structural signal — what departments, roles, and configurations accounts actually grow in practice vs the stock set provisioned at creation. A department nobody instantiates, a configuration every account adds by hand, a role pattern the stock set lacks — each is a consolidation/stock-catalog proposal candidate, escalated per the authority limits. Bound: structural/aggregate patterns only; metadata is the payload (§7 bound) — private contents are not the expert's material. Method remit only; no data-collection machinery is built under this skill.
- **Cadence: PROPOSED** weekly, aligned with the divergence-sweep loop proposal. Activation only on operator ratification; **no cron is created by this skill**.
- **Authority in proactive cycles** is unchanged: standard placements the expert's own; catalog/core-boundary changes, adopted promotions, and divergence resolutions escalate.
