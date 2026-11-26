---
title: "Test cases: <feature> / <area>"
stage: design
feature: <feature>
author: test-designer
version: 1
sources: [requirements.md, test-plan.md]
---

# Test cases: <area>

<!-- One file per area or level, e.g. cases/api.md, cases/ui.md, cases/db.md.
     Each case starts with a "### TC-<AREA>-<NNN>: title" heading. Its "Covers:" line is
     machine-checked by `qa.mjs trace`: list every AC / RISK the case verifies. -->

### TC-API-001: <behaviour being verified>
- **Covers:** AC-1.1, RISK-4
- **Level:** API
- **Priority:** P1            <!-- P1 must pass to release, P2 should, P3 nice to have -->
- **Technique:** equivalence partitioning / boundary values / decision table / state transition / error guessing
- **Preconditions:** <state, role, data id from data/>
- **Data:** data/<file>.md#<set>
- **Steps:**
  1. ...
- **Expected result:** <observable, specific: status code, body field, UI text, DB row>
- **Automation:** yes (playwright-ts) | manual (why)
