import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseYaml, parseFrontMatter } from '../lib/yaml-lite.mjs';

test('parses nested maps, scalars and comments', () => {
  const y = parseYaml(`
# comment
project:
  name: my-app   # trailing comment
  port: 3000
  ratio: 0.5
  enabled: true
  missing: null
  url: http://localhost:3000/a#frag
  quoted: "a: b # not a comment"
  single: 'it''s'
`);
  assert.deepEqual(y, {
    project: {
      name: 'my-app', port: 3000, ratio: 0.5, enabled: true, missing: null,
      url: 'http://localhost:3000/a#frag', quoted: 'a: b # not a comment', single: "it's",
    },
  });
});

test('parses lists of scalars, inline lists and lists of maps', () => {
  const y = parseYaml(`
paths: [tests/e2e, "tests/api"]
empty: []
unsafe:
  - POST /api/setup/seed
  - DELETE /api/products
envs:
  - name: local
    base_url: http://localhost:3000
    protected: false
  - name: prod
    protected: true
same_indent:
- a
- b
`);
  assert.deepEqual(y.paths, ['tests/e2e', 'tests/api']);
  assert.deepEqual(y.empty, []);
  assert.deepEqual(y.unsafe, ['POST /api/setup/seed', 'DELETE /api/products']);
  assert.deepEqual(y.envs, [
    { name: 'local', base_url: 'http://localhost:3000', protected: false },
    { name: 'prod', protected: true },
  ]);
  assert.deepEqual(y.same_indent, ['a', 'b']);
});

test('rejects tabs and malformed indentation', () => {
  assert.throws(() => parseYaml('a:\n\tb: 1'), /tabs/);
  assert.throws(() => parseYaml('a: 1\n   b: 2'), /indentation|parse/);
});

test('the shipped profile template parses', () => {
  const file = fileURLToPath(new URL('../templates/profile.yaml', import.meta.url));
  const p = parseYaml(fs.readFileSync(file, 'utf8'));
  assert.equal(p.automation.adapter, 'playwright-ts');
  assert.deepEqual(p.automation.test_paths, ['tests/e2e', 'tests/api']);
  assert.equal(p.environments.find((e) => e.name === 'production').protected, true);
  assert.deepEqual(p.api.unsafe_endpoints, ['POST /api/setup/seed']);
  assert.equal(p.integrations.jira.enabled, true);
});

test('front matter', () => {
  const fm = parseFrontMatter('---\ntitle: X\nfiles:\n  - tests/a.spec.ts\n---\n# Body\n');
  assert.deepEqual(fm, { title: 'X', files: ['tests/a.spec.ts'] });
  assert.deepEqual(parseFrontMatter('# no front matter'), {});
  assert.deepEqual(parseFrontMatter('---\n\tbad: [\n---\n'), {});
});
