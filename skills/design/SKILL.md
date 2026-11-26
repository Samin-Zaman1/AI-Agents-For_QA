---
name: design
description: Design test cases, test data and the traceability matrix for the active QA feature (gate G3), once its test plan is approved. Runs the test designer, then the test-data agent, then checks AC coverage. Use when the user wants test cases written, e.g. /qa:design or /qa:design BMH-42.
argument-hint: "[feature] [notes]"
allowed-tools: Bash(node *), PowerShell(node *), Read, Glob, Grep
---

# /qa:design

`qa` means `node "${CLAUDE_PLUGIN_ROOT}/scripts/qa.mjs"`. Arguments: `$ARGUMENTS`. If the first word names an existing feature in `.qa/workspace/`, it is the feature; otherwise use the active feature, and treat the arguments as notes for the agents.

## 1. Check the gate
Run `qa ready design [feature]`.
- **NOT READY:** show the reason in plain words (usually: review `test-plan.md` and `decisions.md` and type `/qa:approve plan`; or the design is approved and locked, so `/qa:reject design <reason>` comes first). Stop.
- **READY:** keep the "Read first" list. If `qa status` shows `changes requested` for G3, this is a revision; keep the reason.

## 2. Test designer
Hand off to the `test-designer` agent (agent type `qa:test-designer`) with: the plugin root `${CLAUDE_PLUGIN_ROOT}`, the project root, the feature, the "Read first" list, the user's notes, and for a revision the rejection reason labelled `Rejection reason (address every point):`.

## 3. Test-data agent
When the designer is done, hand off to the `test-data` agent (agent type `qa:test-data`) with the same inputs plus the list of `DS-n` references the designer reported.

Don't write cases, data or traceability files yourself.

## 4. Check coverage
Run `qa trace [feature]` and show its output in a code block. If it reports ERRORs, send them back to the test designer once, then run `qa trace` again. If errors remain, show them to the user rather than hiding them.

## 5. Hand over for review
Relay: case counts by level and priority, AC coverage, High risks and their cases, data sets and any new setup helpers needed at G4, and the open questions. List the files: `cases/*.md`, `data/*`, `traceability.md`. End with:
**Review these, then type `/qa:approve design` or `/qa:reject design <reason>`.**

Approving G3 opens the test-code paths (`automation.test_paths`) for the automation agents in Phase 3. Never approve on the user's behalf and never edit any `state.json`. If the QA gate blocks a write, show the message and stop.
