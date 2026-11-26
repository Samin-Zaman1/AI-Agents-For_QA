import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { scanProject } from '../lib/scan.mjs';

// A small repo shaped like the demo project: Next.js app router, Prisma, Playwright + Vitest.
function fixtureRepo() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qa-scan-test-'));
  const files = {
    'package.json': JSON.stringify({
      name: 'shop', description: 'A pharmacy POS',
      scripts: { test: 'vitest run', 'test:e2e': 'playwright test', typecheck: 'tsc --noEmit' },
      dependencies: { next: '16.0.0', react: '19.0.0', '@prisma/client': '6.0.0' },
      devDependencies: { '@playwright/test': '1.50.0', vitest: '5.0.0', '@axe-core/playwright': '4.0.0', typescript: '5' },
    }),
    'package-lock.json': '{}',
    'tsconfig.json': '{}',
    'eslint.config.mjs': 'export default [];',
    'playwright.config.ts': 'export default defineConfig({ testDir: "tests/e2e", use: { baseURL: "http://localhost:3000" }, reporter: [["list"], ["json", {}]] });',
    'vitest.config.mts': 'export default { test: { projects: [{ test: { name: "unit" } }, { test: { name: "db" } }] } };',
    'prisma/schema.prisma': [
      'datasource db {', '  provider = "postgresql"', '  url      = env("DATABASE_URL")', '}',
      'model Product {', '  id    String @id', '  name  String', '  stock Int', '  @@index([name])', '}',
      'model Sale {', '  id String @id', '}', 'enum Role {', '  ADMIN', '}',
    ].join('\n'),
    'src/app/api/products/route.ts': 'export async function GET() {}\nexport async function POST(req: Request) {}',
    'src/app/api/products/[id]/route.ts': 'export async function PATCH() {}\nexport const DELETE = async () => {};',
    'src/app/api/setup/seed/route.ts': 'export async function POST() {}',
    'src/app/(admin)/api/reports/route.ts': 'export async function GET() {}',
    'tests/e2e/sales.spec.ts': '',
    'tests/e2e/auth.setup.ts': '',
    'tests/e2e/support/fixtures.ts': '',
    'tests/unit/money.test.ts': '',
    'postman/shop.postman_collection.json': JSON.stringify({ info: { name: 'Shop API' }, item: [{ item: [{}, {}] }, {}] }),
    '.env.example': '# comment\nDATABASE_URL=postgres://u:p@h/db\nNEXT_PUBLIC_URL=http://x\nexport AUTH_SECRET=abc\n',
    '.env.local': 'AUTH_SECRET=real-secret-value\n',
    '.github/workflows/ci.yml': 'on: push',
    'CLAUDE.md': '# rules',
    'node_modules/next/package.json': '{}',
    '.git/config': '[remote "origin"]\n\turl = https://user:token@github.com/org/shop.git\n',
  };
  for (const [rel, content] of Object.entries(files)) {
    const abs = path.join(dir, ...rel.split('/'));
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, content);
  }
  return { dir, cleanup: () => fs.rmSync(dir, { recursive: true, force: true }) };
}

test('scan detects stack, tests, API, DB and docs', (t) => {
  const repo = fixtureRepo();
  t.after(repo.cleanup);
  const s = scanProject(repo.dir);

  assert.equal(s.project.name, 'shop');
  assert.equal(s.project.repo, 'https://github.com/org/shop.git', 'credentials are stripped from the remote URL');
  assert.deepEqual(s.stack.languages, ['typescript'], 'tool config files do not count as JavaScript');
  assert.equal(s.stack.packageManager, 'npm');
  assert.deepEqual(s.stack.frameworks.sort(), ['next.js', 'react']);
  assert.deepEqual(s.stack.orms, ['prisma']);

  assert.ok(s.testing.tools.includes('playwright') && s.testing.tools.includes('vitest'));
  assert.equal(s.testing.configs.playwright.testDir, 'tests/e2e');
  assert.equal(s.testing.configs.playwright.baseURL, 'http://localhost:3000');
  assert.ok(s.testing.configs.playwright.reporters.includes('json'));
  assert.deepEqual(s.testing.configs.vitest.projects, ['unit', 'db']);
  assert.equal(s.testing.testFileCount, 3);
  assert.equal(s.testing.patterns.auth_setup, true);
  assert.equal(s.testing.patterns.fixtures, true);

  const byPath = Object.fromEntries(s.api.routes.map((r) => [r.path, r.methods]));
  assert.deepEqual(byPath['/api/products'], ['GET', 'POST']);
  assert.deepEqual(byPath['/api/products/[id]'], ['PATCH', 'DELETE']);
  assert.deepEqual(byPath['/api/reports'], ['GET'], 'route groups are dropped from the path');
  assert.deepEqual(s.api.unsafeCandidates.map((u) => u.endpoint), ['POST /api/setup/seed']);
  assert.deepEqual(s.api.postmanCollections, [{ file: 'postman/shop.postman_collection.json', name: 'Shop API', requests: 3 }]);

  assert.equal(s.database.engine, 'postgresql');
  assert.deepEqual(s.database.models, [{ name: 'Product', fields: 3 }, { name: 'Sale', fields: 1 }]);
  assert.deepEqual(s.database.enums, ['Role']);

  assert.deepEqual(s.docs.agentInstructions, ['CLAUDE.md']);
  assert.deepEqual(s.ci.workflows, ['.github/workflows/ci.yml']);
  assert.ok(s.suggestions.some((x) => x.startsWith('adapter: playwright-ts')));
});

test('scan reads env var names only, never values', (t) => {
  const repo = fixtureRepo();
  t.after(repo.cleanup);
  const s = scanProject(repo.dir);
  assert.deepEqual(s.env.vars.map((v) => [v.name, v.secret]), [
    ['DATABASE_URL', true], ['NEXT_PUBLIC_URL', false], ['AUTH_SECRET', true],
  ]);
  assert.deepEqual(s.env.realEnvFilesPresent, ['.env.local']);
  const json = JSON.stringify(s);
  assert.ok(!json.includes('real-secret-value'), 'real env files are never read');
  assert.ok(!json.includes('postgres://u:p@h/db'), 'example values are not copied');
  assert.ok(!json.includes('token@'), 'git credentials are not copied');
});

test('scan skips dependencies and build output', (t) => {
  const repo = fixtureRepo();
  t.after(repo.cleanup);
  const s = scanProject(repo.dir);
  assert.ok(!JSON.stringify(s).includes('node_modules'));
});

test('scan falls back to express-style routes', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qa-scan-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'svc', dependencies: { express: '4' } }));
  fs.mkdirSync(path.join(dir, 'src'));
  fs.writeFileSync(path.join(dir, 'src', 'app.js'), "app.get('/health', h);\nrouter.post(\"/admin/reset\", h);\n");
  const s = scanProject(dir);
  assert.deepEqual(s.api.routes.map((r) => `${r.methods[0]} ${r.path}`), ['POST /admin/reset', 'GET /health']);
  assert.deepEqual(s.api.unsafeCandidates.map((u) => u.endpoint), ['POST /admin/reset']);
  assert.ok(s.suggestions.some((x) => /No Playwright setup/.test(x)));
});
