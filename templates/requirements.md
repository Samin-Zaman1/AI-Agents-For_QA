---
title: "Requirements: <feature>"
stage: requirements
feature: <feature>
author: requirements-analyst
version: 1
sources: [sources/<jira-key-or-doc>.md, .qa/knowledge/glossary.md]
---

# Requirements: <feature>

## Summary
Two or three sentences: what the feature does, for whom, and why it matters.

## Actors and permissions
| Actor / role | Can | Cannot |
|---|---|---|
| owner | ... | ... |

## Requirements

### REQ-1: <short name>
<One-paragraph statement of the behaviour, in the product's terms.>
Source: <Jira field / doc section / code file:line>

Acceptance criteria:
- **AC-1.1** Given <state>, when <action>, then <observable result>.
- **AC-1.2** Given ..., when ..., then ...

### REQ-2: <short name>
...

## Non-functional requirements
- **AC-N.1** <performance, security, accessibility, localisation: only what the sources state or clearly imply>

## Current behaviour vs. requirements
| Requirement | What the code does today (file) | Gap? |
|---|---|---|

## Assumptions
- A-1: <assumption> (why it is reasonable)

## Out of scope
- <items explicitly excluded, with source>

## Open questions
- Q-1: <question> (who can answer: product owner / dev / QA)
