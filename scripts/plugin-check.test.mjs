// node --test scripts/*.test.mjs
import assert from 'node:assert/strict'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { deflateSync } from 'node:zlib'
import { CODE_RULES, checkPlugin, checkPluginSafely, scanBundle, summary } from './plugin-check.mjs'
import { sha256 } from './lib/plugin-rules.mjs'

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..')
const PIN = '13.1.0'

function lockFor(pkgs = {}) {
  const packages = { '': { name: 'goaldy-plugin-sample', devDependencies: { '@goaldy/sdk': PIN } } }
  const all = { '@goaldy/sdk': { version: PIN, dev: true }, esbuild: { version: '0.28.2', dev: true, hasInstallScript: true }, zod: { version: '3.25.0', dev: true }, ...pkgs }
  for (const [name, p] of Object.entries(all)) {
    packages[`node_modules/${name}`] = { resolved: `https://registry.npmjs.org/${name}/-/${name.split('/').pop()}-${p.version}.tgz`, integrity: 'sha512-AAAA', ...p }
  }
  return { name: 'goaldy-plugin-sample', lockfileVersion: 3, requires: true, packages }
}

/** A copy of plugins/sample as it will be once the SDK is published: pinned, with a lockfile. */
function sample(edit = () => {}) {
  const root = mkdtempSync(join(tmpdir(), 'plugin-check-'))
  const dir = join(root, 'sample')
  cpSync(join(REPO, 'plugins', 'sample'), dir, { recursive: true, filter: (p) => !p.includes('node_modules') })
  const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))
  pkg.devDependencies['@goaldy/sdk'] = PIN
  writeFileSync(join(dir, 'package.json'), JSON.stringify(pkg, null, 2))
  writeFileSync(join(dir, 'package-lock.json'), JSON.stringify(lockFor(), null, 2))
  edit(dir)
  return dir
}
const errors = (r) => r.findings.filter((f) => f.level === 'error')
const has = (r, check, level = 'error') => r.findings.some((f) => f.check === check && f.level === level)
const json = (dir, file, fn) => { const p = join(dir, file); const v = JSON.parse(readFileSync(p, 'utf8')); fn(v); writeFileSync(p, JSON.stringify(v, null, 2)) }
const addSource = (dir, line) => writeFileSync(join(dir, 'src', 'extra.ts'), `${line}\n`)
/** A real PNG of 8 x 8 (the SDK checks the IHDR chunk and its CRC), padded with a text chunk to `size` bytes. */
function pngOf(size = 0) {
  const crc = (buf) => { let c = ~0; for (const x of buf) { c ^= x; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1 } return ~c >>> 0 }
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length)
    const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td))
    return Buffer.concat([len, td, c])
  }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(8, 0); ihdr.writeUInt32BE(8, 4); ihdr[8] = 8; ihdr[9] = 6
  const head = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(Buffer.alloc(8 * 33)))])
  const end = chunk('IEND', Buffer.alloc(0))
  const pad = size - head.length - end.length - 12
  return Buffer.concat([head, ...(pad >= 0 ? [chunk('tEXt', Buffer.alloc(pad))] : []), end])
}
const versionOf = (dir) => JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8')).version
const changelog = (dir, text) => writeFileSync(join(dir, 'CHANGELOG.md'), text)
const asset = (dir, name, bytes = pngOf()) => { mkdirSync(join(dir, 'doc-assets'), { recursive: true }); writeFileSync(join(dir, 'doc-assets', name), bytes) }
const findings = (r, check) => r.findings.filter((f) => f.check === check && f.level === 'error')

test('the sample, pinned and locked, has no error', () => {
  const r = checkPlugin({ dir: sample() })
  assert.deepEqual(errors(r), [])
  assert.equal(r.status, 'new')
  assert.ok(r.dependencies.includes('esbuild@0.28.2'))
})

test('the committed sample and template, pinned to a published SDK, have no error', () => {
  for (const name of ['sample', '_template']) {
    const r = checkPlugin({ dir: join(REPO, 'plugins', name) })
    assert.deepEqual(errors(r), [], name)
  }
})

test('every forbidden construct is found, one line each', () => {
  const lines = {
    eval: 'const x = eval("1 + 1")',
    'new-function': 'const f = new Function("return 1")',
    'string-timer': 'setTimeout("doIt()", 10)',
    'child-process': "import { execFile } from 'node:child_process'",
    worker: "import { Worker } from 'worker_threads'",
    vm: "import vm from 'node:vm'",
    module: "import { createRequire } from 'node:module'",
    binding: "process.binding('fs')",
    'native-addon': "const addon = require('./build/addon.node')",
    wasm: 'await WebAssembly.instantiate(bytes)',
    'dynamic-require': 'const m = require(name)',
    'dynamic-import': 'const m = await import(url)',
    'remote-import': "await import('https://cdn.example.com/x.js')",
    'script-tag': "await page.addScriptTag({ url: 'https://cdn.example.com/x.js' })",
  }
  for (const [check, line] of Object.entries(lines)) {
    const r = checkPlugin({ dir: sample((d) => addSource(d, line)) })
    assert.ok(has(r, check), `${check} not found in: ${line}`)
  }
  // Every error rule has a line above.
  for (const [level, check] of CODE_RULES) if (level === 'error') assert.ok(check in lines, `no test line for ${check}`)
})

test('ordinary code is not taken for a forbidden construct', () => {
  const r = checkPlugin({ dir: sample((d) => addSource(d, [
    "import { readFile } from './evaluate.ts'",
    'const retrieval = myFunction(1); const s = re.exec(t); evaluateRules(x)',
    "const mod = await import('./local.ts')",
    'class Plugin { onload() {} }',
  ].join('\n'))) })
  assert.deepEqual(errors(r), [])
})

test('minified or encoded code is refused', () => {
  assert.ok(has(checkPlugin({ dir: sample((d) => addSource(d, `const a = 1;${' b();'.repeat(100)}`)) }), 'obfuscation'))
  assert.ok(has(checkPlugin({ dir: sample((d) => addSource(d, `const blob = '${'QUJD'.repeat(60)}'`)) }), 'obfuscation'))
  assert.ok(has(checkPlugin({ dir: sample((d) => writeFileSync(join(d, 'src', 'lib.min.js'), 'x')) }), 'files'))
  assert.ok(has(checkPlugin({ dir: sample((d) => writeFileSync(join(d, 'src', 'blob.bin'), Buffer.from([0, 1, 2, 0]))) }), 'files'))
})

test('a host in the source must be in destinations.json; this machine never', () => {
  const undeclared = checkPlugin({ dir: sample((d) => addSource(d, "await fetch('https://api.bank.test/v1/accounts', { signal })")) })
  assert.ok(errors(undeclared).some((f) => /api\.bank\.test .*not in destinations\.json/.test(f.message)))
  const declared = checkPlugin({ dir: sample((d) => {
    addSource(d, "await fetch('https://api.bank.test/v1/accounts', { signal })")
    json(d, 'destinations.json', (v) => { v.network = ['*.bank.test'] })
  }) })
  assert.ok(!has(declared, 'destinations'))
  const local = checkPlugin({ dir: sample((d) => addSource(d, "await fetch('http://localhost:3000/api/accounts')")) })
  assert.ok(errors(local).some((f) => /localhost appears in the source/.test(f.message)))
  const lan = checkPlugin({ dir: sample((d) => json(d, 'destinations.json', (v) => { v.network = ['192.168.1.10'] })) })
  assert.ok(has(lan, 'destinations'))
})

test('a browser plugin names its sites, and only a browser plugin does', () => {
  const noSites = checkPlugin({ dir: sample((d) => json(d, 'manifest.json', (m) => { m.requires = ['browser'] })) })
  assert.ok(errors(noSites).some((f) => /names no site/.test(f.message)))
  const sitesOnly = checkPlugin({ dir: sample((d) => json(d, 'destinations.json', (v) => { v.browser = ['www.bank.test'] })) })
  assert.ok(errors(sitesOnly).some((f) => /does not require the browser/.test(f.message)))
})

test('install scripts, ranges and dependencies from elsewhere are refused', () => {
  const script = checkPlugin({ dir: sample((d) => json(d, 'package.json', (p) => { p.scripts.postinstall = 'node x.js' })) })
  assert.ok(has(script, 'install-script'))
  const depScript = checkPlugin({ dir: sample((d) => writeFileSync(join(d, 'package-lock.json'), JSON.stringify(lockFor({ 'left-pad': { version: '1.3.0', hasInstallScript: true } })))) })
  assert.ok(errors(depScript).some((f) => /left-pad@1\.3\.0 has an install script/.test(f.message)))
  assert.ok(!errors(depScript).some((f) => /esbuild/.test(f.message)), 'the SDK\'s bundler is known')
  const range = checkPlugin({ dir: sample((d) => json(d, 'package.json', (p) => { p.devDependencies['@goaldy/sdk'] = '^13.0.0' })) })
  assert.ok(has(range, 'pinned'))
  const git = checkPlugin({ dir: sample((d) => writeFileSync(join(d, 'package-lock.json'), JSON.stringify(lockFor({ x: { version: '1.0.0', resolved: 'git+https://example.com/x.git' } })))) })
  assert.ok(errors(git).some((f) => /not from registry\.npmjs\.org/.test(f.message)))
  const alias = checkPlugin({ dir: sample((d) => writeFileSync(join(d, 'package-lock.json'), JSON.stringify(lockFor({ zod: { version: '1.0.0', name: 'not-zod' } })))) })
  assert.ok(errors(alias).some((f) => /an alias/.test(f.message)))
  const elsewhere = checkPlugin({ dir: sample((d) => writeFileSync(join(d, 'package-lock.json'), JSON.stringify(lockFor({ zod: { version: '3.25.0', resolved: 'https://registry.npmjs.org/evil/-/evil-1.0.0.tgz' } })))) })
  assert.ok(errors(elsewhere).some((f) => /at its own address/.test(f.message)))
  assert.ok(has(checkPlugin({ dir: sample((d) => writeFileSync(join(d, '.npmrc'), 'registry=https://example.test/\n')) }), 'npmrc'))
  const noLock = checkPlugin({ dir: sample((d) => rmSync(join(d, 'package-lock.json'))) })
  assert.ok(has(noLock, 'lockfile'))
  const stale = checkPlugin({ dir: sample((d) => json(d, 'package.json', (p) => { p.devDependencies.zod = '3.25.0' })) })
  assert.ok(errors(stale).some((f) => /differ from package\.json/.test(f.message)))
})

test('a changed plugin must raise its version; what it asks beyond the base is listed and called out', () => {
  const base = sample()
  assert.equal(checkPlugin({ dir: sample(), base }).status, 'unchanged')
  const same = checkPlugin({ dir: sample((d) => addSource(d, 'export const x = 1')), base })
  assert.equal(same.status, 'changed')
  assert.ok(has(same, 'version'))
  const more = checkPlugin({ dir: sample((d) => {
    changelog(d, '## 99.0.0\n- More.\n')
    json(d, 'manifest.json', (m) => { m.version = '99.0.0'; m.permissions.push('transactions:write'); m.settings.push({ id: 'password', type: 'secret', required: true }) })
    json(d, 'destinations.json', (v) => { v.network = ['api.bank.test'] })
  }), base })
  assert.ok(!has(more, 'version'))
  assert.deepEqual(more.diff.permissions, { added: ['transactions:write'], removed: [] })
  assert.deepEqual(more.diff.network.added, ['api.bank.test'])
  assert.deepEqual(more.diff.secretSettings.added, ['password'])
  assert.ok(has(more, 'new-reach', 'warning'))
})

test('a committed build, a wrong id and a bad icon are refused', () => {
  assert.ok(has(checkPlugin({ dir: sample((d) => writeFileSync(join(d, 'main.js'), '// built')) }), 'built-output'))
  assert.ok(has(checkPlugin({ dir: sample((d) => json(d, 'manifest.json', (m) => { m.id = 'other' })) }), 'manifest'))
  assert.ok(has(checkPlugin({ dir: sample((d) => writeFileSync(join(d, 'icon.png'), 'not a png')) }), 'icon'))
})

test('what the template leaves behind is refused in a plugin', () => {
  const left = checkPlugin({ dir: sample((d) => {
    cpSync(join(REPO, 'plugins', '_template', 'README.md'), join(d, 'README.md'))
    json(d, 'manifest.json', (m) => { m.author = 'Your name or handle' })
    json(d, 'destinations.json', (v) => { v.network = ['api.example.com'] })
  }) })
  assert.equal(left.findings.filter((f) => f.check === 'template').length, 3)
  assert.equal(checkPlugin({ dir: join(REPO, 'plugins', '_template') }).findings.filter((f) => f.check === 'template').length, 0)
})

test('two builds that differ are not reproducible', () => {
  const dir = sample()
  const out = (name, body) => {
    const d = join(dirname(dir), name)
    mkdirSync(d)
    writeFileSync(join(d, 'main.js'), body)
    writeFileSync(join(d, 'manifest.json'), JSON.stringify({ ...JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8')), minAppVersion: PIN }))
    return d
  }
  const a = out('a', '// one'); const b = out('b', '// one'); const c = out('c', '// two')
  assert.equal(checkPlugin({ dir, built: a, rebuilt: b }).build.reproducible, true)
  const r = checkPlugin({ dir, built: a, rebuilt: c })
  assert.equal(r.build.reproducible, false)
  assert.ok(has(r, 'reproducible'))
})

// ── Fix round 1: the check fails closed (C1) ──

test('a manifest of the wrong shape is an error finding, never a crash', () => {
  for (const edit of [(m) => { m.permissions = 1 }, (m) => { m.requires = 'browser' }, (m) => { m.settings = { a: 1 } }, (m) => { m.settings = [null, 3] }]) {
    const r = checkPlugin({ dir: sample((d) => json(d, 'manifest.json', edit)) })
    assert.ok(has(r, 'manifest'), JSON.stringify(r.findings))
  }
  for (const text of ['1', 'null', '[]', '"x"']) {
    const r = checkPlugin({ dir: sample((d) => writeFileSync(join(d, 'manifest.json'), text)) })
    assert.ok(has(r, 'manifest'), text)
  }
  const dest = checkPlugin({ dir: sample((d) => writeFileSync(join(d, 'destinations.json'), '{"network": [1, {}], "browser": []}')) })
  assert.ok(has(dest, 'destinations'))
})

test('a symbolic link in a plugin folder is refused and never followed, a loop included', () => {
  const loop = checkPlugin({ dir: sample((d) => symlinkSync('.', join(d, 'src', 'loop'))) })
  assert.ok(errors(loop).some((f) => f.check === 'symlink' && f.file === 'src/loop'))
  const out = checkPlugin({ dir: sample((d) => symlinkSync('/etc/hostname', join(d, 'src', 'host.ts'))) })
  assert.ok(has(out, 'symlink'))
  const root = mkdtempSync(join(tmpdir(), 'plugin-link-'))
  const real = sample()
  symlinkSync(real, join(root, 'sample'))
  assert.ok(has(checkPlugin({ dir: join(root, 'sample') }), 'symlink'), 'the folder itself is a link')
})

test('a check that throws becomes an error report, never no report', () => {
  const r = checkPluginSafely({ dir: '/nowhere/sample' }, () => { throw new TypeError('number 1 is not iterable') })
  assert.equal(r.folder, 'sample')
  assert.deepEqual(r.findings.map((f) => [f.level, f.check]), [['error', 'check-failed']])
  assert.match(r.findings[0].message, /the check itself failed/)
})

test('the command line always writes a report and puts the verdict last', () => {
  const dir = sample((d) => json(d, 'manifest.json', (m) => { m.permissions = 1 }))
  const out = join(dirname(dir), 'r.json')
  let stdout = ''
  try { execFileSync('node', [join(REPO, 'scripts', 'plugin-check.mjs'), '--plugin', dir, '--out', out], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }) } catch (e) { stdout = e.stdout; assert.equal(e.status, 1) }
  assert.ok(JSON.parse(readFileSync(out, 'utf8')).findings.length > 0)
  assert.match(stdout.trim().split('\n').pop(), /^sample: FAILS, \d+ errors?/)
  const printed = execFileSync('node', [join(REPO, 'scripts', 'plugin-check.mjs'), '--plugin', sample(), '--json'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
  assert.equal(JSON.parse(printed).folder, 'sample')
})

test('the unpublished SDK pin is one short line, and the verdict says it is the only error', () => {
  // A plugin still on the placeholder: the pin, and no lockfile yet.
  const r = checkPlugin({ dir: sample((d) => {
    json(d, 'package.json', (pkg) => { pkg.devDependencies['@goaldy/sdk'] = '0.0.0-unpublished' })
    rmSync(join(d, 'package-lock.json'))
  }) })
  assert.deepEqual(errors(r).map((f) => f.check), ['sdk'])
  const sdk = r.findings.find((f) => f.check === 'sdk')
  assert.ok(sdk.message.length < 140, sdk.message)
  assert.match(summary(r).pop(), /FAILS only on the unpublished SDK pin/)
})

// ── Fix round 1: what the scan reads (I1) ──

test('every kind of source esbuild bundles is scanned; any other kind of file is refused', () => {
  const tsx = checkPlugin({ dir: sample((d) => writeFileSync(join(d, 'src', 'x.tsx'), 'const v = eval("1")\n')) })
  assert.ok(errors(tsx).some((f) => f.check === 'eval' && f.file === 'src/x.tsx'))
  const jsx = checkPlugin({ dir: sample((d) => writeFileSync(join(d, 'src', 'x.jsx'), "import 'node:child_process'\n")) })
  assert.ok(has(jsx, 'child-process'))
  const css = checkPlugin({ dir: sample((d) => writeFileSync(join(d, 'src', 'x.css'), 'a{}\n')) })
  assert.ok(errors(css).some((f) => f.check === 'files' && f.file === 'src/x.css'))
})

test('an import from outside the plugin folder, or of an undeclared package, is refused', () => {
  const outside = checkPlugin({ dir: sample((d) => addSource(d, "import '../../../docs/outside.js'")) })
  assert.ok(errors(outside).some((f) => f.check === 'import' && /outside the plugin folder/.test(f.message)))
  const abs = checkPlugin({ dir: sample((d) => addSource(d, "export * from '/etc/x.js'")) })
  assert.ok(has(abs, 'import'))
  const undeclared = checkPlugin({ dir: sample((d) => addSource(d, "import pad from 'left-pad'")) })
  assert.ok(errors(undeclared).some((f) => /left-pad is not a dependency/.test(f.message)))
  const fine = checkPlugin({ dir: sample((d) => { json(d, 'package.json', (p) => { p.dependencies = { zod: '3.25.0' } }); return addSource(d, "import { readFile } from 'node:fs/promises'\nimport { z } from 'zod/v3'\nimport { x } from './provider.ts'") }) })
  assert.ok(!has(fine, 'import'), JSON.stringify(fine.findings))
  const paths = checkPlugin({ dir: sample((d) => writeFileSync(join(d, 'tsconfig.json'), '{"compilerOptions":{"paths":{"x":["../../docs/*"]}}}')) })
  assert.ok(has(paths, 'import'))
})

test('the built main.js: its inputs and packages are listed, an input outside the folder is an error, rule hits need a human look', () => {
  const bundle = [
    '// src/main.ts', 'run(x)',
    '// node_modules/zod/v3/external.js', 'var k = "eval"; var f = new Function("return this")',
    '// ../../docs/outside.js', 'fetch("https://evil.test")',
    '// node_modules/@goaldy/sdk/dist/chunk-1.mjs', 'x()',
  ].join('\n')
  const lock = { packages: { '': {}, 'node_modules/zod': { version: '3.25.0' }, 'node_modules/@goaldy/sdk': { version: '13.0.0' } } }
  const b = scanBundle(bundle, lock)
  assert.deepEqual(b.packages, ['@goaldy/sdk@13.0.0', 'zod@3.25.0'])
  assert.deepEqual(b.outside, ['../../docs/outside.js'])
  assert.ok(b.hits.some((h) => h.check === 'new-function' && h.module === 'node_modules/zod/v3/external.js'))
  const dir = sample()
  const built = join(dirname(dir), 'built')
  mkdirSync(built)
  writeFileSync(join(built, 'main.js'), bundle)
  writeFileSync(join(built, 'manifest.json'), JSON.stringify({ ...JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8')), minAppVersion: PIN }))
  const r = checkPlugin({ dir, built })
  assert.ok(errors(r).some((f) => f.check === 'bundle-input'))
  assert.ok(r.bundle.hits.length > 0)
})

// ── The plugin's files (SDK 13.1): README, CHANGELOG, doc-assets ──


test('CHANGELOG.md is required, with a ## section for the manifest\'s version', () => {
  const none = checkPlugin({ dir: sample((d) => rmSync(join(d, 'CHANGELOG.md'))) })
  assert.deepEqual(findings(none, 'changelog-missing').map((f) => f.message), ['CHANGELOG.md is missing'])
  const dated = checkPlugin({ dir: sample((d) => changelog(d, `# Changelog\n\n## [${versionOf(d)}] - 2026-12-01\n\n- First.\n`)) })
  assert.deepEqual(errors(dated), [])
  const old = checkPlugin({ dir: sample((d) => changelog(d, '## 0.0.9\n- old\n')) })
  assert.ok(findings(old, 'changelog-version').some((f) => /^CHANGELOG\.md has no ## \S+ section/.test(f.message)))
  const fenced = checkPlugin({ dir: sample((d) => changelog(d, `\`\`\`\n## ${versionOf(d)}\n\`\`\`\n`)) })
  assert.ok(has(fenced, 'changelog-version'), 'a heading inside a code block is code')
})

test('README.md is required', () => {
  const r = checkPlugin({ dir: sample((d) => rmSync(join(d, 'README.md'))) })
  assert.ok(errors(r).some((f) => f.message === 'README.md is missing'))
})

test('each file is held to the SDK\'s limit; the report lists every file and its bytes', () => {
  assert.deepEqual(errors(checkPlugin({ dir: sample((d) => writeFileSync(join(d, 'README.md'), 'x'.repeat(64 * 1024))) })), [])
  const big = checkPlugin({ dir: sample((d) => writeFileSync(join(d, 'README.md'), 'x'.repeat(64 * 1024 + 1))) })
  assert.deepEqual(findings(big, 'file-limit').map((f) => [f.file, f.message]), [['README.md', 'README.md is over 64 kB']])
  const image = checkPlugin({ dir: sample((d) => asset(d, 'big.png', pngOf(200 * 1024 + 1))) })
  assert.ok(findings(image, 'file-limit').some((f) => f.message === 'doc-assets/big.png is over 200 kB'))
  const fake = checkPlugin({ dir: sample((d) => asset(d, 'fake.png', Buffer.from('<svg/>'))) })
  assert.ok(findings(fake, 'file-limit').some((f) => f.message === 'doc-assets/fake.png is not a PNG'))
  const ok = checkPlugin({ dir: sample((d) => { asset(d, 'setup.png', pngOf(200)); writeFileSync(join(d, 'README.he.md'), '# דוגמה\n') }) })
  assert.deepEqual(errors(ok), [], 'a PNG in doc-assets is not taken for a stray binary file')
  assert.deepEqual(ok.files.map((f) => f.path), ['CHANGELOG.md', 'README.he.md', 'README.md', 'destinations.json', 'doc-assets/setup.png'])
  assert.equal(ok.files.find((f) => f.path === 'doc-assets/setup.png').bytes, 200)
})

test('at most 8 pictures, and doc-assets holds only <name>.png', () => {
  const nine = checkPlugin({ dir: sample((d) => { for (let i = 0; i < 9; i++) asset(d, `i${i}.png`) }) })
  assert.ok(findings(nine, 'images-max').some((f) => /9 images under doc-assets\/: at most 8/.test(f.message)), JSON.stringify(nine.findings))
  assert.deepEqual(errors(checkPlugin({ dir: sample((d) => { for (let i = 0; i < 8; i++) asset(d, `i${i}.png`) }) })), [])
  const svg = checkPlugin({ dir: sample((d) => asset(d, 'a.svg', Buffer.from('<svg/>'))) })
  assert.ok(findings(svg, 'doc-assets').some((f) => f.file === 'doc-assets/a.svg'))
  const upper = checkPlugin({ dir: sample((d) => asset(d, 'Setup.png')) })
  assert.ok(has(upper, 'doc-assets'))
  const old = checkPlugin({ dir: sample((d) => { mkdirSync(join(d, 'docs')); writeFileSync(join(d, 'docs', 'a.png'), pngOf()) }) })
  assert.ok(findings(old, 'doc-assets').some((f) => /rename the docs folder to doc-assets/.test(f.message)))
  const notes = checkPlugin({ dir: sample((d) => { mkdirSync(join(d, 'docs')); writeFileSync(join(d, 'docs', 'notes.md'), '# Notes\n') }) })
  assert.ok(!has(notes, 'doc-assets'), 'a docs folder with no picture is the author\'s own')
})

test('a README for English other than README.md, a regional locale, and a name off by case are refused', () => {
  for (const name of ['README.en.md', 'README.pt-BR.md', 'Readme.md', 'changelog.md']) {
    const r = checkPlugin({ dir: sample((d) => writeFileSync(join(d, name), '# x\n')) })
    assert.ok(findings(r, 'plugin-file').some((f) => f.file === name), name)
  }
})

test('at most 16 files a version', () => {
  // The sample's three, and fourteen READMEs: seventeen.
  const r = checkPlugin({ dir: sample((d) => { for (const ll of ['he', 'fr', 'de', 'es', 'it', 'pt', 'ru', 'ar', 'ja', 'ko', 'zh', 'nl', 'pl', 'sv']) writeFileSync(join(d, `README.${ll}.md`), '# x\n') }) })
  assert.ok(findings(r, 'files-max').some((f) => /16 files a version/.test(f.message)), JSON.stringify(r.findings))
})

test('the build lists each packed file with its SHA-256, and packs the very bytes', () => {
  const dir = sample((d) => asset(d, 'setup.png'))
  const out = (name, edit = () => {}) => {
    const b = join(dirname(dir), name)
    const files = {}
    for (const p of ['CHANGELOG.md', 'README.md', 'destinations.json', 'doc-assets/setup.png']) {
      mkdirSync(dirname(join(b, p)), { recursive: true })
      const bytes = readFileSync(join(dir, p))
      writeFileSync(join(b, p), bytes)
      files[p] = sha256(bytes)
    }
    const m = { ...JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8')), minAppVersion: PIN, files }
    edit(m, b)
    writeFileSync(join(b, 'main.js'), '// built')
    writeFileSync(join(b, 'manifest.json'), JSON.stringify(m))
    return b
  }
  assert.deepEqual(errors(checkPlugin({ dir, built: out('good') })), [])
  const none = checkPlugin({ dir, built: out('none', (m) => { delete m.files }) })
  assert.ok(findings(none, 'build-files').some((f) => /lists no files/.test(f.message)))
  const missing = checkPlugin({ dir, built: out('missing', (m) => { delete m.files['README.md'] }) })
  assert.ok(findings(missing, 'build-files').some((f) => /README\.md/.test(f.message)))
  const changed = checkPlugin({ dir, built: out('changed', (_m, b) => writeFileSync(join(b, 'README.md'), '# other\n')) })
  assert.ok(findings(changed, 'build-files').some((f) => /README\.md/.test(f.message)))
})

test('the built minAppVersion is a version not above the pinned SDK: equal or below passes', () => {
  const dir = sample()
  const build = (name, minAppVersion) => {
    const b = join(dirname(dir), name)
    mkdirSync(b)
    const files = {}
    for (const p of ['CHANGELOG.md', 'README.md', 'destinations.json']) { const bytes = readFileSync(join(dir, p)); writeFileSync(join(b, p), bytes); files[p] = sha256(bytes) }
    writeFileSync(join(b, 'main.js'), '// built')
    writeFileSync(join(b, 'manifest.json'), JSON.stringify({ ...JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8')), minAppVersion, files }))
    return b
  }
  const min = (name, v) => checkPlugin({ dir, built: build(name, v) }).findings.filter((f) => f.check === 'build' && f.level === 'error').map((f) => f.message)
  assert.deepEqual(min('equal', PIN), [])
  assert.deepEqual(min('below', '13.0.0'), [], 'a later SDK with no contract change builds an older minAppVersion')
  assert.deepEqual(min('above', '13.2.0'), [`the built minAppVersion 13.2.0 is above the pinned SDK ${PIN}`])
  assert.deepEqual(min('pre', '13.1.0-beta.1'), [], 'a pre-release is below its release')
  for (const [name, v] of [['bad', '13.1'], ['none', undefined], ['num', 13]]) assert.match(min(name, v)[0] ?? '', /is not a version/, String(v))
})
