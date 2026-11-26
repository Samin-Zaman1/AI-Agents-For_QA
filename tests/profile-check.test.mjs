import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkProfile, findSecrets } from '../lib/profile-check.mjs';
import { tempProject } from './helpers.mjs';

const TEMPLATE = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'templates', 'profile.yaml'), 'utf8');

const GOOD = `project:
  name: demo
  description: A demo shop.
environments:
  - name: local
    base_url: http://localhost:3000
    protected: false
  - name: production
    base_url: https://demo.example.com
    protected: true
automation:
  adapter: playwright-ts
  test_paths: [tests/e2e]
  commands:
    e2e: npx playwright test
api:
  source: route-discovery
  unsafe_endpoints:
    - POST /api/setup/seed
database:
  engine: postgresql
  readonly_url_env: QA_DATABASE_URL_READONLY
integrations:
  jira:
    enabled: true
    site: demo.atlassian.net
    project_key: DEMO
`;

const KNOWLEDGE = '---\ntitle: Glossary\nstage: profile\nauthor: onboarding\nversion: 1\n---\n# Glossary\n';

function project(t, profile, knowledge = KNOWLEDGE) {
  const p = tempProject();
  t.after(p.cleanup);
  if (profile != null) p.write('.qa/profile.yaml', profile);
  if (knowledge != null) p.write('.qa/knowledge/glossary.md', knowledge);
  p.write('tests/e2e/.keep', '');
  return p;
}

test('a complete profile passes cleanly', (t) => {
  const { ctx } = project(t, GOOD);
  assert.deepEqual(checkProfile(ctx), { errors: [], warnings: [] });
});

test('the shipped template has no errors', (t) => {
  const { ctx } = project(t, TEMPLATE);
  assert.deepEqual(checkProfile(ctx).errors, []);
});

test('missing or broken profile is an error', (t) => {
  assert.match(checkProfile(project(t, null).ctx).errors[0], /does not exist/);
  assert.match(checkProfile(project(t, 'project:\n\tname: x\n').ctx).errors[0], /does not parse/);
});

test('production must be protected', (t) => {
  const { ctx } = project(t, GOOD.replace(/protected: true/, 'protected: false'));
  const { errors } = checkProfile(ctx);
  assert.ok(errors.some((e) => /production.*must be protected: true/.test(e)), errors.join('\n'));
});

test('env vars must be names, and secrets are flagged', (t) => {
  const { ctx } = project(t, GOOD
    .replace('QA_DATABASE_URL_READONLY', 'postgres://qa:hunter2@db.example.com/app'));
  const { errors } = checkProfile(ctx);
  assert.ok(errors.some((e) => /URL with an embedded password/.test(e)), errors.join('\n'));
  assert.ok(errors.some((e) => /readonly_url_env must be an env var NAME/.test(e)), errors.join('\n'));
});

test('knowledge files are checked for secrets and approval fields', (t) => {
  const { ctx } = project(t, GOOD,
    '---\ntitle: Auth\nstage: profile\nstatus: approved\n---\nkey: sk-abcdefghijklmnopqrstuvwxyz123456\n');
  const { errors } = checkProfile(ctx);
  assert.ok(errors.some((e) => /glossary\.md line 6 .*API key/.test(e)), errors.join('\n'));
  assert.ok(errors.some((e) => /"status".*state\.json/.test(e)), errors.join('\n'));
});

test('structural errors: test paths, unsafe endpoints, api source', (t) => {
  const { ctx } = project(t, GOOD
    .replace('test_paths: [tests/e2e]', 'test_paths: [../outside]')
    .replace('- POST /api/setup/seed', '- seed endpoint')
    .replace('source: route-discovery', 'source: openapi'));
  const { errors } = checkProfile(ctx);
  for (const re of [/relative path inside the repo/, /must look like "METHOD \/path"/, /api\.spec must point/]) {
    assert.ok(errors.some((e) => re.test(e)), `${re}\n${errors.join('\n')}`);
  }
});

test('findSecrets ignores ordinary text and env var names', () => {
  assert.deepEqual(findSecrets('readonly_url_env: QA_DATABASE_URL_READONLY\nbase_url: https://example.com/api\n'), []);
  assert.equal(findSecrets('token: ghp_abcdefghijklmnopqrstuvwxyz0123456789').length, 1);
});
