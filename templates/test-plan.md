---
title: "Test plan: <feature>"
stage: plan
feature: <feature>
author: test-strategist
version: 1
sources: [requirements.md, .qa/knowledge/risks.md, .qa/knowledge/conventions.md]
---

# Test plan: <feature>

## Objective
What this round of testing must show before release.

## Scope
In scope: REQ-1, REQ-2 (all their ACs unless listed below).

## Out of scope
- AC-x.y: <reason>   <!-- every AC listed here is exempt from test-case coverage -->

## Risks
| ID | Risk | Likelihood | Impact | Level | Related | Mitigation (test focus) |
|---|---|---|---|---|---|---|
| RISK-4 | <existing project risk reused by its ID> | Medium | High | High | AC-1.1 | API negative tests |
| RISK-22 | <new feature risk; numbering continues after knowledge/risks.md> | ... | ... | Medium | AC-1.2 | ... |

## Test levels and approach
| Level | Tool (from profile) | What it covers | Why this level |
|---|---|---|---|
| API | playwright-ts (request fixture) | ... | ... |
| UI / E2E | playwright-ts | ... | ... |
| DB (read-only) | SQL via readonly_url_env | ... | ... |
| Unit / component | existing runner | ... | ... |

## Test data
What data is needed, where it comes from (existing seed / fixtures / created per test), and how it is cleaned up.

## Environments
| Environment | Used for | Notes |
|---|---|---|
| local | all automated runs | never `protected: true` environments |

## Entry criteria
- G1 requirements approved; ...

## Exit criteria
- All P1 cases pass; no open Critical/High bugs; ...

## Unsafe operations
Endpoints or actions from `api.unsafe_endpoints` that this feature touches, and how tests avoid them or why approval is needed.

## Open questions
- Q-1: ...
