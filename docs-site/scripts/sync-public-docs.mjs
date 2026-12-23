#!/usr/bin/env node
// Copies the public plugin guides from ../docs, and each official plugin's README, into the docs
// site before a build, so each guide has one source: docs/plugins/authoring.md becomes
// plugins/writing, docs/plugins/review.md becomes plugins/review, plugins/ibkr/README.md becomes
// plugins/ibkr. The copies are gitignored. Each gets front matter from its first
// heading; a link to another synced guide or a Getting started page becomes a site link, and a
// link to any other file in the repository becomes its GitHub URL.
//
//   node scripts/sync-public-docs.mjs
import { mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, posix, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const SITE = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const REPO_ROOT = resolve(SITE, '..');
const BLOB = 'https://github.com/nisan-tagar/goaldy/blob/main/';
const TREE = 'https://github.com/nisan-tagar/goaldy/tree/main/';
const EDIT = 'https://github.com/nisan-tagar/goaldy/edit/main/';
const BASE = '/goaldy/docs/';

/**
 * Synced guides: repository path, page path under src/content/docs, sidebar order, and for a
 * plugin's README a line that comes before it, saying where else it is shown.
 */
export const SYNCED = [
  {
    source: 'plugins/ibkr/README.md',
    page: 'plugins/ibkr.md',
    order: 2,
    description: 'The Interactive Brokers plugin: what it syncs, how to set it up, what it leaves out.',
    intro:
      "An official plugin, reviewed and released in this repository. This is its own guide, the one Goaldy shows on the plugin's Details tab in Settings › Plugins. It runs in [the plugin host](/goaldy/docs/getting-started/plugin-host/) and needs no browser layer.",
  },
  { source: 'docs/plugins/authoring.md', page: 'plugins/writing.md', order: 6 },
  { source: 'docs/plugins/review.md', page: 'plugins/review.md', order: 7 },
];

/** Public guides that are not copied but have a page of their own; a fragment can name a page. */
const MAPPED = {
  'docs/quickstart.md': { '': 'getting-started/install/' },
  'docs/plugins/install.md': {
    '': 'plugins/',
    'a-plugin-that-needs-a-browser': 'getting-started/browser-layer/',
    'switch-it-on': 'getting-started/plugin-host/',
    limits: 'getting-started/plugin-host/',
    'switch-it-off': 'getting-started/plugin-host/',
  },
};

/** Link text for a site page, used where the guide's text is a bare file name. */
const LABELS = {
  [`${BASE}plugins/writing/`]: 'Writing a plugin',
  [`${BASE}plugins/review/`]: 'Reviewing a plugin',
  [`${BASE}plugins/`]: 'Plugins',
  [`${BASE}getting-started/install/`]: 'Install',
  [`${BASE}getting-started/plugin-host/`]: 'the plugin host',
  [`${BASE}getting-started/browser-layer/`]: 'the browser layer',
};

/** Where a link in `fromRepoPath` should point on the site, or null to leave it as it is. */
export function rewriteHref(href, fromRepoPath, exists = (p) => statSync(join(REPO_ROOT, p), { throwIfNoEntry: false })) {
  if (/^([a-z]+:|#|\/)/i.test(href)) return null;
  const [path, fragment = ''] = href.split('#');
  const target = posix.normalize(posix.join(posix.dirname(fromRepoPath), path));
  if (target.startsWith('..')) return null;
  const synced = SYNCED.find((s) => s.source === target);
  if (synced) return BASE + synced.page.replace(/\.md$/, '/') + (fragment ? `#${fragment}` : '');
  const mapped = MAPPED[target];
  // The page is written by hand, so its headings differ: an unmapped fragment is dropped.
  if (mapped) return BASE + (mapped[fragment] ?? mapped['']);
  const stat = exists(target);
  if (!stat) throw new Error(`${fromRepoPath}: the link ${href} names ${target}, which does not exist`);
  return (stat.isDirectory() ? TREE : BLOB) + target + (fragment ? `#${fragment}` : '');
}

/** The page's markdown: front matter from the first heading, the heading removed, links rewritten. */
export function toPage(markdown, { source, order, description, intro }, rewrite = (h) => rewriteHref(h, source)) {
  const lines = markdown.split('\n');
  const first = lines.findIndex((l) => /^# /.test(l));
  if (first < 0) throw new Error(`${source}: no first heading to take the title from`);
  const title = lines[first].slice(2).trim();
  const body = lines.slice(first + 1).join('\n').replace(/^\n+/, '');
  let inFence = false;
  const rewritten = body.split('\n').map((line) => {
    if (/^\s*```/.test(line)) inFence = !inFence;
    if (inFence) return line;
    // An inline code span is code: a link written inside one, as an example, is left as it is.
    return line.split(/(`+[^`]*`+)/).map((part) => (part.startsWith('`') ? part : part.replace(/\[([^\]]*)\]\(([^)\s]+)\)/g, (all, text, href) => {
      const to = rewrite(href);
      if (to === null) return all;
      // A bare file name as link text ("review.md") reads as the page it now is.
      const label = /^[\w-]+\.md$/.test(text) ? (LABELS[to.split('#')[0]] ?? text) : text;
      return `[${label}](${to})`;
    }))).join('');
  }).join('\n');
  const front = [
    '---',
    `title: ${JSON.stringify(title)}`,
    ...(description ? [`description: ${JSON.stringify(description)}`] : []),
    `sidebar: { order: ${order} }`,
    `sources: [public:${source}]`,
    `editUrl: ${EDIT}${source}`,
    '---',
    '',
    `<!-- Copied from ${source} by scripts/sync-public-docs.mjs. Edit that file, not this one. -->`,
    '',
    ...(intro ? [intro, '', ''] : []),
  ].join('\n');
  return front + rewritten;
}

function main() {
  for (const s of SYNCED) {
    const md = readFileSync(join(REPO_ROOT, s.source), 'utf8');
    const page = toPage(md, s);
    const out = join(SITE, 'src/content/docs', s.page);
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, page);
    console.log(`synced ${s.source} -> ${relative(SITE, out)}`);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
