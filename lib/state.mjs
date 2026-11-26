// Gate state: where QA files live, their status, human decisions, and the
// allow/deny checks the hooks rely on. Plain Node, no dependencies.

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { STAGES, STAGE_IDS, getStage, stageForOutput } from './pipeline.mjs';
import { parseYaml, parseFrontMatter } from './yaml-lite.mjs';

export const QA_DIR = '.qa';
export const FEATURE_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/;

const toPosix = (p) => p.split(path.sep).join('/');

// ---------------------------------------------------------------- context

export function makeContext(projectDir) {
  if (!projectDir) return null;
  const qaRoot = path.join(projectDir, QA_DIR);
  if (!fs.existsSync(qaRoot) || !fs.statSync(qaRoot).isDirectory()) return null;
  return { projectDir: path.resolve(projectDir), qaRoot: path.resolve(qaRoot) };
}

export function initQa(projectDir) {
  const qaRoot = path.join(projectDir, QA_DIR);
  fs.mkdirSync(path.join(qaRoot, 'workspace'), { recursive: true });
  return makeContext(projectDir);
}

export function featureDir(ctx, feature) {
  return path.join(ctx.qaRoot, 'workspace', feature);
}

function stageBase(ctx, stage, feature) {
  return stage.scope === 'project' ? ctx.qaRoot : featureDir(ctx, feature);
}

function stateFile(ctx, stage, feature) {
  return path.join(stageBase(ctx, stage, feature), 'state.json');
}

export function currentFeature(ctx) {
  try {
    const f = fs.readFileSync(path.join(ctx.qaRoot, 'current-feature'), 'utf8').trim();
    return FEATURE_RE.test(f) ? f : null;
  } catch {
    return null;
  }
}

export function startFeature(ctx, feature) {
  if (!FEATURE_RE.test(feature)) {
    throw new Error(`Invalid feature name "${feature}". Use letters, digits, ".", "_" or "-" (e.g. PROJ-123 or pos-checkout).`);
  }
  const dir = featureDir(ctx, feature);
  fs.mkdirSync(dir, { recursive: true });
  const sf = path.join(dir, 'state.json');
  if (!fs.existsSync(sf)) writeJsonAtomic(sf, emptyState('feature', feature));
  fs.writeFileSync(path.join(ctx.qaRoot, 'current-feature'), feature + '\n');
  return dir;
}

export function listFeatures(ctx) {
  const ws = path.join(ctx.qaRoot, 'workspace');
  if (!fs.existsSync(ws)) return [];
  return fs.readdirSync(ws, { withFileTypes: true })
    .filter((d) => d.isDirectory() && FEATURE_RE.test(d.name))
    .map((d) => d.name)
    .sort();
}

// ---------------------------------------------------------------- profile

export function loadProfile(ctx) {
  const file = path.join(ctx.qaRoot, 'profile.yaml');
  if (!fs.existsSync(file)) return null;
  try {
    return parseYaml(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

export function testPaths(ctx) {
  const p = loadProfile(ctx)?.automation?.test_paths;
  return Array.isArray(p) ? p.filter((x) => typeof x === 'string' && x.trim()) : [];
}

// ---------------------------------------------------------------- files & hashing

function walk(dirAbs, out) {
  let entries;
  try {
    entries = fs.readdirSync(dirAbs, { withFileTypes: true });
  } catch {
    return;
  }
  for (const e of entries) {
    const abs = path.join(dirAbs, e.name);
    if (e.isDirectory()) walk(abs, out);
    else if (e.isFile()) out.push(abs);
  }
}

function insideDir(parent, child) {
  const rel = path.relative(parent, child);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

// All files that make up a stage: its outputs plus any repo files they list in `files:`.
export function stageFiles(ctx, stageId, feature) {
  const stage = getStage(stageId);
  const base = stageBase(ctx, stage, feature);
  const found = new Map();
  const add = (abs) => found.set(toPosix(path.relative(ctx.projectDir, abs)), abs);

  for (const pattern of stage.outputs) {
    if (pattern.endsWith('/**')) {
      const list = [];
      walk(path.join(base, pattern.slice(0, -3)), list);
      list.forEach(add);
    } else {
      const abs = path.join(base, pattern);
      if (fs.existsSync(abs) && fs.statSync(abs).isFile()) add(abs);
    }
  }

  for (const abs of [...found.values()]) {
    if (!abs.endsWith('.md')) continue;
    const linked = parseFrontMatter(fs.readFileSync(abs, 'utf8')).files;
    if (!Array.isArray(linked)) continue;
    for (const rel of linked) {
      if (typeof rel !== 'string') continue;
      const target = path.resolve(ctx.projectDir, rel);
      if (insideDir(ctx.projectDir, target)) found.set(toPosix(path.relative(ctx.projectDir, target)), target);
    }
  }

  return [...found.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([key, abs]) => ({ key, abs, exists: fs.existsSync(abs) }));
}

export function hashFiles(files) {
  if (files.length === 0) return null;
  const h = crypto.createHash('sha256');
  for (const f of files) {
    h.update(f.key + '\0');
    if (f.exists) h.update(fs.readFileSync(f.abs).toString('utf8').replace(/\r\n/g, '\n'));
    else h.update('<<missing>>');
    h.update('\0');
  }
  return h.digest('hex');
}

// ---------------------------------------------------------------- state

function emptyState(scope, feature) {
  return { version: 1, scope, feature: feature ?? null, decisions: {}, history: [] };
}

function readState(ctx, stage, feature) {
  const file = stateFile(ctx, stage, feature);
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    data.decisions ??= {};
    data.history ??= [];
    return data;
  } catch {
    return emptyState(stage.scope, feature);
  }
}

function writeJsonAtomic(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n');
  fs.renameSync(tmp, file);
}

// status: pending (no files) | draft | approved | stale (edited after approval) | changes_requested
export function stageStatus(ctx, stageId, feature) {
  const stage = getStage(stageId);
  const files = stageFiles(ctx, stageId, feature);
  const hash = hashFiles(files);
  const decision = readState(ctx, stage, feature).decisions[stageId] ?? null;
  let status;
  if (decision?.decision === 'approved') status = hash === decision.hash ? 'approved' : 'stale';
  else if (decision?.decision === 'changes_requested') status = 'changes_requested';
  else status = files.length ? 'draft' : 'pending';
  return { stage, status, files, hash, decision };
}

export function whoAmI(projectDir) {
  try {
    const name = execFileSync('git', ['config', 'user.name'], {
      cwd: projectDir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 3000,
    }).trim();
    if (name) return name;
  } catch { /* fall through */ }
  try {
    return os.userInfo().username || 'human';
  } catch {
    return 'human';
  }
}

function featureFlag(ctx, stage, feature) {
  return stage.scope === 'feature' && feature !== currentFeature(ctx) ? ` --feature ${feature}` : '';
}

// Records a human decision. Only the UserPromptSubmit hook calls this,
// which runs only when a person types /qa:approve or /qa:reject.
export function recordDecision(ctx, { decision, stageId, feature, by, note }) {
  const stage = getStage(stageId);
  if (!stage) throw new Error(`Unknown stage "${stageId}". Stages: ${STAGE_IDS.join(', ')}.`);
  if (stage.scope === 'feature') {
    feature ||= currentFeature(ctx);
    if (!feature) throw new Error('No active feature. Start one with /qa:start <feature>, or add --feature <name>.');
    if (!fs.existsSync(featureDir(ctx, feature))) throw new Error(`Feature "${feature}" does not exist in .qa/workspace/.`);
  } else {
    feature = null;
  }

  const st = stageStatus(ctx, stageId, feature);
  const label = `${stage.gate} ${stage.id}${feature ? ` (${feature})` : ''}`;

  if (decision === 'approved') {
    if (st.files.length === 0) {
      throw new Error(`Nothing to approve for ${label}: none of ${stage.outputs.join(', ')} exist yet.`);
    }
    const missing = st.files.filter((f) => !f.exists).map((f) => f.key);
    if (missing.length) throw new Error(`Cannot approve ${label}: listed files are missing: ${missing.join(', ')}.`);
    if (stage.requires) {
      const up = stageStatus(ctx, stage.requires, feature);
      if (up.status !== 'approved') {
        throw new Error(`Cannot approve ${label}: ${up.stage.gate} ${up.stage.id} must be approved first (it is "${up.status}").`);
      }
    }
    if (st.status === 'approved') throw new Error(`${label} is already approved and unchanged.`);
  } else if (decision === 'changes_requested') {
    if (!note) throw new Error('A reason is required: /qa:reject <stage> <what needs to change>.');
    if (st.status === 'pending') throw new Error(`Nothing to reject for ${label}: no files exist yet.`);
  } else {
    throw new Error(`Unknown decision "${decision}".`);
  }

  const entry = {
    decision,
    by,
    at: new Date().toISOString(),
    hash: st.hash,
    files: st.files.map((f) => f.key),
    ...(note ? { note } : {}),
  };
  const state = readState(ctx, stage, feature);
  state.decisions[stageId] = entry;
  state.history.push({ stage: stageId, ...entry });
  writeJsonAtomic(stateFile(ctx, stage, feature), state);
  return { label, entry, stage, feature };
}

// ---------------------------------------------------------------- gate checks

const PROTECTED_MSG =
  'QA gate: state.json holds the human approval records. Only the approval hook writes it, ' +
  'when a person types /qa:approve or /qa:reject. Agents must never create or edit it.';

function checkStageWritable(ctx, stage, feature) {
  const st = stageStatus(ctx, stage.id, feature);
  const flag = featureFlag(ctx, stage, feature);
  if (st.status === 'approved') {
    return `QA gate: ${stage.gate} ${stage.id} is approved, so its files are locked. ` +
      `To change them, the user types /qa:reject ${stage.id}${flag} <reason> to reopen the stage.`;
  }
  if (stage.requires) {
    const up = stageStatus(ctx, stage.requires, feature);
    if (up.status !== 'approved') {
      const upFlag = featureFlag(ctx, up.stage, feature);
      return `QA gate ${up.stage.gate} not passed: "${up.stage.id}" is ${up.status}. ` +
        `A human must review it and type /qa:approve ${up.stage.id}${upFlag} before ${stage.id} work can start. ` +
        `Stop and ask the user to review; do not work around this gate.`;
    }
  }
  return null;
}

// Can an agent start work on this stage now? Used by the /qa:* skills before they hand off
// to an agent, so the user hears about a closed gate up front instead of from a blocked write.
// `read` lists the files the agent must read first: the profile plus every upstream stage.
export function stageReadiness(ctx, stageId, feature) {
  const stage = getStage(stageId);
  if (!stage) throw new Error(`Unknown stage "${stageId}". Stages: ${STAGE_IDS.join(', ')}.`);
  if (stage.scope === 'feature') {
    feature ||= currentFeature(ctx);
    if (!feature) return { ready: false, reason: 'No active feature. Start one with /qa:start <feature>.', read: [], feature: null };
    if (!fs.existsSync(featureDir(ctx, feature))) {
      return { ready: false, reason: `Feature "${feature}" does not exist. Start it with /qa:start ${feature}.`, read: [], feature };
    }
  } else {
    feature = null;
  }
  const read = [];
  for (let up = stage.requires && getStage(stage.requires); up; up = up.requires && getStage(up.requires)) {
    read.unshift(...stageFiles(ctx, up.id, up.scope === 'feature' ? feature : null).map((f) => f.key));
  }
  const reason = checkStageWritable(ctx, stage, feature);
  return { ready: !reason, reason, read, feature, status: stageStatus(ctx, stageId, feature).status };
}

// Returns null to allow, or a reason string to deny a file write.
export function evaluateWrite(ctx, absPath) {
  const target = path.resolve(ctx.projectDir, absPath);

  if (insideDir(ctx.qaRoot, target)) {
    const rel = toPosix(path.relative(ctx.qaRoot, target));
    if (path.basename(target).toLowerCase() === 'state.json') return PROTECTED_MSG;
    const parts = rel.split('/');
    if (parts[0] === 'workspace') {
      if (parts.length < 3) return null;
      const feature = parts[1];
      const stage = stageForOutput('feature', parts.slice(2).join('/'));
      return stage ? checkStageWritable(ctx, stage, feature) : null;
    }
    const stage = stageForOutput('project', rel);
    return stage ? checkStageWritable(ctx, stage, null) : null;
  }

  // Test code is gated only while a QA feature is active and the profile lists test paths.
  const feature = currentFeature(ctx);
  if (!feature) return null;
  const inTests = testPaths(ctx).some((p) => insideDir(path.resolve(ctx.projectDir, p), target));
  if (!inTests) return null;
  const reason = checkStageWritable(ctx, getStage('automation'), feature);
  return reason ? `${reason} (Writing test code for active feature "${feature}".)` : null;
}

const QA_SEGMENT = /(^|[\s"'=(\/\\])\.qa([\/\\\s"')]|$)/;
const HARMLESS_REDIRECTS = /\d?>&\d|\d?>\s*\/dev\/null|\d?>\s*\$null|\d?>\s*nul\b/gi;
const WRITE_OPS = new RegExp([
  '>', '\\btee\\b', '\\bsed\\b[^|;&]*\\s-i', '\\bperl\\b[^|;&]*\\s-p?i',
  '\\b(mv|cp|rm|rmdir|touch|truncate|dd|install|ln|unlink|chmod)\\b',
  '\\b(Set-Content|Add-Content|Out-File|New-Item|Remove-Item|Move-Item|Copy-Item|Rename-Item|Clear-Content)\\b',
  '\\bgit\\s+(checkout|restore|reset|clean|stash|rm|mv)\\b',
  '\\b(writeFile|appendFile|rmSync|renameSync|copyFile|unlinkSync|WriteAllText|write_text|open\\([^)]*["\'][wa])',
].join('|'), 'i');

// Returns null to allow, or a reason string to deny a shell command.
export function evaluateCommand(command) {
  if (typeof command !== 'string' || !QA_SEGMENT.test(command)) return null;
  const cleaned = command.replace(HARMLESS_REDIRECTS, '');
  if (!WRITE_OPS.test(cleaned)) return null;
  return 'QA gate: shell commands that change files under .qa/ are blocked. ' +
    'Use the Write/Edit tools for QA files (those are gate-checked), and leave decisions to the user, ' +
    'who records them with /qa:approve or /qa:reject.';
}

// ---------------------------------------------------------------- reporting

const ICON = { approved: '[x]', stale: '[!]', changes_requested: '[~]', draft: '[ ]', pending: '[ ]' };

function describe(st) {
  const d = st.decision;
  switch (st.status) {
    case 'approved': return `approved by ${d.by} on ${d.at.slice(0, 10)}`;
    case 'stale': return `EDITED AFTER APPROVAL (approved by ${d.by}); needs re-approval`;
    case 'changes_requested': return `changes requested by ${d.by}: "${d.note}"`;
    case 'draft': return `draft, waiting for human review (${st.files.length} file${st.files.length === 1 ? '' : 's'})`;
    default: return 'not started';
  }
}

export function formatStatus(ctx, feature) {
  feature ||= currentFeature(ctx);
  const out = [];
  const profile = stageStatus(ctx, 'profile', null);
  out.push(`Project: ${ctx.projectDir}`);
  out.push(`${ICON[profile.status]} G0 profile        ${describe(profile)}`);
  if (!feature) {
    const all = listFeatures(ctx);
    out.push('', 'No active feature. Start one with /qa:start <JIRA-KEY or feature-name>.');
    if (all.length) out.push(`Existing features: ${all.join(', ')}`);
    return out.join('\n');
  }
  out.push('', `Feature: ${feature}${feature === currentFeature(ctx) ? ' (active)' : ''}`);
  let next = null;
  for (const stage of STAGES.filter((s) => s.scope === 'feature')) {
    const st = stageStatus(ctx, stage.id, feature);
    out.push(`${ICON[st.status]} ${stage.gate} ${stage.id.padEnd(13)} ${describe(st)}`);
    if (!next && st.status !== 'approved') next = st;
  }
  if (profile.status === 'pending') {
    out.push('', 'Next: G0 profile: run /qa:onboard so the onboarding agent can profile this project.');
  } else if (profile.status !== 'approved') {
    out.push('', 'Next: G0 profile: review .qa/profile.yaml and .qa/knowledge/, then type /qa:approve profile.');
  } else if (next) {
    const s = next.stage;
    const hint = {
      pending: `run ${s.command} (agent: ${s.agent})`,
      draft: `review ${next.files.map((f) => f.key).join(', ')} and type /qa:approve ${s.id} or /qa:reject ${s.id} <reason>`,
      changes_requested: `ask the ${s.agent} agent to address the feedback, then review again`,
      stale: `re-review the edited files and type /qa:approve ${s.id}`,
    }[next.status];
    out.push('', `Next: ${s.gate} ${s.id}: ${hint}`);
  } else {
    out.push('', 'All gates passed.');
  }
  return out.join('\n');
}
