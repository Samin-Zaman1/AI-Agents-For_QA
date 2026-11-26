import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { initQa } from '../lib/state.mjs';

// A throwaway project with an empty .qa/ folder.
export function tempProject() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qa-plugin-test-'));
  const ctx = initQa(dir);
  const write = (rel, content = 'x\n') => {
    const abs = path.join(dir, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, content);
    return abs;
  };
  const abs = (rel) => path.join(dir, rel);
  const cleanup = () => fs.rmSync(dir, { recursive: true, force: true });
  return { dir, ctx, write, abs, cleanup };
}

export const PROFILE = `project:
  name: demo
automation:
  adapter: playwright-ts
  test_paths: [tests/e2e]
`;
