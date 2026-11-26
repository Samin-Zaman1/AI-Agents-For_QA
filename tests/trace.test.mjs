import { test } from 'node:test';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { traceFeature, traceMarkdown, parseCases } from '../lib/trace.mjs';
import { startFeature } from '../lib/state.mjs';
import { tempProject } from './helpers.mjs';

const REQS = `---
title: Requirements
stage: requirements
sources: [AC-9.9 in a source file name]
---
## REQ-1: Wholesale price
- **AC-1.1** Given staff, when they send a unitPrice, then it is ignored.
- **AC-1.2** Negative prices are rejected with 400.
## REQ-2: Reports
- **AC-2.1** Reports are listed.
`;

const PLAN = `## Risks
| ID | Risk | Level |
|---|---|---|
| RISK-22 | Price override by staff | High |
| RISK-23 | Rounding | Low |
## Out of scope
- AC-2.1: reports return 501 today.
## Schedule
- RISK-24 is not out of scope.
`;

const CASES = `---
stage: design
---
### TC-API-001: Staff price is ignored
- **Priority:** P1
- **Covers:** AC-1.1, RISK-22, RISK-4
### TC-API-002 - Negative price rejected
**Covers:** AC-1.2
`;

function feature(t, files) {
  const p = tempProject();
  t.after(p.cleanup);
  startFeature(p.ctx, 'F-1');
  p.write('.qa/knowledge/risks.md', '- RISK-4: staff wholesale pricing\n');
  for (const [rel, text] of Object.entries(files)) p.write(`.qa/workspace/F-1/${rel}`, text);
  return traceFeature(p.ctx, 'F-1');
}

test('full coverage passes and the matrix is complete', (t) => {
  const r = feature(t, { 'requirements.md': REQS, 'test-plan.md': PLAN, 'cases/api.md': CASES, 'traceability.md': '#' });
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.warnings, []);
  assert.deepEqual(r.acs.map((a) => a.id), ['AC-1.1', 'AC-1.2', 'AC-2.1'], 'front matter is ignored');
  assert.deepEqual(r.acs.find((a) => a.id === 'AC-2.1'), { id: 'AC-2.1', cases: [], outOfScope: true });
  assert.deepEqual(r.highRisks.map((x) => x.id), ['RISK-22']);
  const md = traceMarkdown(r);
  assert.match(md, /\| AC-1\.1 \| TC-API-001 \|/);
  assert.match(md, /\| AC-2\.1 \| _out of scope_ \|/);
  assert.match(md, /\| TC-API-001 \| Staff price is ignored \| P1 \| AC-1\.1, RISK-22, RISK-4 \| cases\/api\.md \|/);
});

test('uncovered criteria, unknown IDs, duplicates and missing Covers are errors', (t) => {
  const cases = `### TC-API-001: a\nCovers: AC-1.1, AC-7.1, RISK-99\n### TC-API-001: dup\nCovers: AC-1.1\n### TC-UI-001: no covers\nSteps\n`;
  const r = feature(t, { 'requirements.md': REQS, 'test-plan.md': PLAN, 'cases/a.md': cases });
  const all = r.errors.join('\n');
  assert.match(all, /TC-API-001 covers AC-7\.1, which is not defined in requirements\.md/);
  assert.match(all, /covers RISK-99, which is not defined in test-plan\.md or knowledge\/risks\.md/);
  assert.match(all, /TC-API-001 is defined twice/);
  assert.match(all, /TC-UI-001 .* has no "Covers:" line/);
  assert.match(all, /AC-1\.2 has no test case/);
  assert.ok(!/AC-2\.1 has no test case/.test(all), 'out-of-scope criteria are exempt');
  assert.match(r.warnings.join('\n'), /High risk RISK-22 has no test case/);
  assert.match(r.warnings.join('\n'), /traceability\.md does not exist/);
});

test('missing requirements or cases are reported', (t) => {
  const r = feature(t, {});
  assert.match(r.errors.join('\n'), /requirements\.md does not exist/);
  assert.match(r.errors.join('\n'), /No test cases found/);
});

test('sub-headings stay inside a case; a same-level heading ends it', () => {
  const cs = parseCases('## Stock cases\n### TC-DB-001: stock\n#### Steps\n- Covers: AC-1.1\n### Notes\nCovers: AC-1.2\n', 'x.md');
  assert.deepEqual(cs, [{ id: 'TC-DB-001', title: 'stock', file: 'x.md', covers: ['AC-1.1'], priority: null }]);
});

test('the shipped templates follow the format the trace checker reads', (t) => {
  const tpl = (f) => fs.readFileSync(fileURLToPath(new URL(`../templates/${f}`, import.meta.url)), 'utf8');
  const r = feature(t, {
    'requirements.md': tpl('requirements.md'),
    'test-plan.md': tpl('test-plan.md'),
    'cases/api.md': tpl('test-cases.md'),
    'traceability.md': tpl('traceability.md'),
  });
  assert.deepEqual(r.cases.map((c) => [c.id, c.covers, c.priority]), [['TC-API-001', ['AC-1.1', 'RISK-4'], 'P1']]);
  assert.ok(r.acs.some((a) => a.id === 'AC-1.1'));
  assert.deepEqual(r.highRisks.map((x) => x.id), ['RISK-4'], 'only rows whose Level is High count');
});
