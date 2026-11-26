#!/usr/bin/env node
// UserPromptSubmit hook: records human gate decisions.
// It acts only on a prompt the user typed themselves:
//   /qa:approve <stage> [--feature <name>] [note...]
//   /qa:reject  <stage> [--feature <name>] <reason...>
// The model cannot trigger this hook, so it cannot approve its own work.

import { makeContext, recordDecision, whoAmI, formatStatus } from '../lib/state.mjs';
import { parseApprovalPrompt } from '../lib/approval-args.mjs';

function block(reason) {
  process.stdout.write(JSON.stringify({ decision: 'block', reason }));
  process.exit(0);
}

function addContext(text) {
  process.stdout.write(JSON.stringify({
    hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext: text },
  }));
  process.exit(0);
}

let data = '';
for await (const chunk of process.stdin) data += chunk;

let input;
try {
  input = JSON.parse(data);
} catch {
  process.exit(0);
}

const parsed = parseApprovalPrompt(input.prompt);
if (!parsed) process.exit(0);

const ctx = makeContext(process.env.CLAUDE_PROJECT_DIR || input.cwd);
if (!ctx) block('QA gate: this project is not onboarded yet (no .qa/ folder). Run /qa:onboard first.');

const { action, stageId, feature, note } = parsed;
if (!stageId) {
  block(`QA gate: say which stage. Usage: /qa:${action} <stage> [--feature <name>] ${action === 'reject' ? '<reason>' : '[note]'}`);
}

try {
  const decision = action === 'approve' ? 'approved' : 'changes_requested';
  const { label, entry, feature: f } = recordDecision(ctx, {
    decision, stageId, feature, by: whoAmI(ctx.projectDir), note,
  });
  const verb = decision === 'approved' ? 'APPROVED' : 'CHANGES REQUESTED';
  addContext([
    `QA gate: ${verb} ${label}. The approval hook recorded this human decision.`,
    `Decided by: ${entry.by} at ${entry.at}`,
    note ? `Note: ${note}` : null,
    `Files covered: ${entry.files.join(', ')}`,
    '',
    formatStatus(ctx, f),
  ].filter((l) => l !== null).join('\n'));
} catch (err) {
  block(`QA gate: ${err.message}`);
}
