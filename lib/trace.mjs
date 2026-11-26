// Traceability across a feature's files: acceptance criteria (requirements.md), risks
// (test-plan.md + .qa/knowledge/risks.md) and test cases (cases/*.md).
//
// Formats it relies on (see templates/ and the artifact-format skill):
//   requirements.md   any "AC-<req>.<n>" defines an acceptance criterion; "REQ-<n>" a requirement
//   test-plan.md      any "RISK-<n>" defines a risk; a line with RISK-n and "High"/"Critical" marks it high;
//                     IDs under a "## Out of scope" heading need no test case
//   cases/*.md        "### TC-<AREA>-<NNN>: title" starts a case; its "Covers:" line lists AC/RISK/REQ IDs

import fs from 'node:fs';
import path from 'node:path';
import { featureDir } from './state.mjs';

const AC_RE = /\bAC-\d+\.\d+\b/g;
const REQ_RE = /\bREQ-\d+\b/g;
const RISK_RE = /\bRISK-\d+\b/g;
const TC_HEADING_RE = /^(#{2,4})\s+(TC-[A-Z]+-\d{3,})\b[\s:\-–—]*(.*)$/;
const COVERS_RE = /^\s*(?:[-*]\s*)?(?:\*\*|__)?covers(?:\*\*|__)?\s*:(?:\*\*|__)?\s*(.*)$/i;
const PRIORITY_RE = /^\s*(?:[-*]\s*)?(?:\*\*|__)?priority(?:\*\*|__)?\s*:(?:\*\*|__)?\s*(\S+)/i;

const read = (f) => { try { return fs.readFileSync(f, 'utf8'); } catch { return null; } };
const uniq = (a) => [...new Set(a)];
const byId = (a, b) => a.localeCompare(b, 'en', { numeric: true });

// Strip front matter so `sources:` lists don't count as definitions.
const body = (text) => String(text ?? '').replace(/^\uFEFF?---\r?\n[\s\S]*?\r?\n---\s*(?:\r?\n|$)/, '');

function outOfScopeIds(text) {
  const ids = new Set();
  let level = 0;
  for (const line of body(text).split(/\r?\n/)) {
    const h = line.match(/^(#+)\s+(.*)$/);
    if (h) {
      if (/out[\s-]of[\s-]scope/i.test(h[2])) { level = h[1].length; continue; }
      if (level && h[1].length <= level) level = 0;
    }
    if (level) for (const id of line.match(/\b(AC-\d+\.\d+|REQ-\d+|RISK-\d+)\b/g) ?? []) ids.add(id);
  }
  return ids;
}

export function parseCases(text, file) {
  const cases = [];
  let cur = null;
  for (const line of body(text).split(/\r?\n/)) {
    const h = line.match(TC_HEADING_RE);
    if (h) {
      cur = { id: h[2], title: h[3].trim(), file, covers: null, priority: null, level: h[1].length };
      cases.push(cur);
      continue;
    }
    if (!cur) continue;
    // Sub-headings (#### Steps) stay inside the case; a heading at the same level or above ends it.
    const sub = line.match(/^(#+)\s/);
    if (sub && sub[1].length <= cur.level) { cur = null; continue; }
    const c = line.match(COVERS_RE);
    if (c && cur.covers === null) cur.covers = uniq(c[1].match(/\b(AC-\d+\.\d+|REQ-\d+|RISK-\d+)\b/g) ?? []);
    const p = line.match(PRIORITY_RE);
    if (p && !cur.priority) cur.priority = p[1].replace(/[*_|]/g, '');
  }
  return cases.map(({ level, ...c }) => c);
}

export function traceFeature(ctx, feature) {
  const dir = featureDir(ctx, feature);
  const errors = [];
  const warnings = [];
  const rel = (abs) => path.relative(dir, abs).split(path.sep).join('/');

  const reqText = read(path.join(dir, 'requirements.md'));
  const planText = read(path.join(dir, 'test-plan.md'));
  const projectRisks = read(path.join(ctx.qaRoot, 'knowledge', 'risks.md'));
  if (reqText == null) errors.push('requirements.md does not exist.');

  const acs = uniq(body(reqText).match(AC_RE) ?? []).sort(byId);
  const reqs = uniq(body(reqText).match(REQ_RE) ?? []).sort(byId);
  if (reqText != null && !acs.length) errors.push('requirements.md has no acceptance criteria IDs (AC-1.1, AC-1.2, ...).');

  const risks = uniq([...(body(planText).match(RISK_RE) ?? []), ...(body(projectRisks).match(RISK_RE) ?? [])]).sort(byId);
  const highRisks = uniq(body(planText).split(/\r?\n/)
    .filter((l) => /\b(high|critical)\b/i.test(l))
    .flatMap((l) => l.match(RISK_RE) ?? [])).sort(byId);
  const outOfScope = outOfScopeIds(planText);

  const caseDir = path.join(dir, 'cases');
  let caseFiles = [];
  try {
    caseFiles = fs.readdirSync(caseDir).filter((f) => f.endsWith('.md')).sort().map((f) => path.join(caseDir, f));
  } catch { /* no cases yet */ }
  const cases = caseFiles.flatMap((f) => parseCases(read(f), rel(f)));
  if (!cases.length) errors.push('No test cases found. Each case starts with a heading like "### TC-API-001: title".');

  const seen = new Map();
  for (const c of cases) {
    if (seen.has(c.id)) errors.push(`${c.id} is defined twice (${seen.get(c.id)} and ${c.file}).`);
    else seen.set(c.id, c.file);
    if (!c.covers?.length) {
      errors.push(`${c.id} (${c.file}) has no "Covers:" line listing the AC/RISK IDs it tests.`);
      continue;
    }
    for (const id of c.covers) {
      const known = id.startsWith('AC-') ? acs : id.startsWith('REQ-') ? reqs : risks;
      if (!known.includes(id)) errors.push(`${c.id} covers ${id}, which is not defined in ${id.startsWith('RISK-') ? 'test-plan.md or knowledge/risks.md' : 'requirements.md'}.`);
    }
  }

  const coverage = (id) => cases.filter((c) => c.covers?.includes(id)).map((c) => c.id);
  const acRows = acs.map((id) => ({ id, cases: coverage(id), outOfScope: outOfScope.has(id) }));
  for (const r of acRows) {
    if (!r.cases.length && !r.outOfScope) errors.push(`${r.id} has no test case. Cover it, or list it under "## Out of scope" in test-plan.md with a reason.`);
  }
  const riskRows = highRisks.map((id) => ({ id, cases: coverage(id), outOfScope: outOfScope.has(id) }));
  for (const r of riskRows) {
    if (!r.cases.length && !r.outOfScope) warnings.push(`High risk ${r.id} has no test case that covers it directly.`);
  }
  if (cases.length && !fs.existsSync(path.join(dir, 'traceability.md'))) warnings.push('traceability.md does not exist yet (qa.mjs trace --markdown prints its matrix).');

  return { feature, acs: acRows, highRisks: riskRows, cases, errors, warnings };
}

export function formatTrace(t) {
  const covered = t.acs.filter((r) => r.cases.length).length;
  const out = [`Traceability (${t.feature}): ${t.cases.length} test case(s); ${covered}/${t.acs.length} acceptance criteria covered` +
    (t.acs.some((r) => r.outOfScope) ? `, ${t.acs.filter((r) => r.outOfScope).length} out of scope` : '') + '.'];
  if (!t.errors.length && !t.warnings.length) out.push('No problems found.');
  for (const e of t.errors) out.push(`  ERROR  ${e}`);
  for (const w of t.warnings) out.push(`  warn   ${w}`);
  return out.join('\n');
}

// The matrix for traceability.md. Deterministic, so it can be regenerated after every revision.
export function traceMarkdown(t) {
  const cell = (r) => (r.cases.length ? r.cases.join(', ') : r.outOfScope ? '_out of scope_' : '**none**');
  const lines = ['## Acceptance criteria → test cases', '', '| Criterion | Test cases |', '|---|---|'];
  for (const r of t.acs) lines.push(`| ${r.id} | ${cell(r)} |`);
  if (t.highRisks.length) {
    lines.push('', '## High risks → test cases', '', '| Risk | Test cases |', '|---|---|');
    for (const r of t.highRisks) lines.push(`| ${r.id} | ${cell(r)} |`);
  }
  lines.push('', '## Test cases', '', '| Case | Title | Priority | Covers | File |', '|---|---|---|---|---|');
  for (const c of [...t.cases].sort((a, b) => byId(a.id, b.id))) {
    lines.push(`| ${c.id} | ${c.title.replace(/\|/g, '\\|')} | ${c.priority ?? ''} | ${(c.covers ?? []).join(', ')} | ${c.file} |`);
  }
  return lines.join('\n');
}
