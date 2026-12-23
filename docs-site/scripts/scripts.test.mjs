// node --test docs-site/scripts/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { rewriteHref, toPage } from './sync-public-docs.mjs';
import { checkPage, fencedLines, sourceLines, sourcesOf } from './check-commands.mjs';
import { appReleases, changelogPage, releaseNotes, sdkPage } from './generate-pages.mjs';
import { findForbidden, publishable, scrub, RULES } from './scrub-openapi.mjs';
import { checkSite, linksIn } from './check-links.mjs';

const file = { isDirectory: () => false };
const dir = { isDirectory: () => true };

test('a link to a synced guide becomes its page, fragment kept', () => {
  assert.equal(rewriteHref('review.md#after-the-merge', 'docs/plugins/authoring.md'), '/goaldy/docs/plugins/review/#after-the-merge');
});

test('a link to the install guide goes to the page that holds that section', () => {
  assert.equal(rewriteHref('install.md#a-plugin-that-needs-a-browser', 'docs/plugins/authoring.md'), '/goaldy/docs/getting-started/browser-layer/');
  assert.equal(rewriteHref('install.md#no-such-heading', 'docs/plugins/authoring.md'), '/goaldy/docs/plugins/');
});

test('a link to any other repository file becomes its GitHub address', () => {
  const exists = (p) => (p === 'browser' ? dir : p === 'docker-compose.yml' ? file : undefined);
  assert.equal(rewriteHref('../../browser', 'docs/plugins/install.md', exists), 'https://github.com/nisan-tagar/goaldy/tree/main/browser');
  assert.equal(rewriteHref('../docker-compose.yml', 'docs/quickstart.md', exists), 'https://github.com/nisan-tagar/goaldy/blob/main/docker-compose.yml');
  assert.throws(() => rewriteHref('../gone.md', 'docs/quickstart.md', exists), /does not exist/);
});

test('absolute links and fragments are left alone', () => {
  assert.equal(rewriteHref('https://example.com/a.md', 'docs/quickstart.md'), null);
  assert.equal(rewriteHref('#limits', 'docs/quickstart.md'), null);
});

test('a synced page takes its title from the first heading, and fences are not rewritten', () => {
  const md = '# Writing a plugin\n\nSee [review.md](review.md).\n\n```md\n[x](review.md)\n```\n';
  const page = toPage(md, { source: 'docs/plugins/authoring.md', order: 6 });
  assert.match(page, /^---\ntitle: "Writing a plugin"\n/);
  assert.match(page, /See \[Reviewing a plugin\]\(\/goaldy\/docs\/plugins\/review\/\)\./);
  assert.match(page, /```md\n\[x\]\(review\.md\)\n```/);
  assert.doesNotMatch(page, /^# Writing a plugin/m);
});

test('the command check reads sources and fenced lines', () => {
  const md = '---\ntitle: T\nsources: [public:a.md, generated:x, public:docs-site/en.md]\n---\n\n```bash\ndocker compose up -d\n```\n\n   ```\n   goaldy.example.com {\n   ```\n';
  assert.deepEqual(sourcesOf(md), ['public:a.md', 'generated:x', 'public:docs-site/en.md']);
  assert.deepEqual(fencedLines(md).map((l) => l.text), ['docker compose up -d', 'goaldy.example.com {']);
  const read = (p) => ({ 'a.md': 'run `docker compose up -d`\ngoaldy.example.com {', 'docs-site/en.md': '' })[p] ?? null;
  assert.deepEqual(checkPage(md, read), []);
});

test('a command that is not in a public source fails, and so does a missing source', () => {
  const md = '---\nsources: [public:a.md, public:gone.md]\n---\n\n```bash\ndocker compose down -v\n```\n';
  const problems = checkPage(md, (p) => (p === 'a.md' ? 'docker compose up -d' : null));
  assert.equal(problems.length, 2);
  assert.match(problems[0].problem, /gone\.md does not exist/);
  assert.match(problems[1].problem, /docker compose down -v/);
});

test('a Hebrew page cannot vouch for a command through its English page', () => {
  const md = '---\nsources: [public:docs-site/en.md]\n---\n\n```bash\nrm -rf /\n```\n';
  assert.equal(checkPage(md, () => 'rm -rf /').length, 1);
});

test('a command must be a whole line of its source, not a piece of one', () => {
  const source = 'services:\n  goaldy:\n    image: ghcr.io/nisan-tagar/goaldy:latest\n}\n- `docker compose pull`\nThen run `docker compose up -d` again.\n';
  assert.ok(sourceLines(source).has('docker compose pull'));
  const page = (line) => `---\nsources: [public:a.md]\n---\n\n\`\`\`\n${line}\n\`\`\`\n`;
  const read = (p) => (p === 'a.md' ? source : null);
  // A one-character line passes only because the source has it as a whole line.
  assert.deepEqual(checkPage(page('}'), read), []);
  assert.equal(checkPage(page('{'), read).length, 1);
  // Near misses: a piece of a line, a piece of a code span, and a longer command.
  assert.equal(checkPage(page('goaldy:latest'), read).length, 1);
  assert.equal(checkPage(page('docker compose up'), read).length, 1);
  assert.equal(checkPage(page('docker compose up -d --force-recreate'), read).length, 1);
  assert.deepEqual(checkPage(page('docker compose up -d'), read), []);
  assert.deepEqual(checkPage(page('image: ghcr.io/nisan-tagar/goaldy:latest'), read), []);
});

test('links in comments are not links', () => {
  assert.deepEqual(linksIn('<a href="a/">x</a><!-- <a href="WAITLIST_URL">y</a> --><img src=\'i.png\'>'), ['a/', 'i.png']);
});

test('the link check finds a missing page and a missing fragment, and accepts the rest', () => {
  const root = mkdtempSync(join(tmpdir(), 'links-'));
  mkdirSync(join(root, 'docs/he/a'), { recursive: true });
  writeFileSync(join(root, 'index.html'), '<a href="docs/">d</a><a href="https://nisan-tagar.github.io/goaldy/he/">gone</a><a href="https://example.com/">x</a>');
  writeFileSync(join(root, 'docs/index.html'), '<h2 id="one">1</h2><a href="#one">ok</a><a href="he/a/#%D7%90">he</a><a href="/goaldy/docs/he/a/#two">no</a><a href="/elsewhere/">out</a>');
  writeFileSync(join(root, 'docs/he/a/index.html'), '<h2 id="א">א</h2>');
  const { problems } = checkSite(root);
  assert.deepEqual(problems.map((p) => [p.page, p.link, p.problem.split(' ')[0]]), [
    ['docs/index.html', '/goaldy/docs/he/a/#two', 'no'],
    ['docs/index.html', '/elsewhere/', 'outside'],
    ['index.html', 'https://nisan-tagar.github.io/goaldy/he/', 'no'],
  ]);
});

test('a generated page is not checked for commands; a page with any other source is', () => {
  const page = (sources) => `---\nsources: [${sources}]\n---\n\n\`\`\`\nnpx goaldy-plugin build\n\`\`\`\n`;
  assert.deepEqual(checkPage(page('generated:@goaldy/sdk@13.0.0'), () => null), []);
  assert.equal(checkPage(page('generated:releases, public:a.md'), () => 'other').length, 1);
});

test('the changelog lists app releases only, newest version first, without the app repository\'s PR numbers', () => {
  const releases = [
    { tag_name: 'v12.1.0', published_at: '2026-12-10T14:07:00Z', body: "## What's Changed\n* Review rows open the inspector by @someone in #184\n* chore(release): v12.1.0 by @github-actions[bot] in #182\n\n**Full Changelog**: https://example.com" },
    { tag_name: 'example-broker-1.0.0', published_at: '2026-12-11T00:00:00Z', body: 'a plugin' },
    { tag_name: 'v13.0.0', published_at: '2026-12-22T13:36:30Z', body: '## Upgrading to v13.0.0\n\n- **The first boot opens `/recovery`.**' },
    { tag_name: 'v9.10.0', published_at: '2026-01-01T00:00:00Z', body: '' },
  ];
  assert.deepEqual(appReleases(releases).map((r) => r.tag_name), ['v13.0.0', 'v12.1.0', 'v9.10.0']);
  assert.equal(releaseNotes(releases[0].body), '');
  const page = changelogPage(releases);
  assert.ok(page.indexOf('## v13.0.0') < page.indexOf('## v12.1.0'));
  assert.match(page, /### Upgrading to v13\.0\.0/);
  assert.doesNotMatch(page, /example-broker|#184|@someone|What's Changed|inspector/);
  assert.match(changelogPage(null), /Releases/);
});

test('the SDK page is the README with its title replaced', () => {
  const page = sdkPage('# @goaldy/sdk\n\nEverything.\n', '13.0.0');
  assert.match(page, /^---\ntitle: The SDK\n/);
  assert.match(page, /sources: \[generated:@goaldy\/sdk@13\.0\.0\]/);
  assert.match(page, /Everything\./);
  assert.doesNotMatch(page, /^# @goaldy/m);
});

test('release notes keep what is written and drop the generated list, to the next heading', () => {
  const body = "```bash\ndocker pull x\n```\n\n## Upgrading\n\n- Nothing to do.\n\n## What's Changed\n* An example change by @someone in #1234\n### Under it\n* more\n## New\n\n- **A page.**\n\n**Full Changelog**: https://example.com\n";
  const notes = releaseNotes(body);
  assert.equal(notes, "```bash\ndocker pull x\n```\n\n### Upgrading\n\n- Nothing to do.\n\n### New\n\n- **A page.**");
  assert.equal(releaseNotes('* A stray line by @someone in #12\nKept.'), 'Kept.');
});

test('the OpenAPI rules rewrite the internal wording, and what is left is refused', () => {
  const doc = {
    info: { title: 'Goaldy API', description: 'Fine.' },
    paths: { '/a': { get: {
      summary: 'Counts',
      description: 'The counts of the review classification (`classifyUnreconciled`), with no rows.',
      parameters: [{ name: 'pairId', schema: { type: 'string', description: 'transfer_pairs.id' } }],
    } } },
    components: { schemas: { C: { properties: { cards: { description: 'Answer cards (AnswerCard in @goaldy/schema/ai-assistant)' } } } } },
  };
  assert.equal(findForbidden(doc).length, 2);
  const { doc: out, changes, unused } = scrub(doc);
  assert.equal(out.paths['/a'].get.description, 'The counts of the review classification, with no rows.');
  assert.equal(out.paths['/a'].get.parameters[0].schema.description, "The transfer's id");
  assert.equal(out.components.schemas.C.properties.cards.description, 'Answer cards');
  assert.equal(changes.length, 3);
  assert.ok(unused.length > 0 && unused.length < RULES.length);
  assert.equal(doc.paths['/a'].get.description.includes('classifyUnreconciled'), true, 'the input is not changed');
  assert.deepEqual(findForbidden(out), []);
  for (const text of ['See docs/areas/example/page.md.', 'From lib/server/example.ts', 'Fixed in #1234.', 'TODO: later', 'Built in stage 3', 'Calls computeIt() first', 'Waits NEXT_HOLD_MS', 'Types in @goaldy/schema']) {
    assert.throws(() => publishable({ info: { description: text } }), /internal wording/, text);
  }
  for (const text of ['Without `apiKey` (allowed only with `model`)', '409 when MFA_ENCRYPTION_KEY is unset', 'Goaldy 13.1 (#)', 'A plan item']) {
    assert.doesNotThrow(() => publishable({ info: { description: text } }), text);
  }
});

test('the SDK document the site is built from has no internal wording once the rules ran', async () => {
  const { createRequire } = await import('node:module');
  const require = createRequire(import.meta.url);
  const { readFileSync } = await import('node:fs');
  const api = JSON.parse(readFileSync(require.resolve('@goaldy/sdk/openapi.json', { paths: [new URL('..', import.meta.url).pathname] }), 'utf8'));
  assert.doesNotThrow(() => publishable(api));
});

test('a plugin README becomes its page with a description and a line before it', () => {
  const page = toPage('# Example\n\nSyncs things.\n', { source: 'plugins/example/README.md', order: 2, description: 'An example.', intro: 'An official plugin.' });
  assert.match(page, /^---\ntitle: "Example"\ndescription: "An example\."\nsidebar: \{ order: 2 \}\nsources: \[public:plugins\/example\/README\.md\]\n/);
  assert.match(page, /-->\n\nAn official plugin\.\n\nSyncs things\./);
});

test('a link inside an inline code span is an example, not a link', () => {
  const md = '# T\n\nShown: `![The token page](doc-assets/token.png)`, see [review.md](review.md).\n';
  const page = toPage(md, { source: 'docs/plugins/authoring.md', order: 6 });
  assert.match(page, /`!\[The token page\]\(doc-assets\/token\.png\)`/);
  assert.match(page, /\[Reviewing a plugin\]\(\/goaldy\/docs\/plugins\/review\/\)/);
});
