# TNF Department Standard

**Status:** PLACED. **Public edition:** this document is derived from the internal department standard; the mechanism it describes is identical. User-specific operational record (individual names, internal ledger entry numbers, and internal review identifiers) is omitted from this edition. This document is the routing standard for department additions and changes. It does not ratify any departments charter draft, which remains a **draft, unratified**, and it does not resolve the standing structural divergences named in §4 — those stand **named, not resolved** (see §4).

This standard has three legs: **prose** (what a department is), **procedure** (the concrete steps an adding agent executes), and **loop** (the standing review that keeps the structure fitted over time). A leg missing is a defect.

---

## 1. Prose — the department primitive

- **Department (fleet sense):** a **modal** unit of fleet work — a mode the fleet takes on, constituted from the existing schema scaffolding (charter anatomy + §7 self-description form + shared ledger record), never a new org-chart artifact invented in parallel.
- **The stock catalog concept:** the department is a **primitive with a stock standard set** — a generalized organizational structure shipped in the open-source codebase and **provisioned into every user's account at account creation**. The stock set is part **core** (what makes TNF's orchestration logic unique) and part **generic corporate structure** (ordinary organizational functions). Which parts are core and which are generic is the **core/generic boundary**; changing it is the operator's ruling (see §3).
- **Per-account instantiation:** the stock primitive is modified per account through the user's own configuration. A department created inside one account is an instantiation of the stock primitive under that account's configuration — its three layers (skill, §7 definition, ledger record) instantiated under the account — not a bespoke structure. Stock changes and per-account instantiations are different rulings with different blast radius, and every proposal states which one it is.
- **Three layers:** every department exists as (1) **method** — a skill; (2) **definition** — a §7-form agent definition held with the charter/schema material; (3) **record** — shared ledger entries plus board tasks, filed read-before-write, with identifiers claimed from the live records.
- **Charter anatomy:** mandate / review process / sub-managerial procedures / staffing responsibilities, plus explicit bounds. (Anatomy source: a departments charter draft — **unratified**; this standard adopts its anatomy as form, not its department set as settled.)
- **Trust tiers:** the §8 scale only — **unvetted → probed → vetted → adopted**. No other phrase is a trust tier.
- **Naming:** all department naming is checked against the LOCKED system lexicon, `docs/protocols/TNF_SYSTEM_LEXICON.md`. No off-lexicon coinages; coinages are the operator's. One naming flag, recorded rather than settled: "Organizational Design" — the name of the expert this standard routes through — is operator-given and does not appear in the LOCKED lexicon's department entry; its lexicon admission is pending an operator ruling, so the name is recorded as a process state (admission pending), not as lexicon-settled.
- **Work arrives as responsibilities:** lane + schedule + skill base — never bare name assignment.
- **Versioning:** department definitions carry version numbers and increment on **every material change**. Fine-grained, routine re-versioning is the norm.
- **The routing rule:** **every new department, and every material change to an existing department's definition, routes through the Organizational Design expert** (`organizational-design-expert`; method skill `organizational_design`) **for review and placement** before it is placed. No department is self-placed.

## 2. Procedure — adding a department, step by step

An agent adding a department executes these steps in order:

1. **Draft the definition** on the §7 self-description form: entity, kind, declared_capabilities, inputs, outputs, trust_tier (a §8-scale value), bounds — plus the supplementary §7 dimensions: LLM (swappable), harness, traits, connections, skills, adapters, history, memory stores (kind and scope only; metadata is the payload, private contents are not), temporal state. Attach a charter section in the four-part anatomy plus explicit bounds. State the definition's version (a new department starts at 1.0.0).
2. **State the layer and the set** in the proposal: stock catalog vs one account's configuration; catalog enumeration vs fleet/modal set. Name any known divergence the proposal touches.
3. **Submit the proposal to the Organizational Design expert.** Submission is a ledger-filed proposal (or a board task carrying it) naming the draft definition, its version, and the proposer.
4. **The expert runs the review checklist** (the 14-step checklist in the `organizational_design` skill: front-load, layer/set confirmation, mandate non-overlap against every existing department, lexicon naming check, enumeration discipline, charter anatomy, §7 core and supplementary completeness, §8 tier assignment with rationale, three-layer placement verification, work-as-responsibilities, authority classification, divergence naming, ruling issuance).
5. **The expert issues a versioned ruling** — ruling id, date, definition version ruled on, checklist results line by line with evidence, verdict (PLACED / PLACED-WITH-CONDITIONS / ESCALATED / REJECTED-TO-SENDER), rationale. Escalated items (stock catalog, core/generic boundary, adopted promotions, divergence resolutions, charter ratification, coinages) go to the operator with a concrete proposal attached.
6. **Placement of the three layers** (on a PLACED or satisfied PLACED-WITH-CONDITIONS verdict): file the method skill in the skills home, file the definition with the charter/schema material, file the record in the shared ledger — each verified by read-back.
7. **Ledger filing:** the ruling, the placement, and any prompting for a next action are filed to the shared ledger as signed entries in the same cycle.
8. **Version bump:** every change the ruling required is reflected in the definition, and the definition's version increments for it. A placement whose definition version did not move when its content changed is a defect.

## 3. Loop — the standing review

- **Reviewer of record:** the **Organizational Design expert** is the reviewer of record for department additions and material definition changes. Its rulings are the record that a department was reviewed and placed; an unruled department is an unplaced department.
- **Proactive sweep cycle (cadence PROPOSED):** the expert runs periodic sweeps of the existing structure — departments, definitions, tiers, names — using the divergence-sweep method, detects drift and duplication before proposals arrive, and brings consolidation proposals, with their prompting, to the ledger and to the operator. Cadence is **PROPOSED weekly**, aligned with the divergence-sweep loop proposal. **PROPOSED, not active:** the cycle activates only on operator ratification; this standard creates no schedule.
- **Proactive data collection:** the proactive cycle includes examining account and usage data patterns for structural signal — what departments, roles, and configurations accounts actually grow in practice, compared against the stock set provisioned at creation — because TNF needs conscious effort into proactive data collection. A department nobody instantiates, a configuration every account adds by hand, or a role pattern the stock set lacks each becomes a consolidation or stock-catalog proposal candidate. The bound is the §7 bound: structural and aggregate patterns only; **metadata is the payload — private contents are not the expert's material.** Stock-catalog proposals from this signal escalate to the operator like all stock changes.
- **Authority during the loop** is unchanged: standard per-account placements are the expert's own; stock catalog changes, core/generic boundary changes, promotions to adopted, divergence resolutions, charter ratification, and coinages escalate to the operator.

## 4. Standing named divergences (not resolved by this standard)

- **Disjoint enumerations** — multiple department enumerations (a corporate catalog, a charter-draft set, and a modal operating set) share almost no names; a "one catalog, two views" consolidation proposal awaits an operator ruling.
- **"Department" vs "cluster"** — some sources hold named departments distinct from clusters; other documents call the clusters "departments." Unsettled.
- **Off-scale tier values** — at least one existing department definition declares a trust-tier value that is not on the §8 scale. New definitions use the §8 scale; a recorded off-scale value stands as recorded until the operator rules.
- The **departments charter draft** remains **unratified**. This standard uses its anatomy as the form for charter sections; it does not enact the draft.
