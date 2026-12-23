#!/usr/bin/env node
// Writes what the docs site generates before a build (all gitignored):
//
// - plugins/sdk.md from the README of the installed @goaldy/sdk, the exact-pinned devDependency
//   whose openapi.json the API reference is built from.
// - resources/changelog.md from the public repository's app releases (tags v<semver>; a plugin's
//   release, <id>-<version>, is left out), newest first. The releases come from the JSON file
//   named by GOALDY_RELEASES_JSON, the list pages.yml and docs-site.yml fetch with `gh api`
//   (objects with tag_name, published_at, body). Without it the page says where the releases are.
// - src/generated/openapi.json, the SDK's OpenAPI document with the rules of scrub-openapi.mjs
//   applied: what the API reference and /openapi.json are built from.
//
//   node scripts/generate-pages.mjs
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { publishable } from './scrub-openapi.mjs';

const SITE = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const RELEASES = 'https://github.com/nisan-tagar/goaldy/releases';

/** The SDK page: the README as published, its first heading replaced by front matter. */
export function sdkPage(readme, version) {
  const body = readme.replace(/^# .*\n+/, '');
  return [
    '---',
    'title: The SDK',
    `description: The README of @goaldy/sdk ${version}, as published on npm.`,
    'sidebar: { order: 8 }',
    `sources: [generated:@goaldy/sdk@${version}]`,
    'editUrl: false',
    '---',
    '',
    '<!-- Generated from the README of @goaldy/sdk by scripts/generate-pages.mjs. -->',
    '',
    `The README of [\`@goaldy/sdk\`](https://www.npmjs.com/package/@goaldy/sdk/v/${version}) ${version}, as published on npm.`,
    '',
    body,
  ].join('\n');
}

const SEMVER = /^v(\d+)\.(\d+)\.(\d+)$/;

/** App releases only, newest version first. */
export function appReleases(releases) {
  return releases
    .filter((r) => SEMVER.test(r.tag_name ?? '') && !r.draft && !r.prerelease)
    .map((r) => ({ ...r, v: SEMVER.exec(r.tag_name).slice(1).map(Number) }))
    .sort((a, b) => b.v[0] - a.v[0] || b.v[1] - a.v[1] || b.v[2] - a.v[2]);
}

/**
 * One release's notes for the page: headings one level down, without the list GitHub generates
 * ("What's Changed", up to the next heading of its level or above) and its "Full Changelog" line.
 * That list names the app repository's own pull requests, titles and numbers alike: they are not
 * this repository's, and the written notes above them say what a household needs.
 */
export function releaseNotes(body) {
  const out = [];
  let skipping = 0;
  for (const l of (body ?? '').replace(/\r\n/g, '\n').split('\n')) {
    const heading = /^(#{1,6}) /.exec(l);
    if (skipping && heading && heading[1].length <= skipping) skipping = 0;
    if (!skipping && heading && /^#{1,6} What's Changed\s*$/.test(l)) { skipping = heading[1].length; continue; }
    // A generated line outside that list ("… by @someone in #12") is dropped the same way.
    if (skipping || /^\*\*Full Changelog\*\*/.test(l) || / by @[\w-]+(\[bot\])? in (#\d+|https:\/\/\S+)\s*$/.test(l)) continue;
    out.push(l.replace(/^(#{1,5}) /, '#$1 '));
  }
  return out.join('\n').trim();
}

export function changelogPage(releases) {
  const front = [
    '---',
    'title: Changelog',
    'description: Each app release, newest first.',
    'sidebar: { order: 1 }',
    'sources: [generated:releases]',
    'editUrl: false',
    '---',
    '',
    '<!-- Generated from the repository\'s releases by scripts/generate-pages.mjs. -->',
    '',
  ];
  if (releases === null) {
    return [...front, `The changelog is built from the releases when the site is deployed. Until then, every release is on [Releases](${RELEASES}).`, ''].join('\n');
  }
  const app = appReleases(releases);
  const out = [...front, `Every app release, newest first, from [Releases](${RELEASES}). Plugins have releases of their own there, under their own tags.`, ''];
  for (const r of app) {
    const date = (r.published_at ?? '').slice(0, 10);
    const notes = releaseNotes(r.body);
    out.push(`## ${r.tag_name}`, '', `Released ${date}. [Release page](${RELEASES}/tag/${r.tag_name}).`, '');
    if (notes) out.push(notes, '');
  }
  return out.join('\n');
}

function write(page, text) {
  const out = join(SITE, 'src/content/docs', page);
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, text);
  console.log(`generated ${page}`);
}

function main() {
  const require = createRequire(import.meta.url);
  // The package exports no package.json; its root is the folder above dist/openapi.json.
  const root = resolve(dirname(require.resolve('@goaldy/sdk/openapi.json')), '..');
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  const readme = readFileSync(join(root, 'README.md'), 'utf8');
  write('plugins/sdk.md', sdkPage(readme, pkg.version));

  const api = JSON.parse(readFileSync(require.resolve('@goaldy/sdk/openapi.json'), 'utf8'));
  const { doc, changes, unused } = publishable(api);
  const out = join(SITE, 'src/generated/openapi.json');
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, `${JSON.stringify(doc, null, 2)}\n`);
  console.log(`generated src/generated/openapi.json (${changes.length} description(s) rewritten)`);
  for (const r of unused) console.log(`scrub-openapi: the rule for "${r.find}" found nothing: it can go`);

  const path = process.env.GOALDY_RELEASES_JSON;
  let releases = null;
  if (path && existsSync(path)) releases = JSON.parse(readFileSync(path, 'utf8'));
  else console.log('generate-pages: GOALDY_RELEASES_JSON not set or missing; the changelog points at Releases');
  write('resources/changelog.md', changelogPage(releases));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
