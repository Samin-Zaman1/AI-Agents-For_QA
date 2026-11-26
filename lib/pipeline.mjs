// The QA pipeline: stages, the files each stage produces, and which approved stage
// must come before it. Every gate check and status report is driven by this table.
//
// `scope: 'project'` outputs live in `.qa/`.
// `scope: 'feature'` outputs live in `.qa/workspace/<feature>/`.
// Patterns: "name.md" is an exact file; "dir/**" is everything under the dir.
// A Markdown output can also list repo files in its front matter (`files:`);
// those files are hashed into the approval too (e.g. test code for `automation`).

export const STAGES = [
  {
    id: 'profile',
    gate: 'G0',
    title: 'Project profile',
    scope: 'project',
    outputs: ['profile.yaml', 'knowledge/**'],
    requires: null,
    agent: 'onboarding',
    command: '/qa:onboard',
  },
  {
    id: 'requirements',
    gate: 'G1',
    title: 'Requirements analysis',
    scope: 'feature',
    outputs: ['requirements.md', 'sources/**'],   // sources/: snapshots of the Jira issue or docs used
    requires: 'profile',
    agent: 'requirements-analyst',
    command: '/qa:start',
  },
  {
    id: 'plan',
    gate: 'G2',
    title: 'Test strategy & plan',
    scope: 'feature',
    outputs: ['test-plan.md', 'decisions.md'],
    requires: 'requirements',
    agent: 'test-strategist',
    command: '/qa:plan',
  },
  {
    id: 'design',
    gate: 'G3',
    title: 'Test cases & data',
    scope: 'feature',
    outputs: ['cases/**', 'traceability.md', 'data/**'],
    requires: 'plan',
    agent: 'test-designer',
    command: '/qa:design',
  },
  {
    id: 'automation',
    gate: 'G4',
    title: 'Test automation (code review)',
    scope: 'feature',
    outputs: ['automation.md'],
    requires: 'design',
    agent: 'api-tester / ui-tester / db-validator',
    command: '/qa:automate-api, /qa:automate-ui, /qa:validate-db',
  },
  {
    id: 'execution',
    gate: 'G5',
    title: 'Execution & triage',
    scope: 'feature',
    outputs: ['results/**'],
    requires: 'automation',
    agent: 'executor-triage',
    command: '/qa:run',
  },
  {
    id: 'bugs',
    gate: 'G6',
    title: 'Bug reports',
    scope: 'feature',
    outputs: ['bugs/**'],
    requires: 'execution',
    agent: 'bug-reporter',
    command: '/qa:run',
  },
  {
    id: 'report',
    gate: 'G7',
    title: 'Release readiness report',
    scope: 'feature',
    outputs: ['report.md'],
    requires: 'execution',
    agent: 'qa-reporter',
    command: '/qa:report',
  },
];

export const STAGE_IDS = STAGES.map((s) => s.id);

export function getStage(id) {
  return STAGES.find((s) => s.id === id) ?? null;
}

export function matchesOutput(relPath, pattern) {
  if (pattern.endsWith('/**')) {
    const prefix = pattern.slice(0, -3);
    return relPath === prefix || relPath.startsWith(prefix + '/');
  }
  return relPath === pattern;
}

export function stageForOutput(scope, relPath) {
  return STAGES.find((s) => s.scope === scope && s.outputs.some((p) => matchesOutput(relPath, p))) ?? null;
}
