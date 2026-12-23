#!/usr/bin/env node
// Commands on every docs page are copied from public files, never retyped. Every line of every
// fenced block must be a whole line of one of the page's `public:` sources (its front matter),
// compared trimmed, or a whole inline code span in one. A substring is not enough, so `}` or a
// shortened command does not pass, and a command that changes in docs/quickstart.md or
// docker-compose.yml fails the build until the page follows. Every `public:` source of every page
// must exist. A page whose sources are all `generated:` is a copy made by a script and is skipped.
//
//   node scripts/check-commands.mjs
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const SITE = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const REPO_ROOT = resolve(SITE, '..');
const DOCS = join(SITE, 'src/content/docs');

/** Pages whose commands are checked, relative to src/content/docs: all of them. */
const CHECKED = /\.mdx?$/;

/** The `sources` list of a page's front matter. */
export function sourcesOf(markdown) {
  const front = /^---\n([\s\S]*?)\n---/.exec(markdown)?.[1] ?? '';
  const line = /^sources:\s*\[(.*)\]\s*$/m.exec(front)?.[1] ?? '';
  return line.split(',').map((s) => s.trim().replace(/^["']|["']$/g, '')).filter(Boolean);
}

/** The lines of every fenced block, with the block's first line number. */
export function fencedLines(markdown) {
  const out = [];
  let fence = null;
  markdown.split('\n').forEach((line, i) => {
    const m = /^(\s*)(`{3,}|~{3,})/.exec(line);
    if (m && !fence) { fence = m[2]; return; }
    if (m && fence && line.trim().startsWith(fence)) { fence = null; return; }
    if (fence && line.trim()) out.push({ line: i + 1, text: line.trim() });
  });
  return out;
}

/**
 * The lines a source file vouches for: each trimmed line, the same without a leading list or
 * quote marker, and the text of each inline code span.
 */
export function sourceLines(text) {
  const out = new Set();
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    out.add(line);
    out.add(line.replace(/^(?:[-*+>]|\d+\.)\s+/, ''));
    for (const m of line.matchAll(/(`+)([^`]|[^`][\s\S]*?[^`])\1(?!`)/g)) out.add(m[2].trim());
  }
  return out;
}

/** Problems on one page: [{ line, problem }]. `read` returns a public file's text or null. */
export function checkPage(markdown, read, checkCommands = true) {
  const problems = [];
  const sources = sourcesOf(markdown).filter((s) => s.startsWith('public:')).map((s) => s.slice('public:'.length));
  const texts = [];
  for (const s of sources) {
    const t = read(s);
    if (t === null) problems.push({ line: 1, problem: `source public:${s} does not exist` });
    // A Hebrew page lists its English page as a source; commands come from the files, not it.
    else if (!s.startsWith('docs-site/')) texts.push(sourceLines(t));
  }
  // A generated page (the SDK's README, the changelog) is its source copied whole: nothing to check.
  const all = sourcesOf(markdown);
  if (!checkCommands || (all.length > 0 && all.every((s) => s.startsWith('generated:')))) return problems;
  for (const { line, text } of fencedLines(markdown)) {
    if (!texts.some((t) => t.has(text))) {
      problems.push({ line, problem: `"${text}" is in no public source of this page (${sources.join(', ') || 'none'})` });
    }
  }
  return problems;
}

function main() {
  const files = [];
  const walk = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (/\.mdx?$/.test(e.name)) files.push(p);
    }
  };
  walk(DOCS);
  const read = (p) => {
    const f = join(REPO_ROOT, p);
    return existsSync(f) ? readFileSync(f, 'utf8') : null;
  };
  let failed = 0;
  let checked = 0;
  for (const f of files.sort()) {
    const rel = relative(DOCS, f).split('\\').join('/');
    const commands = CHECKED.test(rel);
    if (commands) checked++;
    for (const p of checkPage(readFileSync(f, 'utf8'), read, commands)) {
      console.log(`${relative(REPO_ROOT, f)}:${p.line}: ${p.problem}`);
      failed++;
    }
  }
  console.log(`check-commands: ${checked} pages checked for commands, ${files.length} for sources, ${failed} problem(s)`);
  process.exit(failed ? 1 : 0);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
