// Runs the hook scripts as real processes, the way Claude Code does: JSON in on stdin, JSON out on stdout.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { tempProject, PROFILE } from './helpers.mjs';

const hook = (name) => fileURLToPath(new URL(`../hooks/${name}`, import.meta.url));

function runHook(name, payload, projectDir) {
  const r = spawnSync(process.execPath, [hook(name)], {
    input: JSON.stringify(payload),
    env: { ...process.env, CLAUDE_PROJECT_DIR: projectDir },
    encoding: 'utf8',
  });
  assert.equal(r.status, 0, `hook exited ${r.status}: ${r.stderr}`);
  return r.stdout.trim() ? JSON.parse(r.stdout) : null;
}

const prompt = (p, text) => runHook('approval.mjs', { hook_event_name: 'UserPromptSubmit', cwd: p.dir, prompt: text }, p.dir);
const preTool = (p, tool_name, tool_input) =>
  runHook('gate-check.mjs', { hook_event_name: 'PreToolUse', cwd: p.dir, tool_name, tool_input }, p.dir);

test('approval hook ignores ordinary prompts', (t) => {
  const p = tempProject();
  t.after(p.cleanup);
  assert.equal(prompt(p, 'please write the test plan'), null);
  assert.equal(prompt(p, 'can you /qa:approve requirements for me?'), null, 'only a typed command at the start counts');
});

test('approval hook records /qa:approve and reports status', (t) => {
  const p = tempProject();
  t.after(p.cleanup);
  p.write('.qa/profile.yaml', PROFILE);
  const out = prompt(p, '/qa:approve profile looks right');
  const ctx = out.hookSpecificOutput.additionalContext;
  assert.match(ctx, /QA gate: APPROVED G0 profile/);
  assert.match(ctx, /Note: looks right/);
  const state = JSON.parse(fs.readFileSync(p.abs('.qa/state.json'), 'utf8'));
  assert.equal(state.decisions.profile.decision, 'approved');
  assert.equal(state.decisions.profile.note, 'looks right');
  assert.equal(state.history.length, 1);
});

test('approval hook blocks invalid commands with a reason', (t) => {
  const p = tempProject();
  t.after(p.cleanup);
  assert.match(prompt(p, '/qa:approve').reason, /say which stage/);
  assert.match(prompt(p, '/qa:approve profile').reason, /Nothing to approve/);
  assert.match(prompt(p, '/qa:reject profile').reason, /say which stage|reason is required|Nothing to reject/);
  assert.equal(prompt(p, '/qa:approve profile').decision, 'block');
});

test('approval hook handles /qa:reject with --feature', (t) => {
  const p = tempProject();
  t.after(p.cleanup);
  p.write('.qa/profile.yaml', PROFILE);
  prompt(p, '/qa:approve profile');
  fs.mkdirSync(p.abs('.qa/workspace/BMH-1'), { recursive: true });
  p.write('.qa/workspace/BMH-1/requirements.md', '# r\n');
  const out = prompt(p, '/qa:reject requirements --feature BMH-1 "AC-2 is missing the refund case"');
  assert.match(out.hookSpecificOutput.additionalContext, /CHANGES REQUESTED G1 requirements \(BMH-1\)/);
  const state = JSON.parse(fs.readFileSync(p.abs('.qa/workspace/BMH-1/state.json'), 'utf8'));
  assert.equal(state.decisions.requirements.note, 'AC-2 is missing the refund case');
});

test('approval hook tells un-onboarded projects to onboard', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qa-plugin-bare-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const out = runHook('approval.mjs', { cwd: dir, prompt: '/qa:approve profile' }, dir);
  assert.match(out.reason, /\/qa:onboard/);
});

test('gate-check denies writes to state.json and to gated stages', (t) => {
  const p = tempProject();
  t.after(p.cleanup);
  const deny = preTool(p, 'Write', { file_path: p.abs('.qa/state.json'), content: '{}' });
  assert.equal(deny.hookSpecificOutput.permissionDecision, 'deny');
  assert.match(deny.hookSpecificOutput.permissionDecisionReason, /approval hook/);

  fs.mkdirSync(p.abs('.qa/workspace/F-1'), { recursive: true });
  const gated = preTool(p, 'Edit', { file_path: p.abs('.qa/workspace/F-1/requirements.md'), old_string: 'a', new_string: 'b' });
  assert.equal(gated.hookSpecificOutput.permissionDecision, 'deny');

  // Relative paths resolve against cwd.
  const rel = preTool(p, 'Write', { file_path: '.qa/workspace/F-1/state.json', content: '{}' });
  assert.equal(rel.hookSpecificOutput.permissionDecision, 'deny');

  assert.equal(preTool(p, 'Write', { file_path: p.abs('.qa/profile.yaml'), content: PROFILE }), null);
  assert.equal(preTool(p, 'Write', { file_path: p.abs('src/index.ts'), content: '' }), null);
  assert.equal(preTool(p, 'Read', { file_path: p.abs('.qa/state.json') }), null);
});

test('gate-check denies shell writes to .qa/', (t) => {
  const p = tempProject();
  t.after(p.cleanup);
  assert.equal(preTool(p, 'Bash', { command: 'echo {} > .qa/state.json' }).hookSpecificOutput.permissionDecision, 'deny');
  assert.equal(preTool(p, 'PowerShell', { command: 'Remove-Item .qa -Recurse' }).hookSpecificOutput.permissionDecision, 'deny');
  assert.equal(preTool(p, 'Bash', { command: 'npx playwright test' }), null);
});

test('gate-check does nothing in projects without .qa/', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qa-plugin-bare-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const out = runHook('gate-check.mjs', { cwd: dir, tool_name: 'Write', tool_input: { file_path: path.join(dir, '.qa', 'state.json') } }, dir);
  assert.equal(out, null);
});
