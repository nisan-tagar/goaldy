#!/usr/bin/env node
// Writes the two pages the docs site generates before a build (both gitignored):
//
// - plugins/sdk.md from the README of the installed @goaldy/sdk, the exact-pinned devDependency
//   whose openapi.json the API reference is built from.
// - resources/changelog.md from the public repository's app releases (tags v<semver>; a plugin's
//   release, <id>-<version>, is left out), newest first. The releases come from the JSON file
//   named by GOALDY_RELEASES_JSON, the list pages.yml and docs-site.yml fetch with `gh api`
//   (objects with tag_name, published_at, body). Without it the page says where the releases are.
//
//   node scripts/generate-pages.mjs
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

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
 * One release's notes for the page: headings one level down, and the generated list of changes
 * kept as plain lines. Its "by @author in #N" is dropped: the numbers are the app repository's,
 * not this one's, and would link to the wrong place here. The release commit itself is left out.
 */
export function releaseNotes(body) {
  return (body ?? '')
    .replace(/\r\n/g, '\n')
    .split('\n')
    .filter((l) => !/^\*\*Full Changelog\*\*/.test(l) && !/^[*-] chore\(release\)/.test(l))
    .map((l) => l.replace(/^(#{1,5}) /, '#$1 ').replace(/^(#{2,6}) What's Changed\s*$/, '$1 Changes'))
    .map((l) => l.replace(/ by @[\w-]+(\[bot\])? in (#\d+|https:\/\/\S+)\s*$/, ''))
    .join('\n')
    .trim();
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
    out.push(`## ${r.tag_name}`, '', `Released ${date}. [Release page](${RELEASES}/tag/${r.tag_name}).`, '', releaseNotes(r.body), '');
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

  const path = process.env.GOALDY_RELEASES_JSON;
  let releases = null;
  if (path && existsSync(path)) releases = JSON.parse(readFileSync(path, 'utf8'));
  else console.log('generate-pages: GOALDY_RELEASES_JSON not set or missing; the changelog points at Releases');
  write('resources/changelog.md', changelogPage(releases));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
