# QA Agents for Claude Code

QA Agents is a Claude Code plugin: a team of AI QA agents that **onboards your project** and then helps at every stage of testing. That covers requirements analysis, test strategy, test design, API, UI and database automation, execution and triage, bug reports and a release report.

**A human approves every stage.** The plugin's hooks enforce this. It is not just a polite instruction to the AI.

Playwright + TypeScript is the first automation stack. Jira and Postman are built in.

> **Status: v0.2 (Phase 2).** Onboarding and the planning stages (G0–G3: requirements, test plan, test design) are working. Automation, execution and reporting agents come next; see the [roadmap](#roadmap).

## Install

```text
/plugin marketplace add Samin-Zaman1/AI-Agents-For_QA
/plugin install qa@qa-agents
```

You need Claude Code and Node.js 20 or newer.

## How it works

```text
/qa:onboard  ──►  G0 profile       you review .qa/profile.yaml            → /qa:approve profile
/qa:start X  ──►  G1 requirements  acceptance criteria + open questions   → /qa:approve requirements
/qa:plan     ──►  G2 plan          risks, scope, levels, tooling          → /qa:approve plan
/qa:design   ──►  G3 design        test cases, data, traceability         → /qa:approve design
/qa:automate-* ► G4 automation    test code (Playwright/TS)              → /qa:approve automation
/qa:run      ──►  G5 execution     results triaged: bug/test/env/flaky    → /qa:approve execution
             ──►  G6 bugs          bug drafts, then filed in Jira         → /qa:approve bugs
/qa:report   ──►  G7 report        coverage, risks, go/no-go              → /qa:approve report
```

- **Personalized.** Onboarding reads your repo (stack, test setup, API routes, DB schema, conventions) and writes `.qa/profile.yaml` and `.qa/knowledge/`. Every agent reads those first, so its output fits your project.
- **Gated.** A stage can't start until the stage before it is approved. Approved files are locked.
- **Audited.** Every decision goes into `state.json`: who decided, when, a note, and a hash of exactly what was approved. If an approved file is edited later, its status shows `EDITED AFTER APPROVAL`, and the next gate closes until someone re-approves it.
- **Reopenable.** `/qa:reject <stage> <reason>` sends a stage back with your feedback, even if it was already approved.

### Commands available now

| Command | What it does |
|---|---|
| `/qa:onboard [notes]` | Scans your repo, asks a few questions, and drafts `.qa/profile.yaml` + `.qa/knowledge/` for your review (G0) |
| `/qa:start <JIRA-KEY or slug> [doc or description]` | Opens a feature and drafts testable requirements (REQ/AC) from Jira, a doc or a description (G1) |
| `/qa:plan [feature]` | Risk-based test plan + tooling decisions that reuse your existing setup (G2) |
| `/qa:design [feature]` | Test cases, test data and a checked traceability matrix (G3) |
| `/qa:status [feature]` | Shows where every gate stands and what to do next |
| `/qa:approve <stage> [--feature X] [note]` | Records your approval (human-only) |
| `/qa:reject <stage> [--feature X] <reason>` | Requests changes and reopens the stage (human-only) |

## How the gates are enforced

| Mechanism | What it guarantees |
|---|---|
| `UserPromptSubmit` hook | Approvals are recorded only when **you type** `/qa:approve` or `/qa:reject`. The model can't trigger this hook, and the approve and reject skills are set so the model can't invoke them. |
| `PreToolUse` hook | Blocks Write/Edit to `state.json`, to a stage's files before the stage before it is approved, and to approved (locked) files. Also blocks shell commands that change `.qa/`. |
| Content hashes | An approval covers exact file contents. Any later change shows up as stale. |
| Test-code gate | While a QA feature is active, writes to the profile's `automation.test_paths` need G3 (design) approved. |

What this protects against: an agent skipping a step, or getting ahead of your review. It is **not** a sandbox against a deliberately hostile process on your machine. Shell-command detection is pattern-based, so treat it as a strong guardrail, not a security boundary. Use read-only DB credentials and keep production URLs marked `protected: true` in the profile.

The plugin does nothing in projects without a `.qa/` folder.

## What it adds to your project

```text
.qa/
  profile.yaml  knowledge/  state.json  current-feature
  workspace/<feature>/  requirements.md  sources/  test-plan.md  decisions.md  cases/  data/  traceability.md
                        automation.md  results/  bugs/  report.md  state.json
```

Commit `.qa/` so the approval history is reviewed along with your code. Add `.qa/current-feature` to `.gitignore`, since each person has their own active feature.

## Roadmap

- [x] **Phase 0:** plugin skeleton, gate engine, approval hooks, `/qa:status`, `/qa:approve`, `/qa:reject`
- [x] **Phase 1:** onboarding agent (`/qa:onboard`): repo scan, profile check, knowledge files
- [ ] **Phase 2:** requirements analyst (Jira), test strategist, tooling advisor, test designer, test data, traceability check. *Built; first feature run on bangla-medical-hall is next.*
- [ ] **Phase 3:** Playwright-TS adapter, API tester (route discovery + Postman), DB validator (read-only)
- [ ] **Phase 4:** UI tester (Playwright MCP exploration, page objects, axe)
- [ ] **Phase 5:** executor/triage, bug reporter (Jira), QA reporter, QA lead orchestrator, environment guards
- [ ] **Phase 6:** docs, adapter-authoring guide, examples, testing on a second project

## Integrations and privacy

The plugin connects to two remote MCP servers, declared in `.mcp.json`. Both sign in with OAuth the first time you use them (run `/mcp` in Claude Code). No API keys are stored by the plugin.

| Server | Used for | Privacy policy |
|---|---|---|
| Atlassian (`https://mcp.atlassian.com/v2/mcp`) | reading Jira issues for requirements; filing approved bugs (Phase 5) | [Atlassian privacy policy](https://www.atlassian.com/legal/privacy-policy) |
| Postman (`https://mcp.postman.com/minimal`) | syncing API collections (Phase 3) | [Postman privacy policy](https://www.postman.com/legal/privacy-policy/) |

The plugin itself sends nothing anywhere: its scripts and hooks run locally, read only your repo, and write only to `.qa/`. The onboarding scan reads env var *names* from example files and never opens real `.env` files. What the agents send to Jira or Postman is what you approve at each gate.

## Developing

```bash
npm test                 # gate engine + hook tests (node:test, no dependencies)
claude plugin validate .
```

To try your local copy in another project, run `/plugin marketplace add <path-to-this-repo>`, then `/plugin install qa@qa-agents`.

## License

MIT
