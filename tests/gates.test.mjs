import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  evaluateWrite, evaluateCommand, recordDecision, stageStatus, startFeature, formatStatus, makeContext, stageReadiness,
} from '../lib/state.mjs';
import { tempProject, PROFILE } from './helpers.mjs';

const approve = (ctx, stageId, feature) =>
  recordDecision(ctx, { decision: 'approved', stageId, feature, by: 'tester' });
const reject = (ctx, stageId, note, feature) =>
  recordDecision(ctx, { decision: 'changes_requested', stageId, feature, by: 'tester', note });

test('projects without .qa/ are ignored', () => {
  assert.equal(makeContext(process.cwd() + '/does-not-exist'), null);
});

test('state.json can never be written by tools', (t) => {
  const p = tempProject();
  t.after(p.cleanup);
  assert.match(evaluateWrite(p.ctx, p.abs('.qa/state.json')), /approval hook/);
  assert.match(evaluateWrite(p.ctx, p.abs('.qa/workspace/F-1/state.json')), /approval hook/);
  assert.match(evaluateWrite(p.ctx, p.abs('.qa/workspace/F-1/STATE.JSON')), /approval hook/);
});

test('full gate flow: profile → requirements → plan', (t) => {
  const p = tempProject();
  t.after(p.cleanup);
  const { ctx } = p;

  // G0: profile is writable at the start; requirements is not.
  assert.equal(evaluateWrite(ctx, p.abs('.qa/profile.yaml')), null);
  assert.equal(evaluateWrite(ctx, p.abs('.qa/knowledge/glossary.md')), null);
  startFeature(ctx, 'F-1');
  assert.match(evaluateWrite(ctx, p.abs('.qa/workspace/F-1/requirements.md')), /G0 not passed.*profile.*pending/);

  // Nothing to approve yet.
  assert.throws(() => approve(ctx, 'profile'), /Nothing to approve/);

  p.write('.qa/profile.yaml', PROFILE);
  p.write('.qa/knowledge/glossary.md', '# Glossary\n');
  assert.equal(stageStatus(ctx, 'profile').status, 'draft');
  approve(ctx, 'profile');
  assert.equal(stageStatus(ctx, 'profile').status, 'approved');

  // Approved stages are locked; the next stage opens.
  assert.match(evaluateWrite(ctx, p.abs('.qa/profile.yaml')), /locked/);
  assert.equal(evaluateWrite(ctx, p.abs('.qa/workspace/F-1/requirements.md')), null);
  assert.match(evaluateWrite(ctx, p.abs('.qa/workspace/F-1/test-plan.md')), /G1 not passed/);
  // Scratch files in the workspace that belong to no stage are allowed.
  assert.equal(evaluateWrite(ctx, p.abs('.qa/workspace/F-1/notes.md')), null);

  // Can't approve downstream before upstream.
  p.write('.qa/workspace/F-1/test-plan.md', '# plan\n');
  assert.throws(() => approve(ctx, 'plan'), /G1 requirements must be approved first/);

  p.write('.qa/workspace/F-1/requirements.md', '# reqs v1\n');
  approve(ctx, 'requirements');
  assert.equal(evaluateWrite(ctx, p.abs('.qa/workspace/F-1/test-plan.md')), null);

  // Editing an approved file outside the tools makes it stale and closes the next gate again.
  p.write('.qa/workspace/F-1/requirements.md', '# reqs v1 sneaky edit\n');
  assert.equal(stageStatus(ctx, 'requirements', 'F-1').status, 'stale');
  assert.match(evaluateWrite(ctx, p.abs('.qa/workspace/F-1/test-plan.md')), /requirements" is stale/);
  assert.match(formatStatus(ctx), /EDITED AFTER APPROVAL/);

  // Re-approval after review.
  approve(ctx, 'requirements');
  assert.equal(stageStatus(ctx, 'requirements', 'F-1').status, 'approved');
});

test('reject needs a reason and reopens an approved stage', (t) => {
  const p = tempProject();
  t.after(p.cleanup);
  const { ctx } = p;
  p.write('.qa/profile.yaml', PROFILE);
  assert.throws(() => reject(ctx, 'profile', ''), /reason is required/);
  approve(ctx, 'profile');
  assert.match(evaluateWrite(ctx, p.abs('.qa/profile.yaml')), /locked/);
  reject(ctx, 'profile', 'wrong staging URL');
  assert.equal(stageStatus(ctx, 'profile').status, 'changes_requested');
  assert.equal(evaluateWrite(ctx, p.abs('.qa/profile.yaml')), null);
  startFeature(ctx, 'F-1');
  assert.match(evaluateWrite(ctx, p.abs('.qa/workspace/F-1/requirements.md')), /changes_requested/);
});

test('decision errors', (t) => {
  const p = tempProject();
  t.after(p.cleanup);
  assert.throws(() => approve(p.ctx, 'nope'), /Unknown stage/);
  assert.throws(() => approve(p.ctx, 'requirements'), /No active feature/);
  assert.throws(() => approve(p.ctx, 'requirements', 'GHOST-1'), /does not exist/);
  assert.throws(() => startFeature(p.ctx, '../escape'), /Invalid feature name/);
});

test('test code is gated by design approval while a feature is active', (t) => {
  const p = tempProject();
  t.after(p.cleanup);
  const { ctx } = p;
  p.write('.qa/profile.yaml', PROFILE);
  approve(ctx, 'profile');

  // No active feature: normal development is never blocked.
  assert.equal(evaluateWrite(ctx, p.abs('tests/e2e/login.spec.ts')), null);

  startFeature(ctx, 'F-2');
  assert.match(evaluateWrite(ctx, p.abs('tests/e2e/login.spec.ts')), /G3 not passed.*design/);
  assert.equal(evaluateWrite(ctx, p.abs('src/app/page.tsx')), null, 'non-test code is not gated');

  for (const [stage, file] of [['requirements', 'requirements.md'], ['plan', 'test-plan.md'], ['design', 'cases/TC-UI-001.md']]) {
    p.write(`.qa/workspace/F-2/${file}`, `# ${stage}\n`);
    approve(ctx, stage);
  }
  assert.equal(evaluateWrite(ctx, p.abs('tests/e2e/login.spec.ts')), null);

  // automation.md links test files, so they are hashed into the approval.
  p.write('tests/e2e/login.spec.ts', 'test("login", () => {});\n');
  p.write('.qa/workspace/F-2/automation.md', '---\nstage: automation\nfiles:\n  - tests/e2e/login.spec.ts\n---\n# Automation\n');
  const st = stageStatus(ctx, 'automation', 'F-2');
  assert.deepEqual(st.files.map((f) => f.key), ['.qa/workspace/F-2/automation.md', 'tests/e2e/login.spec.ts']);
  approve(ctx, 'automation');

  // After G4, test files are locked; editing them out of band makes the stage stale.
  assert.match(evaluateWrite(ctx, p.abs('tests/e2e/login.spec.ts')), /G4 automation is approved/);
  p.write('tests/e2e/login.spec.ts', 'test.skip("login", () => {});\n');
  assert.equal(stageStatus(ctx, 'automation', 'F-2').status, 'stale');
});

test('automation cannot be approved if a linked file is missing', (t) => {
  const p = tempProject();
  t.after(p.cleanup);
  const { ctx } = p;
  p.write('.qa/profile.yaml', PROFILE);
  approve(ctx, 'profile');
  startFeature(ctx, 'F-3');
  for (const [stage, file] of [['requirements', 'requirements.md'], ['plan', 'test-plan.md'], ['design', 'traceability.md']]) {
    p.write(`.qa/workspace/F-3/${file}`, '# x\n');
    approve(ctx, stage);
  }
  p.write('.qa/workspace/F-3/automation.md', '---\nfiles: [tests/e2e/ghost.spec.ts, ../outside.ts]\n---\n');
  assert.throws(() => approve(ctx, 'automation'), /missing: tests\/e2e\/ghost\.spec\.ts/);
  // Paths outside the project are ignored rather than hashed.
  assert.ok(!stageStatus(ctx, 'automation', 'F-3').files.some((f) => f.key.includes('outside')));
});

test('shell commands that modify .qa/ are blocked', () => {
  const blocked = [
    'echo hi > .qa/state.json',
    'cat x | tee .qa/workspace/F-1/requirements.md',
    "sed -i 's/a/b/' .qa/profile.yaml",
    'rm -rf .qa',
    'cp /tmp/x .qa/workspace/F-1/state.json',
    'Set-Content -Path .qa\\state.json -Value "{}"',
    'node -e "require(\'fs\').writeFileSync(\'.qa/state.json\',\'{}\')"',
    'git checkout -- .qa/',
    'python -c "open(\'.qa/state.json\',\'w\')"',
  ];
  for (const cmd of blocked) assert.ok(evaluateCommand(cmd), `should block: ${cmd}`);

  const allowed = [
    'npm test',
    'cat .qa/profile.yaml',
    'ls .qa 2>/dev/null',
    'ls .qa 2>&1',
    'Get-Content .qa\\profile.yaml',
    'grep -r "REQ-1" .qa/workspace',
    'node "/home/u/.claude/plugins/qa/scripts/qa.mjs" status',
    'echo hello > notes.txt',
    'cat README.qa.md',
  ];
  for (const cmd of allowed) assert.equal(evaluateCommand(cmd), null, `should allow: ${cmd}`);
});

test('status output guides the next step', (t) => {
  const p = tempProject();
  t.after(p.cleanup);
  assert.match(formatStatus(p.ctx), /No active feature/);
  startFeature(p.ctx, 'F-0');
  assert.match(formatStatus(p.ctx), /Next: G0 profile: run \/qa:onboard/);
  p.write('.qa/profile.yaml', PROFILE);
  assert.match(formatStatus(p.ctx), /Next: G0 profile: review/);
  approve(p.ctx, 'profile');
  startFeature(p.ctx, 'F-9');
  const out = formatStatus(p.ctx);
  assert.match(out, /\[x\] G0 profile\s+approved by tester/);
  assert.match(out, /Feature: F-9 \(active\)/);
  assert.match(out, /Next: G1 requirements: run \/qa:start/);
  assert.ok(fs.existsSync(p.abs('.qa/workspace/F-9/state.json')));
});

test('stageReadiness explains closed gates and lists upstream files to read', (t) => {
  const p = tempProject();
  t.after(p.cleanup);
  const { ctx } = p;
  assert.match(stageReadiness(ctx, 'requirements').reason, /No active feature/);
  startFeature(ctx, 'F-4');
  let r = stageReadiness(ctx, 'requirements');
  assert.equal(r.ready, false);
  assert.match(r.reason, /G0 not passed/);

  p.write('.qa/profile.yaml', PROFILE);
  p.write('.qa/knowledge/risks.md', '# Risks\n');
  approve(ctx, 'profile');
  r = stageReadiness(ctx, 'requirements');
  assert.equal(r.ready, true);
  assert.equal(r.feature, 'F-4');
  assert.deepEqual(r.read, ['.qa/knowledge/risks.md', '.qa/profile.yaml']);

  // sources/ snapshots belong to the requirements stage: hashed into its approval.
  p.write('.qa/workspace/F-4/requirements.md', '# reqs\n');
  p.write('.qa/workspace/F-4/sources/jira-F-4.md', '# issue\n');
  approve(ctx, 'requirements');
  assert.match(evaluateWrite(ctx, p.abs('.qa/workspace/F-4/sources/jira-F-4.md')), /locked/);

  r = stageReadiness(ctx, 'design');
  assert.equal(r.ready, false);
  assert.match(r.reason, /G2 not passed/);
  r = stageReadiness(ctx, 'plan');
  assert.equal(r.ready, true);
  assert.deepEqual(r.read, [
    '.qa/knowledge/risks.md', '.qa/profile.yaml',
    '.qa/workspace/F-4/requirements.md', '.qa/workspace/F-4/sources/jira-F-4.md',
  ]);
  assert.match(stageReadiness(ctx, 'requirements').reason, /locked/);
  assert.throws(() => stageReadiness(ctx, 'nope'), /Unknown stage/);
});
