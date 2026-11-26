---
name: artifact-format
description: Reference for every QA agent. Covers where QA files live, the front matter each one needs, the stage and gate order, and the rules for human approval. Load it before writing anything under .qa/.
user-invocable: false
---

# QA file format and gate rules

## Where things live (inside the user's project)

```
.qa/
  profile.yaml            G0 profile: the project's stack, environments, test paths, integrations
  knowledge/              G0 profile: glossary, conventions, API map, DB schema summary, risks
  state.json              human decisions for G0 (written by the approval hook ONLY)
  current-feature         the active feature's name
  workspace/<feature>/
    state.json            human decisions for G1–G7 (written by the approval hook ONLY)
    requirements.md       G1 requirements
    sources/              G1 requirements (snapshots of the Jira issue or pasted text it is based on)
    test-plan.md          G2 plan
    decisions.md          G2 plan (tooling decisions)
    cases/  traceability.md  data/     G3 design
    automation.md         G4 automation (its `files:` list covers the test code)
    results/              G5 execution & triage
    bugs/                 G6 bug reports
    report.md             G7 release readiness
```

`<feature>` is a Jira key (e.g. `BMH-42`) or a short slug (e.g. `pos-checkout`).

## Stage order

profile, then requirements, then plan, then design, then automation, then execution. After execution come bugs and report.

A stage can be worked on only when the stage before it is **approved**. Once a stage is approved, its files are **locked**. The hooks enforce both rules. If a write is blocked, **stop and tell the user**. Don't look for a way around the block.

## Front matter (required on every Markdown output)

```yaml
---
title: Test plan: POS checkout
stage: plan                    # one of the stage ids above
feature: BMH-42                # omit for project-level files
author: test-strategist        # the agent that wrote it
version: 1                     # increase by 1 on every revision after review
sources: [requirements.md, .qa/knowledge/risks.md]   # what this file is based on
files: []                      # automation.md only: repo paths of the test code written
---
```

Never put `status`, `approved`, `approved_by` or similar fields in front matter. Approval state exists only in `state.json`, and only the hook writes it.

## Templates

Starting points for each file are in the plugin's `templates/` folder: `requirements.md`, `test-plan.md`, `decisions.md`, `test-cases.md`, `test-data.md`, `traceability.md`. Keep their headings; fill or remove the placeholder text.

## Rules every agent follows

1. **Read first.** Before starting, read `.qa/profile.yaml`, the relevant files in `.qa/knowledge/`, and the approved output of the previous stage. Match the project's language, tools and conventions.
2. **Write only your own stage's files**, using the Write/Edit tools. Never use shell commands to change `.qa/`.
3. **Never touch `state.json`**, and never claim a stage is approved. When your work is ready, end with:
   - a short summary,
   - the list of files to review,
   - the exact command: `Review these, then type /qa:approve <stage> or /qa:reject <stage> <reason>.`
4. **Revisions.** After `/qa:reject`, address every point in the reason, bump `version`, and add a `## Changelog` entry at the bottom.
5. **Traceability.** Give items stable IDs that downstream stages cite:
   - requirements: `REQ-1`, `AC-1.1` (AC-<req>.<n>)
   - risks: `RISK-1`. Risk IDs are project-wide: `.qa/knowledge/risks.md` owns the first ones, and a test plan reuses those IDs and numbers new risks after the highest existing one.
   - tooling decisions: `D-1`; data sets: `DS-1`; assumptions: `A-1`; open questions: `Q-1`
   - test cases: `TC-API-001`, `TC-UI-001`, `TC-DB-001`
   - bugs: `BUG-001`

   Never renumber. Retire an item by striking it through with a reason. `qa.mjs trace` checks the links, so keep to these formats:
   - each test case starts with a heading `### TC-<AREA>-<NNN>: title` and has a `- **Covers:** AC-1.1, RISK-4` line before any sub-heading;
   - ACs excluded from testing are listed by ID under a `## Out of scope` heading in `test-plan.md`;
   - in a risk table, the words High/Critical appear only in the Level column.
6. **Secrets.** Refer to credentials by their env var name only (e.g. `DATABASE_URL`). Never copy values from `.env` files into QA files.
7. **Uncertainty.** If you can't tell something from the sources, list it under `## Open questions` instead of guessing.
