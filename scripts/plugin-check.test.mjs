// node --test scripts/*.test.mjs
import assert from 'node:assert/strict'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { CODE_RULES, checkPlugin } from './plugin-check.mjs'

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..')
const PIN = '13.0.0'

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

test('the sample, pinned and locked, has no error', () => {
  const r = checkPlugin({ dir: sample() })
  assert.deepEqual(errors(r), [])
  assert.equal(r.status, 'new')
  assert.ok(r.dependencies.includes('esbuild@0.28.2'))
})

test('the committed sample and template fail only on the unpublished SDK', () => {
  for (const name of ['sample', '_template']) {
    const r = checkPlugin({ dir: join(REPO, 'plugins', name) })
    assert.deepEqual(errors(r).map((f) => f.check), ['sdk'], name)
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
    json(d, 'manifest.json', (m) => { m.version = '1.1.0'; m.permissions.push('transactions:write'); m.settings.push({ id: 'password', type: 'secret', required: true }) })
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
