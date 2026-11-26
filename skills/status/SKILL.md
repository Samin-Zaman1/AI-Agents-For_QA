---
name: status
description: Show QA gate status for this project and the active feature (which stages are approved, waiting for review, or not started) and what to do next. Use when the user asks where the QA work stands.
argument-hint: "[feature]"
allowed-tools: Bash(node *), PowerShell(node *)
---

Run this and show the user its output exactly as printed, in a code block:

```
node "${CLAUDE_PLUGIN_ROOT}/scripts/qa.mjs" status $ARGUMENTS
```

After the output, add one line restating the "Next:" step in plain words.

- If it says there is no `.qa/` folder, tell the user to run `/qa:onboard` first.
- Never edit any `state.json` file. Never suggest that you can approve or reject a stage. Only the user records decisions, by typing `/qa:approve` or `/qa:reject`.
