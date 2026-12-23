#!/usr/bin/env node
// Checks every link inside the site: each href and src in every HTML file under <dir> that points
// into the site (a relative link, a root path, or the site's own https address) must name a file
// in <dir>, and a #fragment must name an id on the target page. Links elsewhere are not fetched.
//
//   node scripts/check-links.mjs <dir> [--base /goaldy/] [--origin https://nisan-tagar.github.io]
//
// <dir> is served at --base: the assembled Pages folder at /goaldy/, or the docs build alone at
// /goaldy/docs/ (then links to the landing page are outside it and reported as such).
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Every href and src in an HTML document, comments removed. */
export function linksIn(html) {
  const out = [];
  const text = html.replace(/<!--[\s\S]*?-->/g, '');
  for (const m of text.matchAll(/\s(?:href|src)\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)) out.push(m[1] ?? m[2]);
  return out;
}

/** Every id and anchor name in an HTML document. */
export function idsIn(html) {
  const ids = new Set();
  for (const m of html.matchAll(/\s(?:id|name)\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)) ids.add(m[1] ?? m[2]);
  return ids;
}

const decode = (s) => { try { return decodeURIComponent(s); } catch { return s; } };
const unescape = (s) => s.replace(/&amp;/g, '&').replace(/&#x27;|&#39;/g, "'").replace(/&quot;/g, '"');

/**
 * The problems in a folder of HTML: [{ page, link, problem }]. `base` is the URL path the folder
 * is served at, with a trailing slash; `origin` the site's own scheme and host.
 */
export function checkSite(dir, { base = '/goaldy/', origin = 'https://nisan-tagar.github.io' } = {}) {
  const root = resolve(dir);
  const pages = [];
  const walk = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      if (e.isDirectory()) walk(p);
      // A 404 page's canonical and language links name its own URL, which is never a file.
      else if (e.name.endsWith('.html') && e.name !== '404.html') pages.push(p);
    }
  };
  walk(root);

  const idCache = new Map();
  const ids = (file) => {
    if (!idCache.has(file)) idCache.set(file, idsIn(readFileSync(file, 'utf8')));
    return idCache.get(file);
  };
  /** The file a site path names, or null. */
  const fileFor = (path) => {
    const rel = path.slice(base.length);
    const p = join(root, rel);
    if (path.endsWith('/')) return existsSync(join(p, 'index.html')) ? join(p, 'index.html') : null;
    if (existsSync(p) && statSync(p).isFile()) return p;
    if (existsSync(join(p, 'index.html'))) return join(p, 'index.html');
    return null;
  };

  const problems = [];
  for (const page of pages) {
    const html = readFileSync(page, 'utf8');
    const relPage = relative(root, page).split('\\').join('/');
    const pageUrl = new URL(base + relPage.replace(/(^|\/)index\.html$/, '$1'), origin);
    for (const raw of linksIn(html)) {
      const link = unescape(raw.trim());
      if (!link || /^(mailto|tel|javascript|data|blob):/i.test(link)) continue;
      let url;
      try { url = new URL(link, pageUrl); } catch { problems.push({ page: relPage, link, problem: 'not a URL' }); continue; }
      if (url.origin !== origin) continue;
      const path = decode(url.pathname);
      if (!path.startsWith(base)) {
        problems.push({ page: relPage, link, problem: `outside ${base}` });
        continue;
      }
      const file = fileFor(path);
      if (!file) { problems.push({ page: relPage, link, problem: 'no such page or file' }); continue; }
      const fragment = decode(url.hash.slice(1));
      if (fragment && file.endsWith('.html') && !ids(file).has(fragment)) {
        problems.push({ page: relPage, link, problem: `no #${fragment} on ${relative(root, file)}` });
      }
    }
  }
  return { pages: pages.length, problems };
}

function main() {
  const args = process.argv.slice(2);
  const opt = (name, fallback) => {
    const i = args.indexOf(name);
    if (i < 0) return fallback;
    const v = args[i + 1];
    args.splice(i, 2);
    return v;
  };
  const base = opt('--base', '/goaldy/');
  const origin = opt('--origin', 'https://nisan-tagar.github.io');
  const dir = args[0];
  if (!dir) {
    process.stderr.write('Usage: check-links.mjs <dir> [--base /goaldy/] [--origin https://host]\n');
    process.exit(2);
  }
  const { pages, problems } = checkSite(dir, { base: base.endsWith('/') ? base : `${base}/`, origin });
  for (const p of problems) console.log(`${p.page}: ${p.link}: ${p.problem}`);
  console.log(`check-links: ${pages} pages, ${problems.length} broken link(s)`);
  process.exit(problems.length ? 1 : 0);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
