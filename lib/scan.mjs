// Repo scanner for onboarding. It is read-only and has fixed rules, so the onboarding agent
// starts from facts rather than guesses. It never reads secret values: from .env-style files
// it takes variable NAMES only, and only from example/template files.

import fs from 'node:fs';
import path from 'node:path';

const SKIP_DIRS = new Set([
  'node_modules', '.git', '.next', '.nuxt', '.svelte-kit', '.turbo', '.vercel', '.cache', '.qa',
  'dist', 'build', 'out', 'coverage', 'playwright-report', 'test-results', 'blob-report',
  'vendor', '.venv', 'venv', '__pycache__', '.idea', '.vscode', 'tmp', '.tmp',
]);
const MAX_FILES = 20000;

const toPosix = (p) => p.split(path.sep).join('/');

function readText(abs, max = 512 * 1024) {
  try {
    const st = fs.statSync(abs);
    if (!st.isFile() || st.size > max) return null;
    return fs.readFileSync(abs, 'utf8');
  } catch {
    return null;
  }
}

function readJson(abs) {
  const t = readText(abs);
  if (t == null) return null;
  try {
    return JSON.parse(t);
  } catch {
    return null;
  }
}

// Every file in the repo (relative, POSIX), skipping build output and dependencies.
export function listRepoFiles(root) {
  const out = [];
  const stack = [''];
  while (stack.length && out.length < MAX_FILES) {
    const rel = stack.pop();
    let entries;
    try {
      entries = fs.readdirSync(path.join(root, rel), { withFileTypes: true });
    } catch {
      continue;
    }
    for (const e of entries) {
      const childRel = rel ? path.join(rel, e.name) : e.name;
      if (e.isDirectory()) {
        if (!SKIP_DIRS.has(e.name)) stack.push(childRel);
      } else if (e.isFile()) {
        out.push(toPosix(childRel));
        if (out.length >= MAX_FILES) break;
      }
    }
  }
  return out.sort();
}

// ---------------------------------------------------------------- detectors

const FRAMEWORKS = {
  next: 'next.js', react: 'react', vue: 'vue', nuxt: 'nuxt', '@angular/core': 'angular', svelte: 'svelte',
  '@sveltejs/kit': 'sveltekit', '@remix-run/node': 'remix', astro: 'astro', express: 'express',
  fastify: 'fastify', '@nestjs/core': 'nestjs', koa: 'koa', hono: 'hono',
};
const ORMS = {
  prisma: 'prisma', '@prisma/client': 'prisma', 'drizzle-orm': 'drizzle', typeorm: 'typeorm',
  sequelize: 'sequelize', mongoose: 'mongoose', knex: 'knex', '@mikro-orm/core': 'mikro-orm',
};
const DB_DRIVERS = {
  pg: 'postgresql', postgres: 'postgresql', '@supabase/supabase-js': 'postgresql (supabase)',
  mysql: 'mysql', mysql2: 'mysql', 'better-sqlite3': 'sqlite', sqlite3: 'sqlite', mongodb: 'mongodb',
  mongoose: 'mongodb',
};
const TEST_TOOLS = {
  '@playwright/test': 'playwright', playwright: 'playwright', vitest: 'vitest', jest: 'jest',
  cypress: 'cypress', mocha: 'mocha', '@testing-library/react': 'testing-library',
  '@testing-library/vue': 'testing-library', '@axe-core/playwright': 'axe (playwright)',
  'axe-core': 'axe', '@electric-sql/pglite': 'pglite', supertest: 'supertest', msw: 'msw',
  '@pact-foundation/pact': 'pact', k6: 'k6', newman: 'newman (postman)',
};

function packageInfo(root) {
  const pkg = readJson(path.join(root, 'package.json'));
  if (!pkg) return null;
  const deps = { ...(pkg.dependencies ?? {}), ...(pkg.devDependencies ?? {}) };
  const pick = (table) => [...new Set(Object.keys(deps).filter((d) => table[d]).map((d) => table[d]))];
  const versions = {};
  for (const d of ['next', 'react', 'vue', '@angular/core', 'express', '@playwright/test', 'vitest', 'jest', 'cypress', 'typescript', 'prisma']) {
    if (deps[d]) versions[d] = deps[d];
  }
  return {
    name: pkg.name ?? null,
    description: pkg.description ?? null,
    repository: typeof pkg.repository === 'string' ? pkg.repository : pkg.repository?.url ?? null,
    scripts: pkg.scripts ?? {},
    frameworks: pick(FRAMEWORKS),
    orms: pick(ORMS),
    dbDrivers: pick(DB_DRIVERS),
    testTools: pick(TEST_TOOLS),
    versions,
  };
}

function packageManager(files) {
  if (files.includes('pnpm-lock.yaml')) return 'pnpm';
  if (files.includes('yarn.lock')) return 'yarn';
  if (files.includes('bun.lockb') || files.includes('bun.lock')) return 'bun';
  if (files.includes('package-lock.json')) return 'npm';
  if (files.includes('package.json')) return 'npm';
  return null;
}

function languages(files) {
  const langs = new Set();
  if (files.includes('tsconfig.json') || files.some((f) => /\.tsx?$/.test(f))) langs.add('typescript');
  // Tool config files (eslint.config.mjs, .prettierrc.cjs) don't make a project a JavaScript project.
  const isToolConfig = (f) => /(^|\/)([^/]*\.config|\.[^/]+)\.[cm]?js$/.test(f);
  if (files.some((f) => /\.[cm]?jsx?$/.test(f) && !isToolConfig(f))) langs.add('javascript');
  if (files.some((f) => /(^|\/)(pyproject\.toml|requirements\.txt|setup\.py)$/.test(f))) langs.add('python');
  if (files.some((f) => /(^|\/)(pom\.xml|build\.gradle(\.kts)?)$/.test(f))) langs.add('java');
  if (files.some((f) => /\.csproj$/.test(f))) langs.add('csharp');
  if (files.includes('go.mod')) langs.add('go');
  return [...langs];
}

function gitRemote(root) {
  const cfg = readText(path.join(root, '.git', 'config'));
  if (!cfg) return null;
  const m = cfg.match(/\[remote "origin"\][^[]*?url\s*=\s*(\S+)/);
  if (!m) return null;
  // Strip any credentials embedded in the URL.
  return m[1].replace(/\/\/[^@/]+@/, '//');
}

// ---------------------------------------------------------------- testing

const CONFIG_RE = {
  playwright: /^playwright\.config\.(ts|js|mjs|cjs|mts)$/,
  vitest: /^vitest\.config\.(ts|js|mjs|cjs|mts)$/,
  jest: /^jest\.config\.(ts|js|mjs|cjs|json)$/,
  cypress: /^cypress\.config\.(ts|js|mjs|cjs)$/,
};

function stringOption(text, key) {
  const m = text.match(new RegExp(`\\b${key}\\s*:\\s*["'\`]([^"'\`]+)["'\`]`));
  return m ? m[1] : null;
}

function testing(root, files) {
  const configs = {};
  for (const [tool, re] of Object.entries(CONFIG_RE)) {
    const f = files.find((x) => re.test(x));
    if (!f) continue;
    const text = readText(path.join(root, f)) ?? '';
    const info = { config: f };
    if (tool === 'playwright') {
      info.testDir = stringOption(text, 'testDir');
      info.baseURL = stringOption(text, 'baseURL');
      info.projects = [...text.matchAll(/\bname\s*:\s*["']([\w-]+)["']/g)].map((m) => m[1]);
      info.reporters = [...new Set([...text.matchAll(/\[\s*["'](list|line|dot|html|json|junit|github|blob)["']/g)].map((m) => m[1]))];
    }
    if (tool === 'vitest') {
      info.projects = [...new Set([...text.matchAll(/\bname\s*:\s*["']([\w-]+)["']/g)].map((m) => m[1]))];
    }
    configs[tool] = info;
  }

  const testFiles = files.filter((f) => /\.(spec|test)\.[cm]?[jt]sx?$|(^|\/)test_[^/]+\.py$|_test\.py$|\.setup\.[jt]s$/.test(f));
  const byDir = {};
  for (const f of testFiles) {
    const dir = path.posix.dirname(f);
    byDir[dir] = (byDir[dir] ?? 0) + 1;
  }
  const testDirs = [...new Set(files
    .map((f) => f.split('/'))
    .filter((parts) => parts.length > 1 && /^(tests?|e2e|__tests__|spec|cypress|playwright)$/.test(parts[0]))
    .map((parts) => (parts.length > 2 ? `${parts[0]}/${parts[1]}` : parts[0])))].sort();

  // Patterns worth knowing about before writing new tests.
  const has = (re) => files.some((f) => re.test(f));
  const patterns = {
    page_objects: has(/(^|\/)(pages?|page-objects|pom)\/[^/]+\.[jt]s$/i) || has(/\.page\.[jt]s$/i),
    fixtures: has(/(^|\/)fixtures?(\/|\.[jt]s$)/i),
    auth_setup: has(/auth\.setup\.[jt]s$|global-setup\.[jt]s$/),
    helpers: has(/(^|\/)(helpers?|support|utils)\/[^/]+\.[jt]s$/),
  };

  return { configs, testFileCount: testFiles.length, testFilesByDir: byDir, testDirs, patterns };
}

// ---------------------------------------------------------------- API

const HTTP_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'];
const UNSAFE_RE = /(^|[/_-])(seed|reset|setup|migrat\w*|truncate|drop|wipe|purge|flush|nuke|danger\w*|debug|cleanup|clear|import|bulk|test-?data|fixtures?|cron|webhooks?)($|[/_-])/i;

function nextRoutePath(file) {
  // src/app/api/users/[id]/route.ts -> /api/users/[id]; route groups "(x)" are dropped.
  const parts = file.split('/');
  const appIdx = parts.lastIndexOf('app');
  const segs = parts.slice(appIdx + 1, -1).filter((s) => !/^\(.*\)$/.test(s) && !s.startsWith('@'));
  return '/' + segs.join('/');
}

function nextPagesPath(file) {
  const parts = file.split('/');
  const idx = parts.lastIndexOf('pages');
  const segs = parts.slice(idx + 1);
  segs[segs.length - 1] = segs[segs.length - 1].replace(/\.[cm]?[jt]sx?$/, '');
  if (segs[segs.length - 1] === 'index') segs.pop();
  return '/' + segs.join('/');
}

function routes(root, files) {
  const found = [];
  for (const f of files) {
    if (/(^|\/)app\/(.+\/)?route\.[cm]?[jt]s$/.test(f)) {
      const text = readText(path.join(root, f)) ?? '';
      const methods = HTTP_METHODS.filter((m) =>
        new RegExp(`export\\s+(async\\s+)?function\\s+${m}\\b|export\\s+const\\s+${m}\\b|export\\s*\\{[^}]*\\b${m}\\b`).test(text));
      found.push({ path: nextRoutePath(f), methods, file: f, style: 'next-app-router' });
    } else if (/(^|\/)pages\/api\/.+\.[cm]?[jt]sx?$/.test(f)) {
      found.push({ path: nextPagesPath(f), methods: ['ANY'], file: f, style: 'next-pages-router' });
    }
  }

  // Express / Fastify / Koa / Hono style: app.get('/x', ...) or router.post("/x", ...).
  if (found.length === 0) {
    for (const f of files.filter((x) => /\.[cm]?[jt]s$/.test(x) && !/\.(spec|test)\./.test(x))) {
      const text = readText(path.join(root, f), 256 * 1024);
      if (!text) continue;
      for (const m of text.matchAll(/\b(?:app|router|server|api|route)\.(get|post|put|patch|delete)\(\s*["'`](\/[^"'`]*)["'`]/g)) {
        found.push({ path: m[2], methods: [m[1].toUpperCase()], file: f, style: 'express-like' });
      }
    }
  }

  found.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  const unsafe = [];
  for (const r of found) {
    const hit = r.path.match(UNSAFE_RE);
    if (!hit) continue;
    for (const m of r.methods.length ? r.methods : ['ANY']) {
      if (m === 'GET' && !/seed|reset|wipe|purge|nuke|drop|truncate|migrat/i.test(r.path)) continue;
      unsafe.push({ endpoint: `${m} ${r.path}`, reason: `path contains "${hit[2]}"`, file: r.file });
    }
  }
  return { routes: found, unsafeCandidates: unsafe };
}

function apiSources(root, files) {
  const openapi = files.filter((f) => /(^|\/)(openapi|swagger)[^/]*\.(json|ya?ml)$/i.test(f));
  const postmanCollections = files.filter((f) => /\.postman_collection\.json$/i.test(f) || /(^|\/)postman\/collections\//i.test(f));
  const postmanEnvironments = files.filter((f) => /\.postman_environment\.json$/i.test(f));
  const collections = postmanCollections.map((f) => {
    const c = readJson(path.join(root, f));
    let requests = 0;
    const count = (items) => (items ?? []).forEach((it) => (it.item ? count(it.item) : requests++));
    if (c) count(c.item);
    return { file: f, name: c?.info?.name ?? null, requests };
  });
  return { openapi, postmanCollections: collections, postmanEnvironments };
}

// ---------------------------------------------------------------- database

function database(root, files, pkg) {
  const out = { engine: null, schemaSource: null, models: [], enums: [], migrations: null, notes: [] };
  const prisma = files.find((f) => /(^|\/)schema\.prisma$/.test(f));
  if (prisma) {
    const text = readText(path.join(root, prisma)) ?? '';
    out.schemaSource = prisma;
    const provider = text.match(/datasource\s+\w+\s*\{[^}]*provider\s*=\s*"(\w+)"/);
    if (provider) out.engine = provider[1] === 'postgres' ? 'postgresql' : provider[1];
    for (const m of text.matchAll(/^model\s+(\w+)\s*\{([\s\S]*?)^\}/gm)) {
      const fields = m[2].split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('//') && !l.startsWith('@@'));
      out.models.push({ name: m[1], fields: fields.length });
    }
    out.enums = [...text.matchAll(/^enum\s+(\w+)/gm)].map((m) => m[1]);
    const urlEnv = text.match(/url\s*=\s*env\("(\w+)"\)/);
    if (urlEnv) out.notes.push(`Prisma datasource reads ${urlEnv[1]}`);
  }
  const drizzle = files.find((f) => /^drizzle\.config\.[cm]?[jt]s$/.test(f));
  if (!out.schemaSource && drizzle) out.schemaSource = drizzle;
  const migrationDir = files.map((f) => f.match(/^(.*?(?:^|\/)migrations)\//)?.[1]).find(Boolean);
  if (migrationDir) out.migrations = migrationDir;
  if (files.some((f) => f.startsWith('supabase/'))) out.notes.push('supabase/ folder present (local Supabase stack)');
  if (!out.engine && pkg?.dbDrivers?.length) out.engine = pkg.dbDrivers[0];
  return out;
}

// ---------------------------------------------------------------- env, docs, CI

const SECRET_NAME_RE = /(SECRET|TOKEN|PASSWORD|PASSWD|PRIVATE|API_KEY|_KEY$|CREDENTIAL|DATABASE_URL|_DSN$|SERVICE_ROLE)/i;

function envVars(root, files) {
  const examples = files.filter((f) => /(^|\/)\.env\.(example|sample|template|dist)$|(^|\/)example\.env$/.test(f));
  const vars = new Map();
  for (const f of examples) {
    const text = readText(path.join(root, f)) ?? '';
    for (const line of text.split(/\r?\n/)) {
      const m = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=/);
      if (m && !vars.has(m[1])) vars.set(m[1], { name: m[1], secret: SECRET_NAME_RE.test(m[1]), from: f });
    }
  }
  // Real env files: report that they exist, never read them.
  const realEnvFiles = files.filter((f) => /(^|\/)\.env(\.[\w-]+)?$/.test(f) && !examples.includes(f));
  return { examples, vars: [...vars.values()], realEnvFilesPresent: realEnvFiles };
}

function docs(files) {
  const top = files.filter((f) => /^(README|CLAUDE|AGENTS|CONTRIBUTING|TESTING|ARCHITECTURE|PROJECT_SPEC|CLAUDE_CONTEXT|SPEC)[^/]*\.md$/i.test(f));
  const docsDir = files.filter((f) => /^docs?\/.+\.(md|mdx)$/i.test(f)).slice(0, 40);
  const agentInstructions = files.filter((f) => /(^|\/)(CLAUDE|AGENTS)\.md$/.test(f) && !f.includes('node_modules'));
  return { top, docsDir, agentInstructions };
}

function ci(files) {
  const workflows = files.filter((f) => /^\.github\/workflows\/.+\.ya?ml$/.test(f));
  const other = files.filter((f) => /^(\.gitlab-ci\.yml|azure-pipelines\.yml|Jenkinsfile|\.circleci\/config\.yml|bitbucket-pipelines\.yml)$/.test(f));
  return { workflows, other };
}

function hostingHints(files) {
  const hints = [];
  if (files.includes('vercel.json')) hints.push('vercel');
  if (files.includes('netlify.toml')) hints.push('netlify');
  if (files.some((f) => /^(Dockerfile|docker-compose\.ya?ml|compose\.ya?ml)$/.test(f))) hints.push('docker');
  if (files.includes('fly.toml')) hints.push('fly.io');
  if (files.includes('render.yaml')) hints.push('render');
  return hints;
}

// ---------------------------------------------------------------- entry

export function scanProject(root) {
  const abs = path.resolve(root);
  const files = listRepoFiles(abs);
  const pkg = packageInfo(abs);
  const test = testing(abs, files);
  const api = { ...routes(abs, files), ...apiSources(abs, files) };

  const suggestions = [];
  if (test.configs.playwright) suggestions.push('adapter: playwright-ts (Playwright config found)');
  else if (pkg?.testTools.includes('playwright')) suggestions.push('adapter: playwright-ts (Playwright is installed but has no config)');
  else suggestions.push('No Playwright setup found: the tooling advisor will propose one in G2.');
  if (api.openapi.length) suggestions.push(`api.source: openapi (${api.openapi[0]})`);
  else if (api.postmanCollections.length) suggestions.push(`api.source: postman (${api.postmanCollections[0].file}); routes can fill gaps`);
  else if (api.routes.length) suggestions.push('api.source: route-discovery');

  return {
    scannedAt: new Date().toISOString(),
    root: abs,
    fileCount: files.length,
    truncated: files.length >= MAX_FILES,
    project: {
      name: pkg?.name ?? path.basename(abs),
      description: pkg?.description ?? null,
      repo: gitRemote(abs) ?? pkg?.repository ?? null,
    },
    stack: {
      languages: languages(files),
      packageManager: packageManager(files),
      frameworks: pkg?.frameworks ?? [],
      orms: pkg?.orms ?? [],
      versions: pkg?.versions ?? {},
      hosting: hostingHints(files),
    },
    scripts: pkg?.scripts ?? {},
    testing: { tools: pkg?.testTools ?? [], ...test },
    api,
    database: database(abs, files, pkg),
    env: envVars(abs, files),
    docs: docs(files),
    ci: ci(files),
    suggestions,
  };
}
