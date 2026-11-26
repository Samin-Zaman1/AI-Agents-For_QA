#!/usr/bin/env node
// QA plugin CLI, used by skills and agents. It deliberately has no approve/reject
// command: humans record decisions by typing /qa:approve or /qa:reject.
//
//   node qa.mjs init                  create .qa/ in the current project
//   node qa.mjs status [feature]      show gate status
//   node qa.mjs start <feature>       create or switch the active feature workspace
//   node qa.mjs current               print the active feature
//   node qa.mjs files <stage> [feature]   list the files a stage covers
//   node qa.mjs ready <stage> [feature]   is the stage open for work? lists files to read first
//   node qa.mjs scan [dir]            read-only repo scan for onboarding (JSON)
//   node qa.mjs trace [feature] [--markdown]   check AC/RISK → test case coverage
//   node qa.mjs check-profile         check .qa/profile.yaml and .qa/knowledge/

import { makeContext, initQa, formatStatus, startFeature, currentFeature, stageStatus, listFeatures, stageReadiness } from '../lib/state.mjs';
import { STAGE_IDS, getStage } from '../lib/pipeline.mjs';
import { scanProject } from '../lib/scan.mjs';
import { checkProfile, formatCheck } from '../lib/profile-check.mjs';
import { traceFeature, formatTrace, traceMarkdown } from '../lib/trace.mjs';

const projectDir = process.env.CLAUDE_PROJECT_DIR || process.cwd();
const [cmd, ...args] = process.argv.slice(2);

function need() {
  const ctx = makeContext(projectDir);
  if (!ctx) {
    console.error(`No .qa/ folder in ${projectDir}. Run /qa:onboard first.`);
    process.exit(1);
  }
  return ctx;
}

try {
  switch (cmd) {
    case 'init': {
      const ctx = initQa(projectDir);
      console.log(`QA workspace ready at ${ctx.qaRoot}`);
      break;
    }
    case 'status':
      console.log(formatStatus(need(), args[0]));
      break;
    case 'start': {
      const ctx = need();
      if (!args[0]) throw new Error('Usage: qa.mjs start <feature>');
      const dir = startFeature(ctx, args[0]);
      console.log(`Active feature: ${args[0]}\nWorkspace: ${dir}\n`);
      console.log(formatStatus(ctx, args[0]));
      break;
    }
    case 'current': {
      const ctx = need();
      console.log(currentFeature(ctx) ?? '(none)');
      const all = listFeatures(ctx);
      if (all.length) console.log(`All features: ${all.join(', ')}`);
      break;
    }
    case 'files': {
      const ctx = need();
      const stage = getStage(args[0]);
      if (!stage) throw new Error(`Unknown stage. Stages: ${STAGE_IDS.join(', ')}`);
      const st = stageStatus(ctx, stage.id, stage.scope === 'feature' ? args[1] || currentFeature(ctx) : null);
      console.log(`${stage.gate} ${stage.id}: ${st.status}`);
      for (const f of st.files) console.log(`  ${f.exists ? '' : '(missing) '}${f.key}`);
      break;
    }
    case 'ready': {
      const ctx = need();
      if (!getStage(args[0])) throw new Error(`Usage: qa.mjs ready <stage> [feature]. Stages: ${STAGE_IDS.join(', ')}`);
      const r = stageReadiness(ctx, args[0], args[1]);
      console.log(r.ready ? `READY: ${args[0]}${r.feature ? ` (${r.feature})` : ''} can be worked on (currently ${r.status}).` : `NOT READY: ${r.reason}`);
      if (r.read.length) console.log(['Read first:', ...r.read.map((f) => `  ${f}`)].join('\n'));
      if (!r.ready) process.exitCode = 3;
      break;
    }
    case 'scan':
      console.log(JSON.stringify(scanProject(args[0] || projectDir), null, 2));
      break;
    case 'trace': {
      const ctx = need();
      const md = args.includes('--markdown');
      const feature = args.find((a) => !a.startsWith('--')) || currentFeature(ctx);
      if (!feature) throw new Error('No active feature. Usage: qa.mjs trace [feature] [--markdown]');
      const t = traceFeature(ctx, feature);
      console.log(md ? traceMarkdown(t) : formatTrace(t));
      if (!md && t.errors.length) process.exitCode = 2;
      break;
    }
    case 'check-profile': {
      const result = checkProfile(need());
      console.log(formatCheck(result));
      if (result.errors.length) process.exitCode = 2;
      break;
    }
    default:
      console.log('Usage: qa.mjs <init|status|start|current|files|ready|scan|check-profile|trace> [...]');
      process.exit(cmd ? 1 : 0);
  }
} catch (err) {
  console.error(err.message);
  process.exit(1);
}
