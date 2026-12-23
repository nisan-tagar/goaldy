// node --test scripts/*.test.mjs
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { releaseAssets } from './release-files.mjs'

const sha = (b) => createHash('sha256').update(b).digest('hex')

function built(files, edit = (m) => m) {
  const dir = mkdtempSync(join(tmpdir(), 'release-files-'))
  const b = join(dir, 'built')
  mkdirSync(b)
  for (const [p, bytes] of Object.entries(files)) { mkdirSync(dirname(join(b, p)), { recursive: true }); writeFileSync(join(b, p), bytes) }
  writeFileSync(join(b, 'main.js'), '// built\n')
  writeFileSync(join(b, 'manifest.json'), JSON.stringify(edit({ id: 'example', version: '1.1.0', files: Object.fromEntries(Object.entries(files).map(([p, x]) => [p, sha(x)])) })))
  return { built: b, out: join(dir, 'out') }
}

test('the release holds main.js, manifest.json and each listed file under its flat name, with SHA256SUMS', () => {
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47])
  const d = built({ 'README.md': Buffer.from('# x\n'), 'CHANGELOG.md': Buffer.from('## 1.1.0\n'), 'doc-assets/setup.png': png })
  const names = releaseAssets(d)
  assert.deepEqual(names, ['CHANGELOG.md', 'README.md', 'doc-assets-setup.png', 'main.js', 'manifest.json'])
  assert.deepEqual(readdirSync(d.out).sort(), [...names, 'SHA256SUMS'].sort())
  assert.deepEqual(readFileSync(join(d.out, 'doc-assets-setup.png')), png)
  const sums = readFileSync(join(d.out, 'SHA256SUMS'), 'utf8').trim().split('\n')
  assert.equal(sums.length, 5)
  assert.equal(sums[2], `${sha(png)}  doc-assets-setup.png`)
})

test('a 13.0 build is main.js and manifest.json only', () => {
  const d = built({}, (m) => { delete m.files; return m })
  assert.deepEqual(releaseAssets(d), ['main.js', 'manifest.json'])
})

test('a listed file that is missing, different or not a plugin file stops the release', () => {
  const d = built({ 'README.md': Buffer.from('# x\n') })
  writeFileSync(join(d.built, 'README.md'), '# changed\n')
  assert.throws(() => releaseAssets(d), /README\.md is not the file the built manifest lists/)
  const e = built({}, (m) => ({ ...m, files: { '../x.md': 'a'.repeat(64) } }))
  assert.throws(() => releaseAssets(e), /not a file a plugin ships/)
  const f = built({}, (m) => ({ ...m, files: { 'README.md': 'a'.repeat(64) } }))
  assert.throws(() => releaseAssets(f), /README\.md is missing/)
})
