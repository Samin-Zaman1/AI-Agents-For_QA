# Developing the QA Agents plugin

This repo is the source of a Claude Code plugin named `qa`, published through the `qa-agents` marketplace (`.claude-plugin/`). The plan and phases are in README.md's roadmap.

## Layout
- `lib/`: the gate engine. Plain Node ESM with no dependencies and no build step.
  - `pipeline.mjs`: the stage table. It is the single source of truth for stages, outputs and order.
  - `state.mjs`: status, hashing, decisions, and the `evaluateWrite` / `evaluateCommand` checks.
  - `yaml-lite.mjs`: a YAML subset reader used for `profile.yaml` and front matter.
  - `scan.mjs`: read-only repo scan for onboarding. It reads env var names only, from example files, and never opens real `.env` files.
  - `trace.mjs`: AC/RISK → test-case traceability check and matrix (`qa.mjs trace`). The case and plan formats it reads are fixed in `skills/artifact-format` and `templates/`; change them together.
  - `profile-check.mjs`: validates `.qa/profile.yaml` and `.qa/knowledge/` (required keys, protected production, secret-looking values).
- `hooks/`: `approval.mjs` (UserPromptSubmit, records human decisions) and `gate-check.mjs` (PreToolUse).
- `scripts/qa.mjs`: CLI for skills and agents. It must **never** gain approve/reject commands.
- `skills/<name>/SKILL.md`: these become `/qa:<name>`. `agents/*.md`: the subagents. Skills start them as `qa:<agent>` and pass the expanded `${CLAUDE_PLUGIN_ROOT}` path in the prompt instead of relying on agents to expand it.
- `templates/`: the starting format of every QA file (profile, requirements, plan, decisions, cases, data, traceability).
- `.mcp.json`: Atlassian and Postman remote MCP servers (OAuth, no keys).

## Rules
- Keep the plugin dependency-free and runnable on Node 20+ on Windows, macOS and Linux. Use `path` APIs, never string concatenation with `/`.
- Any change to gate logic needs a test in `tests/`. Run `npm test` and `claude plugin validate .` before finishing.
- Agents and skills must stay stack-neutral, except adapter skills (`skills/adapter-*`). Anything project-specific comes from `.qa/profile.yaml`.
- Approval state lives only in `state.json`. Never add approval fields to front matter or to the CLI.
