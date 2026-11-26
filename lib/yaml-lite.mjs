// Minimal YAML subset parser, so the plugin has no dependencies and needs no build step.
// Supports: nested maps, lists of scalars, lists of maps, quoted strings,
// inline [a, b] lists, empty {} / [], booleans, null, numbers, and # comments.
// Not supported: anchors, multi-line strings (| >), flow maps with content, tabs.

export function parseYaml(text) {
  const lines = [];
  for (const raw of String(text).split(/\r?\n/)) {
    if (/^\s*---\s*$/.test(raw) || /^\s*\.\.\.\s*$/.test(raw)) continue;
    const stripped = stripComment(raw);
    if (!stripped.trim()) continue;
    if (/^\s*\t/.test(stripped)) throw new Error(`YAML: tabs are not allowed for indentation: "${raw}"`);
    lines.push({ indent: stripped.match(/^ */)[0].length, text: stripped.trim() });
  }
  let i = 0;

  const isListItem = (t) => t === '-' || t.startsWith('- ');

  function parseBlock() {
    if (i >= lines.length) return null;
    return isListItem(lines[i].text) ? parseList(lines[i].indent) : parseMap(lines[i].indent);
  }

  function parseMap(indent) {
    const obj = {};
    while (i < lines.length && lines[i].indent === indent && !isListItem(lines[i].text)) {
      const kv = splitKey(lines[i].text);
      if (!kv) throw new Error(`YAML: expected "key: value", got "${lines[i].text}"`);
      i++;
      if (kv.rest === '') {
        const next = lines[i];
        const nested = next && (next.indent > indent || (next.indent === indent && isListItem(next.text)));
        obj[kv.key] = nested ? parseBlock() : null;
      } else {
        obj[kv.key] = parseScalar(kv.rest);
      }
    }
    if (i < lines.length && lines[i].indent > indent) {
      throw new Error(`YAML: unexpected indentation at "${lines[i].text}"`);
    }
    return obj;
  }

  function parseList(indent) {
    const arr = [];
    while (i < lines.length && lines[i].indent === indent && isListItem(lines[i].text)) {
      const after = lines[i].text.replace(/^-\s*/, '');
      if (after === '') {
        i++;
        arr.push(i < lines.length && lines[i].indent > indent ? parseBlock() : null);
      } else if (splitKey(after)) {
        // "- key: value" starts a map whose keys line up with "key".
        const contentIndent = indent + (lines[i].text.length - after.length);
        lines[i] = { indent: contentIndent, text: after };
        arr.push(parseMap(contentIndent));
      } else {
        arr.push(parseScalar(after));
        i++;
      }
    }
    return arr;
  }

  const result = parseBlock();
  if (i < lines.length) throw new Error(`YAML: could not parse line "${lines[i].text}"`);
  return result ?? {};
}

const KEY_RE = /^("(?:[^"\\]|\\.)*"|'(?:[^']|'')*'|[^\s"'#\-[{][^:]*?|-[^\s:][^:]*?):(?:\s+(.*))?$/;

function splitKey(text) {
  const m = text.match(KEY_RE);
  if (!m) return null;
  return { key: String(parseScalar(m[1].trim())), rest: (m[2] ?? '').trim() };
}

function stripComment(line) {
  let quote = null;
  for (let j = 0; j < line.length; j++) {
    const c = line[j];
    if (quote) {
      if (c === '\\' && quote === '"') j++;
      else if (c === quote) quote = null;
    } else if (c === '"' || c === "'") {
      quote = c;
    } else if (c === '#' && (j === 0 || /\s/.test(line[j - 1]))) {
      return line.slice(0, j).trimEnd();
    }
  }
  return line.trimEnd();
}

function splitInlineList(body) {
  const parts = [];
  let cur = '';
  let quote = null;
  for (const c of body) {
    if (quote) {
      if (c === quote) quote = null;
      cur += c;
    } else if (c === '"' || c === "'") {
      quote = c;
      cur += c;
    } else if (c === ',') {
      parts.push(cur);
      cur = '';
    } else {
      cur += c;
    }
  }
  if (cur.trim() !== '') parts.push(cur);
  return parts.map((p) => p.trim());
}

export function parseScalar(s) {
  s = s.trim();
  if (s.startsWith('"') && s.endsWith('"') && s.length >= 2) return JSON.parse(s);
  if (s.startsWith("'") && s.endsWith("'") && s.length >= 2) return s.slice(1, -1).replace(/''/g, "'");
  if (s === '[]') return [];
  if (s === '{}') return {};
  if (s.startsWith('[') && s.endsWith(']')) return splitInlineList(s.slice(1, -1)).map(parseScalar);
  if (s === 'true') return true;
  if (s === 'false') return false;
  if (s === 'null' || s === '~') return null;
  if (/^-?\d+(\.\d+)?$/.test(s)) return Number(s);
  return s;
}

// Front matter: a YAML block between leading "---" lines in a Markdown file.
export function parseFrontMatter(markdown) {
  const m = String(markdown).match(/^﻿?---\r?\n([\s\S]*?)\r?\n---\s*(?:\r?\n|$)/);
  if (!m) return {};
  try {
    const data = parseYaml(m[1]);
    return data && typeof data === 'object' && !Array.isArray(data) ? data : {};
  } catch {
    return {};
  }
}
