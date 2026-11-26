// Parses what a human typed after /qa:approve or /qa:reject.

export const COMMAND_RE = /^\/qa:(approve|reject)(?:\s+([\s\S]*))?$/;

export function parseApprovalPrompt(prompt) {
  const m = String(prompt ?? '').trim().match(COMMAND_RE);
  if (!m) return null;
  const tokens = (m[2] ?? '').trim().split(/\s+/).filter(Boolean);
  let feature = null;
  const rest = [];
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t === '--feature') feature = tokens[++i] ?? null;
    else if (t.startsWith('--feature=')) feature = t.slice('--feature='.length);
    else rest.push(t);
  }
  const stageId = (rest.shift() ?? '').toLowerCase();
  const note = rest.join(' ').replace(/^["']([\s\S]*)["']$/, '$1').trim();
  return { action: m[1], stageId, feature, note };
}
