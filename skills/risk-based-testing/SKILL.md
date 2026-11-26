---
name: risk-based-testing
description: Reference for the test strategist. How to identify, score and prioritise product risks, and turn them into test focus, levels and exit criteria. Load it before writing a test plan.
user-invocable: false
---

# Risk-based testing

## 1. Find the risks
Go through each source and ask "what could go wrong, and who would be hurt?":

| Source | Look for |
|---|---|
| Requirements (ACs, open questions) | ambiguous rules, missing negative cases, unstated limits |
| `.qa/knowledge/risks.md` | project risks that touch this feature: **reuse their RISK-n IDs** |
| `.qa/knowledge/api-map.md`, `api-auth.md` | who can call what; data-changing and unsafe endpoints |
| `.qa/knowledge/db-schema.md` | invariants (stock, totals, status transitions) the feature could break |
| The code that implements the feature | input that the client controls, missing validation, edge branches |
| Existing tests | areas with no coverage today |

Risk categories to check every time: **money and quantities**, **permissions and roles**, **data integrity**, **state transitions**, **input validation**, **concurrency / double submit**, **external or paid services**, **localisation** (language, currency, dates, time zones), **accessibility**, **performance** when the sources mention volume.

## 2. Score them
- **Likelihood** (Low / Medium / High): how complex is the code, how often is it changed, is there evidence (a code path that clearly allows it)?
- **Impact** (Low / Medium / High): money lost, wrong stock, data leak, legal, user blocked.
- **Level:** High if either is High and the other is at least Medium; Low if both are Low; otherwise Medium. Use **Critical** only for security breaches, data loss or money loss that is already possible in the code.

New risks continue the numbering after the highest `RISK-n` in `.qa/knowledge/risks.md`. Put the level word in the **Level** column only, so tools can read it.

## 3. Turn risks into test focus
| Level | Test depth | Priority of its cases |
|---|---|---|
| Critical / High | positive + negative + boundary cases at the lowest level that can catch it (usually API), plus one end-to-end path; DB check of the invariant | P1 |
| Medium | positive + main negative cases | P2 |
| Low | covered by happy-path or exploratory testing | P3 |

Push tests **down** the pyramid: business rules at API/unit level, UI tests only for what the user sees and does. A risk in permissions needs a test per role that should be refused, not just one that is allowed.

## 4. Exit criteria come from risks
Typical: all P1 cases pass; every High/Critical risk has at least one passing case or an accepted, documented exception; no open Critical or High bugs; known Medium bugs listed in the report.

## 5. Write it down
Every risk row: ID, risk in one sentence, likelihood, impact, level, related REQ/AC IDs, mitigation (what testing will do about it). Risks you consider but reject go under "Open questions" or a short "Not risks" note, so the reviewer sees they were considered.
