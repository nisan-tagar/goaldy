// node --test scripts/*.test.mjs
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import {
  CHANGELOG_HEADING, MANIFEST_FILES_MAX, PLUGIN_IMAGE_MAX_BYTES, PLUGIN_IMAGES_MAX, PLUGIN_TEXT_MAX_BYTES,
  changelogVersions, manifestFilesProblem, pathOfReleaseAsset, pluginFileProblem, releaseAssetName,
} from './lib/plugin-files.mjs'

const SCRIPTS = dirname(fileURLToPath(import.meta.url))
/** The README of the @goaldy/sdk that scripts/package.json pins: the author reference, tested against the SDK's own rules. */
const sdkReadme = () => readFileSync(join(SCRIPTS, 'node_modules', '@goaldy', 'sdk', 'README.md'), 'utf8')
/** The "Plugin files" section of that README. */
const pluginFilesSection = () => {
  const text = sdkReadme()
  const start = text.indexOf('### Plugin files')
  assert.ok(start >= 0, 'the SDK README has a Plugin files section')
  return text.slice(start, text.indexOf('\n### ', start + 1))
}
const row = (section, file) => section.split('\n').find((l) => l.startsWith(`| \`${file}\` |`))

test('the copied limits are the pinned SDK\'s, as its README states them', () => {
  const s = pluginFilesSection()
  for (const file of ['README.md', 'README.<locale>.md', 'CHANGELOG.md', 'destinations.json']) {
    assert.match(row(s, file) ?? '', new RegExp(`\\| ${PLUGIN_TEXT_MAX_BYTES / 1024} kB \\|`), file)
  }
  assert.match(row(s, 'doc-assets/<name>.png') ?? '', new RegExp(`\\| ${PLUGIN_IMAGES_MAX} images, ${PLUGIN_IMAGE_MAX_BYTES / 1024} kB each \\|`))
  assert.match(s, new RegExp(`at most ${MANIFEST_FILES_MAX} files in all`))
  assert.deepEqual([PLUGIN_TEXT_MAX_BYTES, PLUGIN_IMAGE_MAX_BYTES, PLUGIN_IMAGES_MAX, MANIFEST_FILES_MAX], [64 * 1024, 200 * 1024, 8, 16])
})

test('the copied changelog heading reads every form the SDK README names, and the SDK\'s worked example', () => {
  const s = pluginFilesSection()
  const forms = [...s.slice(s.indexOf('`CHANGELOG.md`: a heading')).matchAll(/`(## [^`]+)`/g)].map((m) => m[1])
  assert.ok(forms.length >= 4, forms.join(', '))
  for (const form of forms) {
    if (form === '## Unreleased') assert.equal(CHANGELOG_HEADING.test(form), false)
    else assert.match(CHANGELOG_HEADING.exec(form)?.[1] ?? '', /^\d+\.\d+\.\d+/, form)
  }
  assert.equal(CHANGELOG_HEADING.source, String.raw`^##[ \t]+\[?v?(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)\]?(?:[ \t].*)?$`)
  const md = '# Changelog\n## Unreleased\n- wip\n## [1.3.0-beta.1] - 2026-12-20\n- b\n## v1.2.0\n- a\n## 1.2.0\n- dup\n## 1.1.0 (2026-11-01)\n- c\n```\n## 9.9.9\n```\n'
  assert.deepEqual(changelogVersions(md), ['1.3.0-beta.1', '1.2.0', '1.1.0'])
})

test('a file\'s path comes from the SDK; its size and kind from the copied rules', () => {
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]), Buffer.from('IHDR'), Buffer.alloc(30)])
  assert.equal(pluginFileProblem('README.md', Buffer.alloc(64 * 1024, 0x61)), null)
  assert.deepEqual(pluginFileProblem('README.md', Buffer.alloc(64 * 1024 + 1, 0x61)), ['file-limit', 'README.md is over 64 kB'])
  assert.deepEqual(pluginFileProblem('doc-assets/big.png', Buffer.concat([png, Buffer.alloc(200 * 1024)])), ['file-limit', 'doc-assets/big.png is over 200 kB'])
  assert.deepEqual(pluginFileProblem('doc-assets/fake.png', Buffer.from('<svg/>')), ['file-limit', 'doc-assets/fake.png is not a PNG'])
  assert.equal(pluginFileProblem('doc-assets/a.svg', Buffer.from('<svg/>'))[0], 'doc-assets')
  assert.equal(pluginFileProblem('README.en.md', Buffer.from('x'))[0], 'plugin-file')
  assert.equal(pluginFileProblem('README.pt-BR.md', Buffer.from('x'))[0], 'plugin-file')
  assert.deepEqual(pluginFileProblem('README.md', Buffer.from('a\u0000b'))?.[0], 'file-limit')
  assert.equal(pluginFileProblem('README.he.md', Buffer.from('שלום')), null)
})

test('a built manifest\'s files: the SDK\'s paths, hex SHA-256s, at most 16 and 8 pictures', () => {
  const h = 'a'.repeat(64)
  assert.equal(manifestFilesProblem(undefined), null)
  assert.equal(manifestFilesProblem({ 'README.md': h, 'doc-assets/setup.png': h }), null)
  assert.match(manifestFilesProblem({ '../main.js': h }), /not a file a plugin ships/)
  assert.match(manifestFilesProblem({ 'README.md': 'A'.repeat(64) }), /no SHA-256/)
  assert.match(manifestFilesProblem(Object.fromEntries(Array.from({ length: 9 }, (_, i) => [`doc-assets/i${i}.png`, h]))), /9 images, over 8/)
  assert.match(manifestFilesProblem(Object.fromEntries(Array.from({ length: 17 }, (_, i) => [`README.${String.fromCharCode(97 + i)}z.md`, h]))), /17 files, over 16/)
  assert.match(manifestFilesProblem([]), /not an object/)
})

test('a release asset\'s flat name reads back to its path', () => {
  for (const path of ['README.md', 'README.he.md', 'CHANGELOG.md', 'destinations.json', 'doc-assets/setup.png']) {
    assert.equal(pathOfReleaseAsset(releaseAssetName(path)), path)
  }
  assert.equal(releaseAssetName('doc-assets/setup.png'), 'doc-assets-setup.png')
})
