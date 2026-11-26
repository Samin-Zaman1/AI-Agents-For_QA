---
name: start
description: Start (or switch to) a QA feature and have the requirements analyst turn its Jira issue, spec document or description into testable requirements for gate G1. Use when the user wants to begin QA on a feature or Jira ticket, e.g. /qa:start BMH-42 or /qa:start wholesale-pricing docs/spec.md.
argument-hint: "<JIRA-KEY | feature-slug> [doc path or description]"
allowed-tools: Bash(node *), PowerShell(node *), Read, Glob, Grep
---

# /qa:start

`qa` means `node "${CLAUDE_PLUGIN_ROOT}/scripts/qa.mjs"`. Arguments: `$ARGUMENTS`. The first word is the feature; the rest (optional) is a doc path or a description.

## 1. Open the feature
1. If no feature was given, ask for one (a Jira key like `BMH-42`, or a short slug like `wholesale-pricing`), then continue.
2. Run `qa start <feature>`. This creates or switches to `.qa/workspace/<feature>/`.
3. Run `qa ready requirements <feature>`.
   - **NOT READY because G0 profile is not approved:** tell the user to review `.qa/profile.yaml` and `.qa/knowledge/` and type `/qa:approve profile` (or run `/qa:onboard` if there is no profile). Stop.
   - **NOT READY because requirements are locked (approved):** say that revising means typing `/qa:reject requirements <reason>` first. Stop.
   - **READY:** continue. If `qa status` shows `changes requested` for G1, this is a revision; keep the reason for step 3.

## 2. Gather the source
- **Jira key** (matches `^[A-Z][A-Z0-9]+-\d+$`) and `integrations.jira.enabled` in the profile: fetch the issue with the Atlassian MCP tools (server `atlassian`): summary, description, acceptance criteria fields, type, status, priority, labels, components, fix version, comments, linked issues and sub-tasks. If the tools are missing or need authorisation, tell the user to authorise the Atlassian connector (`/mcp`), and offer to continue with a pasted description or a doc path instead.
- **Doc path(s)** in the arguments: check they exist and pass the paths on.
- **Description** in the arguments: pass it on word for word.
- **Nothing given** for a slug: ask the user where the requirements come from (a doc and section, a pasted description, or the existing code behaviour), with suggestions from `.qa/knowledge/` and docs such as `PROJECT_SPEC.md` if they exist.

## 3. Run the requirements analyst
Hand off to the `requirements-analyst` agent (agent type `qa:requirements-analyst`) with: the plugin root `${CLAUDE_PLUGIN_ROOT}`, the project root, the feature name, the full source material from step 2 (Jira content verbatim, doc paths, or description), the "Read first" list from `qa ready`, and, for a revision, `Rejection reason (address every point):` followed by the reason.

Don't write `requirements.md` yourself; the agent owns it.

## 4. Hand over for review
Relay the agent's summary, counts and top open questions. List the files to review (`requirements.md` and anything in `sources/`). End with:
**Review these, then type `/qa:approve requirements` or `/qa:reject requirements <reason>`.**

Never approve on the user's behalf and never edit any `state.json`. If the QA gate blocks a write, show the message and stop.
