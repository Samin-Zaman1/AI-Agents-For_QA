---
name: test-design-techniques
description: Reference for the test designer and test-data agents. Black-box techniques (equivalence partitioning, boundary values, decision tables, state transitions, pairwise, error guessing) and how to apply them to API, UI and DB cases. Load it before writing test cases.
user-invocable: false
---

# Test design techniques

Pick the technique from the shape of the rule, and name it in each case's **Technique:** field.

| Rule shape | Technique | Example |
|---|---|---|
| Input with ranges or classes | **Equivalence partitioning**: one case per valid class and per invalid class | quantity: valid (1..stock), zero, negative, more than stock, not a number |
| Numeric/date/length limits | **Boundary values**: min−1, min, min+1, max−1, max, max+1 | price 0, 0.01, max allowed, max+0.01 |
| Several conditions together decide the outcome | **Decision table**: one column per meaningful combination | role × order status × payment method |
| Something moves through statuses | **State transition**: every valid transition, plus the important invalid ones | DRAFT→CONFIRMED ok; DELIVERED→DRAFT refused |
| Many independent options | **Pairwise**: cover every pair of values, not every combination | browser × role × language |
| Known weak spots | **Error guessing**: double submit, empty body, extra fields, wrong types, very long strings, Unicode/Bangla text, leading zeros, time-zone midnight | |
| Who may do it | **Role matrix**: every role × every action; expected allow/deny | staff cannot set price |

## Rules for good cases
1. **One behaviour per case.** The title says what is verified ("Staff-supplied unitPrice is ignored"), not what is done ("Create order").
2. **Expected results are observable and exact**: status code, response field and value, UI text, DB row and value. Never "works correctly".
3. **Negative cases say how it must fail**: status code, error message or code, and that nothing was changed (check the DB or a follow-up GET).
4. **Independent.** Each case creates or names its own data (a data set from `data/`) and doesn't rely on another case running first.
5. **Lowest level that can catch it.** Business rules at API level; UI cases for what the user sees; DB cases for invariants after an action. Don't repeat the same check at three levels without a reason.
6. **Covers line.** List every AC and RISK the case verifies. Every in-scope AC needs at least one case; every High risk should have one.
7. **Priority from risk.** P1 for High/Critical risks and core happy paths, P2 for Medium, P3 for Low.
8. **Reuse the project's vocabulary**: glossary terms, role names, page names, fixture names from `.qa/knowledge/`.

## Level-specific notes
- **API:** method + path + role + body. Check status, response shape, and side effects. Include auth missing / wrong role / foreign Origin (if the project has CSRF or origin checks).
- **UI:** user-visible steps using accessible names (button "Confirm sale"), not CSS selectors. Include keyboard use and an accessibility scan where the project already does that.
- **DB (read-only):** the query intent in words plus the expected values. Never a write; never production.

## Test data (for the test-data agent)
- One data set (`DS-n`) per group of cases that share setup; list which cases use it.
- Include boundary and invalid values explicitly, with the case they serve.
- Reuse existing seed data and fixtures before inventing new ones; say which file provides them.
- Synthetic values only: no real names, phone numbers or customer data. Credentials by env var name only.
