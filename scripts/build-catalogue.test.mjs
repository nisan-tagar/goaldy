// node --test scripts/*.test.mjs
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { deflateSync } from 'node:zlib'
import { CATALOGUE_BUDGET_BYTES, CatalogueError, buildCatalogue, versionOfTag, writeCatalogue } from './build-catalogue.mjs'
import { CATALOGUE_MAX_BYTES, versionBelow } from './lib/plugin-rules.mjs'
import { releaseAssetName } from './lib/plugin-files.mjs'

const sha = (b) => createHash('sha256').update(b).digest('hex')

/** A valid PNG of `w` x `h`, optionally padded past a size with an ancillary chunk. */
function png(w = 64, h = 64, padTo = 0) {
  const crc = (buf) => { let c = ~0; for (const x of buf) { c ^= x; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1 } return ~c >>> 0 }
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length)
    const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td))
    return Buffer.concat([len, td, c])
  }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6
  const parts = [Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(Buffer.alloc(1 + w * 4)))]
  if (padTo) parts.push(chunk('tEXt', Buffer.alloc(padTo)))
  parts.push(chunk('IEND', Buffer.alloc(0)))
  return Buffer.concat(parts)
}

function manifest(id, version, extra = {}) {
  return {
    id, name: 'Example', version, minAppVersion: '13.0.0', author: 'Someone', description: { en: 'An example.' }, icon: 'icon.png',
    provides: ['sync'], permissions: ['valuations:write'], requires: [], settings: [], sync: { refreshes: ['valuations'], minInterval: 360 }, ...extra,
  }
}

/** A releases folder and a plugins folder: `releases` is [tag, manifest object or bytes, main bytes]. */
function fixture({ releases, plugins = ['example'], icon = png() }) {
  const root = mkdtempSync(join(tmpdir(), 'catalogue-test-'))
  const releasesDir = join(root, 'releases')
  const pluginsDir = join(root, 'plugins')
  for (const id of [...plugins, '_template']) {
    mkdirSync(join(pluginsDir, id), { recursive: true })
    writeFileSync(join(pluginsDir, id, 'icon.png'), icon)
  }
  for (const [tag, m, main = Buffer.from(`// ${tag}\n`), files = {}] of releases) {
    mkdirSync(join(releasesDir, tag), { recursive: true })
    writeFileSync(join(releasesDir, tag, 'main.js'), main)
    for (const [path, bytes] of Object.entries(files)) writeFileSync(join(releasesDir, tag, releaseAssetName(path)), bytes)
    writeFileSync(join(releasesDir, tag, 'manifest.json'), Buffer.isBuffer(m) ? m : JSON.stringify(m, null, 2))
  }
  return { root, releasesDir, pluginsDir }
}

test('each version carries the SHA-256 of both released files and their derived addresses', () => {
  const f = fixture({ releases: [['example-1.0.0', manifest('example', '1.0.0')]] })
  const { catalogue } = buildCatalogue(f)
  const v = catalogue.plugins[0].versions[0]
  assert.equal(v.sha256Main, sha(readFileSync(join(f.releasesDir, 'example-1.0.0', 'main.js'))))
  assert.equal(v.sha256Manifest, sha(readFileSync(join(f.releasesDir, 'example-1.0.0', 'manifest.json'))))
  assert.equal(v.mainUrl, 'https://github.com/nisan-tagar/goaldy/releases/download/example-1.0.0/main.js')
  assert.equal(v.manifestUrl, 'https://github.com/nisan-tagar/goaldy/releases/download/example-1.0.0/manifest.json')
  assert.deepEqual(v.manifest, manifest('example', '1.0.0'))
  assert.equal(catalogue.schemaVersion, 1)
  assert.equal(catalogue.plugins[0].source, 'official')
  assert.equal(catalogue.plugins[0].iconUrl, 'https://nisan-tagar.github.io/goaldy/plugins/icons/example.png')
  assert.equal(catalogue.plugins[0].sourceUrl, 'https://github.com/nisan-tagar/goaldy/tree/main/plugins/example')
})

test('only plugin folders count: the template, app releases and other plugins\' tags are ignored', () => {
  const f = fixture({
    plugins: ['example', 'example-two'],
    releases: [['example-1.0.0', manifest('example', '1.0.0')], ['example-two-2.0.0', manifest('example-two', '2.0.0')], ['v12.1.0', manifest('x', '1.0.0')]],
  })
  const { catalogue } = buildCatalogue(f)
  assert.deepEqual(catalogue.plugins.map((p) => `${p.id}:${p.versions.map((v) => v.manifest.version)}`), ['example:1.0.0', 'example-two:2.0.0'])
  assert.equal(versionOfTag('example-two-2.0.0', 'example'), null)
  assert.equal(versionOfTag('example-1.0.0-beta.1', 'example'), '1.0.0-beta.1')
})

test('versions are newest first, a pre-release below its release, at most 50', () => {
  const vs = ['1.2.0', '1.10.0', '1.9.0', '1.2.0-beta.1', ...Array.from({ length: 50 }, (_, i) => `0.0.${i}`)]
  const f = fixture({ releases: vs.map((v) => [`example-${v}`, manifest('example', v)]) })
  const { catalogue, warnings } = buildCatalogue(f)
  const listed = catalogue.plugins[0].versions.map((v) => v.manifest.version)
  assert.deepEqual(listed.slice(0, 4), ['1.10.0', '1.9.0', '1.2.0', '1.2.0-beta.1'])
  assert.equal(listed.length, 50)
  assert.match(warnings.join('\n'), /only the newest 50/)
  assert.equal(versionBelow('1.2.0-beta.1', '1.2.0'), true)
})

test('a main.js over 5 MB or a manifest over 256 KiB is refused', () => {
  const big = fixture({ releases: [['example-1.0.0', manifest('example', '1.0.0'), Buffer.alloc(5 * 1024 * 1024 + 1)]] })
  assert.throws(() => buildCatalogue(big), (e) => e instanceof CatalogueError && /main\.js is \d+ bytes, over 5242880/.test(e.message))
  const fat = fixture({ releases: [['example-1.0.0', manifest('example', '1.0.0', { name: 'x', pad: 'x'.repeat(256 * 1024) })]] })
  assert.throws(() => buildCatalogue(fat), /manifest\.json is \d+ bytes, over 262144/)
})

test('a manifest naming another plugin or version, or a permission Goaldy does not know, is refused', () => {
  assert.throws(() => buildCatalogue(fixture({ releases: [['example-1.0.0', manifest('other', '1.0.0')]] })), /names the id "other", not example/)
  assert.throws(() => buildCatalogue(fixture({ releases: [['example-1.0.0', manifest('example', '1.0.1')]] })), /names the version "1.0.1", not 1.0.0/)
  assert.throws(() => buildCatalogue(fixture({ releases: [['example-1.0.0', manifest('example', '1.0.0', { permissions: ['ledger:read'] })]] })), /asks a permission outside/)
  assert.throws(() => buildCatalogue(fixture({ releases: [['example-1.0.0', Buffer.from('{not json')]] })), /is not JSON/)
})

test('the icon must be a PNG of at most 64 kB and 256 px', () => {
  const ok = buildCatalogue(fixture({ releases: [['example-1.0.0', manifest('example', '1.0.0')]], icon: png(256, 256) }))
  assert.equal(ok.icons.get('example').subarray(1, 4).toString(), 'PNG')
  assert.throws(() => buildCatalogue(fixture({ releases: [['example-1.0.0', manifest('example', '1.0.0')]], icon: Buffer.from('GIF89a not a png at all') })), /icon is not a PNG/)
  assert.throws(() => buildCatalogue(fixture({ releases: [['example-1.0.0', manifest('example', '1.0.0')]], icon: png(257, 64) })), /257x64, over 256 px/)
  assert.throws(() => buildCatalogue(fixture({ releases: [['example-1.0.0', manifest('example', '1.0.0')]], icon: png(64, 64, 70 * 1024) })), /over 65536/)
})

test('a tampered release is detected against the published catalogue, and nothing is written', () => {
  const f = fixture({ releases: [['example-1.0.0', manifest('example', '1.0.0')]] })
  const { catalogue: published } = buildCatalogue(f)
  // The same catalogue again: unchanged files pass.
  assert.equal(buildCatalogue({ ...f, previous: published }).catalogue.plugins.length, 1)
  // main.js replaced after it was listed.
  writeFileSync(join(f.releasesDir, 'example-1.0.0', 'main.js'), '// something else\n')
  assert.throws(() => buildCatalogue({ ...f, previous: published }), /not the ones the published catalogue lists/)
  // manifest.json replaced, main.js as listed.
  const g = fixture({ releases: [['example-1.0.0', manifest('example', '1.0.0')]] })
  const { catalogue: before } = buildCatalogue(g)
  writeFileSync(join(g.releasesDir, 'example-1.0.0', 'manifest.json'), JSON.stringify(manifest('example', '1.0.0', { name: 'Changed' })))
  assert.throws(() => buildCatalogue({ ...g, previous: before }), CatalogueError)
})

test('a listed version whose release is gone drops out with a warning', () => {
  const f = fixture({ releases: [['example-1.0.0', manifest('example', '1.0.0')]] })
  const previous = { plugins: [{ id: 'example', versions: [{ manifest: { version: '0.9.0' }, sha256Main: 'a', sha256Manifest: 'b' }] }] }
  const { warnings } = buildCatalogue({ ...f, previous })
  assert.match(warnings.join('\n'), /example@0\.9\.0 was listed and has no release now/)
})

test('release notes and dates come from the releases API; notes are capped at 2000', () => {
  const f = fixture({ releases: [['example-1.0.0', manifest('example', '1.0.0')]] })
  const meta = [{ tag_name: 'example-1.0.0', published_at: '2026-12-01T10:00:00Z', body: `First release. ${'x'.repeat(3000)}` }]
  const v = buildCatalogue({ ...f, meta }).catalogue.plugins[0].versions[0]
  assert.equal(v.publishedAt, '2026-12-01T10:00:00Z')
  assert.equal(v.notes.length, 2000)
})

test('the written files: plugins.json and the icon beside it', () => {
  const f = fixture({ releases: [['example-1.0.0', manifest('example', '1.0.0')]] })
  const built = buildCatalogue(f)
  const out = join(f.root, 'site')
  writeCatalogue(out, built)
  assert.deepEqual(JSON.parse(readFileSync(join(out, 'plugins.json'), 'utf8')), JSON.parse(JSON.stringify(built.catalogue)))
  assert.deepEqual(readFileSync(join(out, 'plugins', 'icons', 'example.png')), png())
})

// ── Fix round 1 ──

test('the size checked is exactly the bytes written, against a budget well under Goaldy\'s limit (I3)', () => {
  const f = fixture({ releases: Array.from({ length: 20 }, (_, i) => [`example-1.0.${i}`, manifest('example', `1.0.${i}`)]) })
  const built = buildCatalogue(f)
  const out = join(f.root, 'site')
  writeCatalogue(out, built)
  assert.equal(statSync(join(out, 'plugins.json')).size, built.bytes)
  assert.ok(CATALOGUE_BUDGET_BYTES <= CATALOGUE_MAX_BYTES * 0.8, 'a margin under the 2 MiB Goaldy reads')
  // At the boundary: a budget of exactly the size passes, one byte less fails with one clear line.
  assert.equal(buildCatalogue({ ...f, budget: built.bytes }).bytes, built.bytes)
  assert.throws(() => buildCatalogue({ ...f, budget: built.bytes - 1 }), (e) => e instanceof CatalogueError && /plugins\.json would be \d+ bytes, over the budget of \d+/.test(e.message))
})

test('a plugin folder that is a symbolic link is never listed, and a linked icon is refused (C1)', () => {
  const f = fixture({ releases: [['example-1.0.0', manifest('example', '1.0.0')], ['evil-1.0.0', manifest('evil', '1.0.0')]] })
  symlinkSync(join(f.pluginsDir, 'example'), join(f.pluginsDir, 'evil'))
  assert.deepEqual(buildCatalogue(f).catalogue.plugins.map((p) => p.id), ['example'])
  const g = fixture({ releases: [['example-1.0.0', manifest('example', '1.0.0')]] })
  const icon = join(g.pluginsDir, 'example', 'icon.png')
  const real = join(g.root, 'real.png'); writeFileSync(real, readFileSync(icon))
  rmSync(icon); symlinkSync(real, icon)
  assert.throws(() => buildCatalogue(g), /icon .*not a plain file/)
})

// ── Fix round 2: never an empty or silently shrunk catalogue ──

const listed = (...ids) => ({ plugins: ids.map((id) => ({ id, versions: [] })) })

test('a plugin whose folder is gone drops out and is named; one whose folder remains may not drop out', () => {
  const f = fixture({ releases: [['example-1.0.0', manifest('example', '1.0.0')]] })
  assert.deepEqual(buildCatalogue({ ...f, previous: listed('example', 'gone') }).dropped, ['gone'])
  const g = fixture({ plugins: ['example', 'kept'], releases: [['example-1.0.0', manifest('example', '1.0.0')]] })
  assert.throws(() => buildCatalogue({ ...g, previous: listed('example', 'kept') }), (e) => e instanceof CatalogueError && /kept is listed now, plugins\/kept\/ still exists/.test(e.message))
})

test('an empty catalogue replaces a non-empty one when no plugin folder is left; never while a listed folder remains (fix round 3)', () => {
  // No folder left and every listed folder gone: intent, whichever push deploys it.
  const f = fixture({ plugins: [], releases: [] })
  const ok = buildCatalogue({ ...f, previous: listed('example') })
  assert.deepEqual([ok.catalogue.plugins, ok.dropped], [[], ['example']])
  assert.equal(buildCatalogue({ ...f }).catalogue.plugins.length, 0, 'no catalogue before: empty is fine')
  // A listed plugin whose folder remains but has no release: refused, empty or not.
  const g = fixture({ plugins: ['example'], releases: [] })
  assert.throws(() => buildCatalogue({ ...g, previous: listed('example') }), (e) => e instanceof CatalogueError && /example is listed now, plugins\/example\/ still exists/.test(e.message))
  // A folder left with no release yet, every listed one gone: still refused as empty.
  const h = fixture({ plugins: ['other'], releases: [] })
  assert.throws(() => buildCatalogue({ ...h, previous: listed('example') }), /would be empty/)
})

// ── A version's files (SDK 13.1): listed by the built manifest, published beside the catalogue ──

/** The five files of the SDK's own fixture plugin, and the built manifest that lists them. */
function packed() {
  const files = {
    'CHANGELOG.md': Buffer.from('# Changelog\n\n## 1.1.0\n\n- Setup help.\n'),
    'README.he.md': Buffer.from('# דוגמה\n'),
    'README.md': Buffer.from('# Example\n\nBalances from Example.\n'),
    'destinations.json': Buffer.from('{"network":["api.example.com"],"browser":[]}\n'),
    'doc-assets/setup.png': png(32, 32),
  }
  const listed = Object.fromEntries(Object.entries(files).map(([p, b]) => [p, sha(b)]))
  return { files, listed }
}
const release = (version, { files, listed }, extra = {}) => [`example-${version}`, manifest('example', version, { files: listed, ...extra }), undefined, files]

test('a version\'s files are the built manifest\'s, with no hashes of the catalogue\'s own, and each is written at its derived path', () => {
  const p = packed()
  const f = fixture({ releases: [release('1.1.0', p)] })
  const built = buildCatalogue(f)
  const v = built.catalogue.plugins[0].versions[0]
  assert.deepEqual(v.manifest.files, p.listed)
  assert.deepEqual(Object.keys(v).sort(), ['mainUrl', 'manifest', 'manifestUrl', 'sha256Main', 'sha256Manifest'])
  const out = join(f.root, 'site')
  writeCatalogue(out, built)
  for (const [path, bytes] of Object.entries(p.files)) assert.deepEqual(readFileSync(join(out, 'plugins', 'files', 'example', '1.1.0', path)), bytes, path)
})

test('a release whose files are not the ones its manifest lists is refused', () => {
  const p = packed()
  const changed = { ...p, files: { ...p.files, 'README.md': Buffer.from('# Something else\n') } }
  assert.throws(() => buildCatalogue(fixture({ releases: [release('1.1.0', changed)] })), (e) => e instanceof CatalogueError && /example-1\.1\.0\/README\.md is not the file its manifest lists/.test(e.message))
  const { 'doc-assets/setup.png': _gone, ...rest } = p.files
  assert.throws(() => buildCatalogue(fixture({ releases: [release('1.1.0', { ...p, files: rest })] })), /example-1\.1\.0\/doc-assets-setup\.png is missing/)
  const stray = { ...p, files: { ...p.files, 'README.fr.md': Buffer.from('# Exemple\n') } }
  assert.throws(() => buildCatalogue(fixture({ releases: [release('1.1.0', stray)] })), /README\.fr\.md is in the release and not in its manifest's files/)
  const outside = { files: {}, listed: { '../../main.js': 'a'.repeat(64) } }
  assert.throws(() => buildCatalogue(fixture({ releases: [release('1.1.0', outside)] })), /not a file a plugin ships/)
  const big = { files: { 'README.md': Buffer.alloc(64 * 1024 + 1, 0x61) }, listed: { 'README.md': sha(Buffer.alloc(64 * 1024 + 1, 0x61)) } }
  assert.throws(() => buildCatalogue(fixture({ releases: [release('1.1.0', big)] })), /README\.md is 65537 bytes, over 65536/)
})

test('a file replaced after it was listed changes the manifest\'s hash: the published catalogue catches it', () => {
  const p = packed()
  const f = fixture({ releases: [release('1.1.0', p)] })
  const { catalogue: published } = buildCatalogue(f)
  const other = Buffer.from('# Replaced\n')
  writeFileSync(join(f.releasesDir, 'example-1.1.0', 'README.md'), other)
  writeFileSync(join(f.releasesDir, 'example-1.1.0', 'manifest.json'), JSON.stringify(manifest('example', '1.1.0', { files: { ...p.listed, 'README.md': sha(other) } }), null, 2))
  assert.throws(() => buildCatalogue({ ...f, previous: published }), /not the ones the published catalogue lists/)
})

test('a 13.0 release lists no files and keeps its notes; a version with a CHANGELOG.md has no notes', () => {
  const p = packed()
  const f = fixture({ releases: [['example-1.0.0', manifest('example', '1.0.0')], release('1.1.0', p)] })
  const meta = [{ tag_name: 'example-1.0.0', body: 'First release.' }, { tag_name: 'example-1.1.0', body: 'Built from abc.' }]
  const built = buildCatalogue({ ...f, meta })
  const [v11, v10] = built.catalogue.plugins[0].versions
  assert.equal(v10.notes, 'First release.')
  assert.equal('files' in v10.manifest, false)
  assert.equal(v11.notes, undefined)
  const out = join(f.root, 'site')
  writeCatalogue(out, built)
  assert.deepEqual(readdirSync(join(out, 'plugins', 'files', 'example')), ['1.1.0'])
})

test('a version written before keeps no file a later build dropped', () => {
  const p = packed()
  const f = fixture({ releases: [release('1.1.0', p)] })
  const out = join(f.root, 'site')
  mkdirSync(join(out, 'plugins', 'files', 'gone', '0.1.0'), { recursive: true })
  writeFileSync(join(out, 'plugins', 'files', 'gone', '0.1.0', 'README.md'), 'old')
  writeCatalogue(out, buildCatalogue(f))
  assert.deepEqual(readdirSync(join(out, 'plugins', 'files')), ['example'])
})
