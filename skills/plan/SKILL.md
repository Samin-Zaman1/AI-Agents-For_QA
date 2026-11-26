---
name: plan
description: Write the risk-based test plan and tooling decisions for the active QA feature (gate G2), once its requirements are approved. Runs the test strategist, then the tooling advisor. Use when the user wants to plan testing for a feature, e.g. /qa:plan or /qa:plan BMH-42.
argument-hint: "[feature] [notes]"
allowed-tools: Bash(node *), PowerShell(node *), Read, Glob, Grep
---

# /qa:plan

`qa` means `node "${CLAUDE_PLUGIN_ROOT}/scripts/qa.mjs"`. Arguments: `$ARGUMENTS`. If the first word names an existing feature in `.qa/workspace/`, it is the feature; otherwise use the active feature, and treat the arguments as notes for the agents.

## 1. Check the gate
Run `qa ready plan [feature]`.
- **NOT READY:** show the reason in plain words (usually: review `requirements.md` and type `/qa:approve requirements`; or the plan is approved and locked, so `/qa:reject plan <reason>` comes first). Stop.
- **READY:** keep the "Read first" list. If `qa status` shows `changes requested` for G2, this is a revision; keep the reason.

## 2. Test strategist
Hand off to the `test-strategist` agent (agent type `qa:test-strategist`) with: the plugin root `${CLAUDE_PLUGIN_ROOT}`, the project root, the feature, the "Read first" list, the user's notes, and for a revision the rejection reason labelled `Rejection reason (address every point):`.

## 3. Tooling advisor
When the strategist is done, hand off to the `tooling-advisor` agent (agent type `qa:tooling-advisor`) with the same inputs plus a note that `test-plan.md` is now drafted. For a revision, include the reason only if it concerns tooling.

Don't write `test-plan.md` or `decisions.md` yourself.

## 4. Hand over for review
Relay: the High/Critical risks, the levels chosen, the out-of-scope ACs, the setup to-do list from the tooling advisor, any new dependency it proposes, and the open questions. List the files: `test-plan.md`, `decisions.md`. End with:
**Review these, then type `/qa:approve plan` or `/qa:reject plan <reason>`.**

Never approve on the user's behalf and never edit any `state.json`. If the QA gate blocks a write, show the message and stop.
