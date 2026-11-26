#!/usr/bin/env node
// PreToolUse hook: blocks file writes and shell commands that would skip a QA gate
// or tamper with the human approval records. It does nothing in projects without a .qa/ folder.

import path from 'node:path';
import { makeContext, evaluateWrite, evaluateCommand } from '../lib/state.mjs';

function deny(reason) {
  process.stdout.write(JSON.stringify({
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision: 'deny',
      permissionDecisionReason: reason,
    },
  }));
  process.exit(0);
}

async function readStdin() {
  let data = '';
  for await (const chunk of process.stdin) data += chunk;
  return data;
}

let input;
try {
  input = JSON.parse(await readStdin());
} catch {
  process.exit(0); // not a hook payload; nothing to check
}

const projectDir = process.env.CLAUDE_PROJECT_DIR || input.cwd;
const ctx = makeContext(projectDir);
if (!ctx) process.exit(0);

const tool = input.tool_name ?? '';
const args = input.tool_input ?? {};
let target = null;

try {
  if (tool === 'Write' || tool === 'Edit' || tool === 'MultiEdit') target = args.file_path;
  else if (tool === 'NotebookEdit') target = args.notebook_path;

  if (target) {
    const reason = evaluateWrite(ctx, path.resolve(input.cwd || projectDir, target));
    if (reason) deny(reason);
  } else if (tool === 'Bash' || tool === 'PowerShell') {
    const reason = evaluateCommand(args.command);
    if (reason) deny(reason);
  }
} catch (err) {
  // Fail closed for anything touching .qa/, fail open for everything else.
  const touchesQa = target
    ? path.resolve(input.cwd || projectDir, target).startsWith(ctx.qaRoot)
    : /\.qa/.test(String(args.command ?? ''));
  if (touchesQa) deny(`QA gate check failed (${err.message}). Blocking to be safe.`);
}
process.exit(0);
