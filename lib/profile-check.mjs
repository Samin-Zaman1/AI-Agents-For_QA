// Checks a project's .qa/profile.yaml and knowledge files before a human reviews them.
// Errors must be fixed before G0 can sensibly be approved; warnings are worth a look.

import fs from 'node:fs';
import path from 'node:path';
import { parseYaml, parseFrontMatter } from './yaml-lite.mjs';

const ENV_NAME_RE = /^[A-Z_][A-Z0-9_]*$/;
const PROD_NAME_RE = /^(prod|production|live|main)$/i;
const ADAPTERS = ['playwright-ts'];
const API_SOURCES = ['openapi', 'postman', 'route-discovery'];

// Values that look like real credentials. Kept specific to avoid flagging ordinary text.
const SECRET_PATTERNS = [
  [/\b[a-z][a-z0-9+.-]*:\/\/[^\s:/@]+:[^\s@/]+@/i, 'a URL with an embedded password'],
  [/\bsk-[A-Za-z0-9_-]{20,}/, 'an API key (sk-...)'],
  [/\bsk_(live|test)_[A-Za-z0-9]{16,}/, 'a Stripe key'],
  [/\bgh[pousr]_[A-Za-z0-9]{30,}/, 'a GitHub token'],
  [/\bxox[baprs]-[A-Za-z0-9-]{10,}/, 'a Slack token'],
  [/\bAKIA[0-9A-Z]{16}\b/, 'an AWS access key'],
  [/\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/, 'a JWT'],
  [/\bATATT[A-Za-z0-9_=-]{20,}/, 'an Atlassian API token'],
  [/\bPMAK-[A-Za-z0-9-]{20,}/, 'a Postman API key'],
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, 'a private key'],
];

export function findSecrets(text) {
  const hits = [];
  String(text).split(/\r?\n/).forEach((line, i) => {
    for (const [re, label] of SECRET_PATTERNS) {
      if (re.test(line)) hits.push({ line: i + 1, label });
    }
  });
  return hits;
}

function walkFiles(dir, out = []) {
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const e of entries) {
    const abs = path.join(dir, e.name);
    if (e.isDirectory()) walkFiles(abs, out);
    else if (e.isFile()) out.push(abs);
  }
  return out;
}

const toPosix = (p) => p.split(path.sep).join('/');

export function checkProfile(ctx) {
  const errors = [];
  const warnings = [];
  const file = path.join(ctx.qaRoot, 'profile.yaml');
  const rel = (abs) => toPosix(path.relative(ctx.projectDir, abs));
  const exists = (p) => typeof p === 'string' && fs.existsSync(path.resolve(ctx.projectDir, p));

  if (!fs.existsSync(file)) {
    return { errors: ['.qa/profile.yaml does not exist yet. Run /qa:onboard.'], warnings };
  }
  const text = fs.readFileSync(file, 'utf8');
  let p;
  try {
    p = parseYaml(text);
  } catch (err) {
    return { errors: [`.qa/profile.yaml does not parse: ${err.message}`], warnings };
  }
  if (!p || typeof p !== 'object' || Array.isArray(p)) {
    return { errors: ['.qa/profile.yaml must be a map of sections (project, stack, environments, ...).'], warnings };
  }

  for (const s of findSecrets(text)) errors.push(`.qa/profile.yaml line ${s.line} looks like it contains ${s.label}. Store env var names only.`);

  // project
  if (!p.project?.name) errors.push('project.name is required.');
  if (!p.project?.description) warnings.push('project.description is empty; agents use it to understand the product.');

  // environments
  const envs = Array.isArray(p.environments) ? p.environments : [];
  if (!envs.length) errors.push('environments must list at least one environment (e.g. local).');
  const names = new Set();
  for (const [i, e] of envs.entries()) {
    const where = `environments[${i}]${e?.name ? ` (${e.name})` : ''}`;
    if (!e || typeof e !== 'object') { errors.push(`${where} must be a map with name, base_url and protected.`); continue; }
    if (!e.name) errors.push(`${where} needs a name.`);
    if (names.has(e.name)) errors.push(`${where}: duplicate environment name.`);
    names.add(e.name);
    if (typeof e.protected !== 'boolean') errors.push(`${where} needs protected: true or false.`);
    if (PROD_NAME_RE.test(String(e.name ?? '')) && e.protected !== true) {
      errors.push(`${where} looks like production, so it must be protected: true.`);
    }
    if (e.base_url != null && !/^https?:\/\/\S+$/.test(String(e.base_url))) {
      errors.push(`${where} base_url must start with http:// or https:// (or be null if unknown).`);
    }
  }
  if (envs.length && !envs.some((e) => e?.protected === true)) {
    warnings.push('No environment is marked protected: true. If there is a production URL, add it and protect it.');
  }

  // automation
  const a = p.automation ?? {};
  if (!a.adapter) errors.push('automation.adapter is required (e.g. playwright-ts).');
  else if (!ADAPTERS.includes(a.adapter)) warnings.push(`automation.adapter "${a.adapter}" has no adapter in this plugin yet (available: ${ADAPTERS.join(', ')}).`);
  if (!Array.isArray(a.test_paths) || a.test_paths.length === 0) {
    errors.push('automation.test_paths must list where test code lives; writes there are gated behind G3.');
  } else {
    for (const tp of a.test_paths) {
      if (typeof tp !== 'string' || path.isAbsolute(tp) || tp.split(/[\\/]/).includes('..')) {
        errors.push(`automation.test_paths entry "${tp}" must be a relative path inside the repo.`);
      } else if (!exists(tp)) {
        warnings.push(`automation.test_paths entry "${tp}" does not exist yet.`);
      }
    }
  }
  if (!a.commands || typeof a.commands !== 'object') warnings.push('automation.commands is empty; the executor needs to know how to run tests.');

  // api
  const api = p.api ?? {};
  if (api.source && !API_SOURCES.includes(api.source)) errors.push(`api.source must be one of ${API_SOURCES.join(', ')}.`);
  if (api.source === 'openapi' && !api.spec) errors.push('api.source is openapi, so api.spec must point to the spec.');
  if (api.unsafe_endpoints != null && !Array.isArray(api.unsafe_endpoints)) errors.push('api.unsafe_endpoints must be a list like "POST /api/setup/seed".');
  for (const ep of Array.isArray(api.unsafe_endpoints) ? api.unsafe_endpoints : []) {
    if (!/^(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS|ANY)\s+\/\S*$/.test(String(ep))) {
      errors.push(`api.unsafe_endpoints entry "${ep}" must look like "METHOD /path".`);
    }
  }

  // database
  const db = p.database;
  if (db && typeof db === 'object') {
    for (const key of Object.keys(db).filter((k) => /_env$/.test(k))) {
      if (db[key] != null && !ENV_NAME_RE.test(String(db[key]))) {
        errors.push(`database.${key} must be an env var NAME (like QA_DATABASE_URL_READONLY), not a value.`);
      }
    }
    if (db.engine && !db.readonly_url_env) warnings.push('database.readonly_url_env is not set; the DB validator needs a read-only connection.');
  }

  // integrations
  const jira = p.integrations?.jira;
  if (jira?.enabled) {
    if (!jira.project_key || jira.project_key === 'PROJ') warnings.push('integrations.jira.project_key is not set to a real key.');
    else if (!/^[A-Z][A-Z0-9_]+$/.test(String(jira.project_key))) errors.push('integrations.jira.project_key must be uppercase, like BMH.');
    if (!jira.site || /your-site/.test(String(jira.site))) warnings.push('integrations.jira.site is not set.');
  }
  const postman = p.integrations?.postman;
  if (postman?.enabled && postman.collection && !/^https?:/.test(postman.collection) && !exists(postman.collection) && !/^[0-9a-f-]{20,}$/i.test(postman.collection)) {
    warnings.push(`integrations.postman.collection "${postman.collection}" is not a file in the repo or a collection id.`);
  }

  // referenced knowledge files
  const refs = [
    ['project.domain_terms', p.project?.domain_terms], ['automation.conventions', a.conventions],
    ['api.auth', api.auth], ['api.endpoint_map', api.endpoint_map], ['database.schema_summary', db?.schema_summary],
    ['database.schema_source', db?.schema_source], ['api.spec', api.spec],
  ];
  for (const [key, ref] of refs) {
    if (typeof ref === 'string' && !/^https?:/.test(ref) && !exists(ref)) warnings.push(`${key} points to "${ref}", which does not exist.`);
  }

  // knowledge files: front matter + secrets
  const kdir = path.join(ctx.qaRoot, 'knowledge');
  const kfiles = walkFiles(kdir);
  if (!kfiles.length) warnings.push('.qa/knowledge/ is empty.');
  for (const f of kfiles) {
    const body = fs.readFileSync(f, 'utf8');
    for (const s of findSecrets(body)) errors.push(`${rel(f)} line ${s.line} looks like it contains ${s.label}.`);
    if (!f.endsWith('.md')) continue;
    const fm = parseFrontMatter(body);
    if (!fm || !Object.keys(fm).length) { warnings.push(`${rel(f)} has no front matter.`); continue; }
    if (fm.stage && fm.stage !== 'profile') errors.push(`${rel(f)} has stage: ${fm.stage}; knowledge files belong to stage: profile.`);
    for (const k of Object.keys(fm)) {
      if (/^(status|approved|approved_by|approval)/i.test(k)) errors.push(`${rel(f)} front matter has "${k}". Approval state lives only in state.json.`);
    }
  }

  return { errors, warnings };
}

export function formatCheck({ errors, warnings }) {
  const out = [];
  if (!errors.length && !warnings.length) return 'Profile check: OK, no problems found.';
  out.push(`Profile check: ${errors.length} error(s), ${warnings.length} warning(s).`);
  for (const e of errors) out.push(`  ERROR  ${e}`);
  for (const w of warnings) out.push(`  warn   ${w}`);
  return out.join('\n');
}
