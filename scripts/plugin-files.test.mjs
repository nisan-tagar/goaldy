// node --test scripts/*.test.mjs
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { manifestFilesProblem, pathOfReleaseAsset, releaseAssetName } from './lib/plugin-files.mjs'

test('a built manifest\'s files: the SDK\'s paths and counts, hex SHA-256s', () => {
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
