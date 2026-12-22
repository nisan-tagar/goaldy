// node --test docs-site/scripts/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { rewriteHref, toPage } from './sync-public-docs.mjs';
import { checkPage, fencedLines, sourceLines, sourcesOf } from './check-commands.mjs';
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
  const md = '---\ntitle: T\nsources: [public:a.md, closed:x.md, public:docs-site/en.md]\n---\n\n```bash\ndocker compose up -d\n```\n\n   ```\n   goaldy.example.com {\n   ```\n';
  assert.deepEqual(sourcesOf(md), ['public:a.md', 'closed:x.md', 'public:docs-site/en.md']);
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
