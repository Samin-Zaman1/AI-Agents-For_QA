---
title: "Test data: <feature>"
stage: design
feature: <feature>
author: test-data
version: 1
sources: [cases/*.md, .qa/knowledge/db-schema.md, .qa/knowledge/conventions.md]
---

# Test data: <feature>

## Strategy
How data is created (existing seed / fixtures / API calls in setup), isolated between tests, and cleaned up. Never production data; never real personal data.

## Data sets
### DS-1: <name>
- **Used by:** TC-API-001, TC-UI-002
- **Created by:** <existing helper/fixture path, or the setup step to add>
- **Records:**
  | Entity | Field values | Notes |
  |---|---|---|
- **Boundary / invalid values:** ...
- **Cleanup:** ...

## Credentials
Env var names only (e.g. `E2E_OWNER_PIN`). Never values.
