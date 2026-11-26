---
name: onboard
description: Onboard this project into QA Agents. Scans the repo, asks a few questions the code can't answer, then has the onboarding agent write .qa/profile.yaml and .qa/knowledge/ for human review (gate G0). Use when the user wants to set up QA Agents in a project, or to redo the profile after /qa:reject profile.
argument-hint: "[notes for the onboarding agent]"
allowed-tools: Bash(node *), PowerShell(node *), Read, Glob, Grep
---

# /qa:onboard

The CLI is at `${CLAUDE_PLUGIN_ROOT}/scripts/qa.mjs`, and the profile template is at `${CLAUDE_PLUGIN_ROOT}/templates/profile.yaml`. Below, `qa` stands for `node "${CLAUDE_PLUGIN_ROOT}/scripts/qa.mjs"`.

User notes: $ARGUMENTS

## 1. Check where G0 stands

If `.qa/` exists, run `qa status` and look at the `G0 profile` line.
- **approved:** the profile is locked. Tell the user that re-onboarding means typing `/qa:reject profile <what should change>` first, then stop.
- **changes requested:** this is a revision. Keep the rejection reason from the status line; you'll pass it to the agent in step 4.
- **draft:** a profile exists but isn't approved. Ask whether to revise it or start over (starting over means the agent rewrites the files).
- **not started**, or there is no `.qa/` folder: continue.

## 2. Initialise and scan

Run `qa init`, then `qa scan`. Don't paste the JSON. Give the user a short summary instead:

```
Found: <framework(s)> · <language> · <package manager>
Tests: <tools> · <N> test files in <dirs> · Playwright config: <yes/no>
API: <N> routes (<style>) · source: <openapi | postman collection | route discovery>
DB: <engine> via <orm> · <N> models
Possibly unsafe endpoints: <list, or none>
Docs: <CLAUDE.md, README.md, ...>
```

## 3. Ask what the code can't tell

Ask in one go. Use the AskUserQuestion tool where it fits, and plain questions for free text. Pre-fill whatever the scan suggests. "Don't know" is always fine; it becomes an open question.

1. **Environments:** the base URLs for local, staging/preview and production. Production is always `protected: true`, and the agents will never run tests or send requests there.
2. **Unsafe endpoints:** confirm the candidates from the scan, and add any others that must never be called without the user's approval.
3. **Jira:** the site (e.g. `team.atlassian.net`), the project key, and the issue type used for bugs.
4. **Postman:** the workspace name, and whether to use the collection found in the repo (if there is one).
5. **Database:** the name of the env var that will hold a **read-only** connection string (suggest `QA_DATABASE_URL_READONLY`). Remind the user never to paste the value itself.
6. **.gitignore:** may the agent add `.qa/current-feature` to `.gitignore`? (yes/no)

## 4. Run the onboarding agent

Hand the work to the `onboarding` agent (agent type `qa:onboarding`) with a prompt that contains:
- the CLI path `${CLAUDE_PLUGIN_ROOT}/scripts/qa.mjs` and the template path `${CLAUDE_PLUGIN_ROOT}/templates/profile.yaml`,
- the project root,
- every answer from step 3, word for word, with unknowns marked as `unknown`,
- the user notes above, if any,
- for a revision, the rejection reason from step 1, labelled `Rejection reason (address every point):`.

Don't write the profile or knowledge files yourself. The agent owns them.

## 5. Hand over for review

When the agent finishes:
1. Run `qa check-profile` and show its output in a code block.
2. Relay the agent's findings, its assumptions and its open questions.
3. List the files to review: `.qa/profile.yaml` and each file in `.qa/knowledge/`.
4. End with: **Review these, then type `/qa:approve profile` or `/qa:reject profile <reason>`.**

Never approve on the user's behalf, and never edit any `state.json`. If a write is blocked by the QA gate, show the user the block message and stop.
