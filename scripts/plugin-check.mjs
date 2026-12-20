#!/usr/bin/env node
/**
 * The automated part of the plugin review (docs/plugins/review.md). Reads one plugin folder, and
 * the same folder on the base branch when there is one; never runs the plugin's code.
 *
 *   node scripts/plugin-check.mjs --plugin plugins/<id> [--base <base checkout>/plugins/<id>] \
 *     [--built <dir> --rebuilt <dir>] [--out <file>]
 *
 * --built and --rebuilt are two `goaldy-plugin build` outputs of the same source in two folders:
 * their hashes go in the report, and they must be equal. Prints (or writes) one JSON report:
 * findings at three levels (`error` fails the check; `warning` and `info` are for the reviewer),
 * what changed since the base (permissions, abilities, destinations, settings, dependencies) and
 * the build's hashes. Exit 1 when a finding is an error.
 */
import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { basename, extname, join, relative } from 'node:path'
import { parseArgs } from 'node:util'
import { pathToFileURL } from 'node:url'
import {
  ABILITIES, EXACT_VERSION, MAIN_MAX_BYTES, MANIFEST_MAX_BYTES, PERMISSIONS, PLUGIN_ID_PATTERN, SDK_PLACEHOLDER, VERSION_PATTERN,
  iconProblem, sha256, versionBelow,
} from './lib/plugin-rules.mjs'

/** npm runs these on install or pack: a plugin has none. */
const LIFECYCLE = ['preinstall', 'install', 'postinstall', 'preprepare', 'prepare', 'postprepare', 'prepublish', 'prepublishOnly', 'prepack', 'postpack', 'dependencies']
/** Packages whose install script is known and never run here (CI installs with --ignore-scripts): the SDK's bundler. */
const INSTALL_SCRIPT_ALLOWED = new Set(['esbuild'])
const CODE = new Set(['.ts', '.mts', '.cts', '.js', '.mjs', '.cjs'])
const TEXT = new Set([...CODE, '.json', '.md', '.txt'])
const SKIP_DIRS = new Set(['node_modules', '.git'])
const HOSTNAME = /^(\*\.)?[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/
const LINE_MAX = 400

/**
 * The forbidden constructs (review.md, "Code"). Each pattern runs over every line of every code
 * file, comments included: a reviewer reads comments too, and code hides in them only to be
 * uncommented later.
 */
export const CODE_RULES = [
  ['error', 'eval', /(?<![\w$.])eval\s*\(/, 'eval: no code built at run time'],
  ['error', 'new-function', /\bnew\s+Function\s*\(|(?<![\w$.])Function\s*\(\s*['"`]/, 'Function from a string: no code built at run time'],
  ['error', 'string-timer', /\bset(?:Timeout|Interval|Immediate)\s*\(\s*['"`]/, 'a timer given a string runs it as code'],
  ['error', 'child-process', /['"`](?:node:)?child_process['"`]/, 'child_process: a plugin starts no program'],
  ['error', 'worker', /['"`](?:node:)?(?:worker_threads|cluster)['"`]/, 'worker_threads or cluster: a plugin starts no thread or process'],
  ['error', 'vm', /['"`](?:node:)?(?:vm|wasi|inspector(?:\/promises)?|repl|v8)['"`]/, 'vm, wasi, inspector, repl or v8: no runtime internals'],
  ['error', 'module', /['"`](?:node:)?module['"`]|\bcreateRequire\b/, 'node:module or createRequire: modules are bundled at build time'],
  ['error', 'binding', /process\s*\.\s*(?:binding|_linkedBinding|dlopen)\b/, 'process.binding or dlopen: no native code'],
  ['error', 'native-addon', /['"`][^'"`\n]*\.node['"`]/, 'a native addon (.node): no native code'],
  ['error', 'wasm', /\bWebAssembly\b/, 'WebAssembly: no compiled code'],
  ['error', 'dynamic-require', /(?<![\w$.])require\s*\(\s*(?!['"][^'"\n]+['"]\s*\))/, 'require of a computed name: every module is named in the source'],
  ['error', 'dynamic-import', /(?<![\w$.])import\s*\(\s*(?!['"][^'"\n]+['"]\s*\))/, 'import of a computed name: every module is named in the source'],
  ['error', 'remote-import', /(?<![\w$.])(?:import|require)\s*\(\s*['"](?:https?|data):/, 'code loaded from an address'],
  ['error', 'script-tag', /\baddScriptTag\b|createElement\s*\(\s*['"]script['"]/, 'a script added to a page from elsewhere'],
  ['warning', 'char-codes', /String\s*\.\s*fromCharCode|(?:\\x[0-9a-fA-F]{2}){6}|(?:\\u[0-9a-fA-F]{4}){6}/, 'text built from character codes or escapes: say what it is'],
  ['warning', 'base64', /\batob\s*\(|['"]base64['"]/, 'decodes or encodes base64: say what and why'],
  ['warning', 'fs', /['"`](?:node:)?fs(?:\/promises)?['"`]/, 'reads or writes files: only inside ctx.tmpDir'],
  ['warning', 'raw-network', /['"`](?:node:)?(?:net|tls|dgram|dns(?:\/promises)?|http|https|http2)['"`]/, 'opens connections without fetch: every destination in destinations.json'],
  ['warning', 'env', /process\s*\.\s*env\b/, 'reads the environment: a plugin is given nothing there'],
  ['warning', 'stdout', /process\s*\.\s*stdout\b/, 'writes stdout: the SDK owns it'],
  ['warning', 'logs-secret', /console\s*\.\s*\w+\s*\([^)\n]*(?:settings|token|password|passwd|secret|otp|cookie)/i, 'may log a sign-in value: never log one'],
  ['info', 'page-code', /\b(?:Runtime\.evaluate|evaluateHandle|evaluateOnNewDocument)\b|\.\$?\$?eval\s*\(|\bpage\s*\.\s*evaluate\b/, 'runs code in the provider\'s page: read what it runs'],
  ['info', 'require', /(?<![\w$.])require\s*\(/, 'require: plugins are ES modules; check what it loads'],
]

const URL_IN_TEXT = /\b(?:https?|wss?):\/\/([A-Za-z0-9.-]+)/g
const LOCAL_HOST = /^(?:localhost|.*\.local|.*\.internal|goaldy|plugin-host|host\.docker\.internal|(?:127|10|0)\.[\d.]+|192\.168\.[\d.]+|172\.(?:1[6-9]|2\d|3[01])\.[\d.]+|169\.254\.[\d.]+|\[?::1\]?)$/i

function walk(dir, root = dir, out = []) {
  for (const name of readdirSync(dir).sort()) {
    const p = join(dir, name)
    const st = statSync(p, { throwIfNoEntry: false })
    if (!st) continue
    if (st.isDirectory()) { if (!SKIP_DIRS.has(name)) walk(p, root, out) } else out.push(relative(root, p))
  }
  return out
}

const isBinary = (b) => b.subarray(0, 8000).includes(0)
const readJson = (p) => JSON.parse(readFileSync(p, 'utf8'))
const tryJson = (p) => { try { return existsSync(p) ? readJson(p) : null } catch { return undefined } }
const setDiff = (a = [], b = []) => ({ added: a.filter((x) => !b.includes(x)).sort(), removed: b.filter((x) => !a.includes(x)).sort() })

/** A folder's content hash: every file's path and bytes, node_modules aside. */
export function treeHash(dir) {
  if (!existsSync(dir)) return null
  const h = createHash('sha256')
  for (const f of walk(dir)) h.update(`${f}\0`).update(readFileSync(join(dir, f))).update('\0')
  return h.digest('hex')
}

function hostMatches(host, entry) {
  return entry.startsWith('*.') ? host === entry.slice(2) || host.endsWith(entry.slice(1)) : host === entry
}

/** Every package the lockfile installs, as `name@version`, with what the review must look at. */
export function lockfilePackages(lock) {
  const out = []
  for (const [path, p] of Object.entries(lock?.packages ?? {})) {
    if (path === '') continue
    const name = p.name ?? path.slice(path.lastIndexOf('node_modules/') + 'node_modules/'.length)
    out.push({ name, version: p.version ?? '?', path, resolved: p.resolved, integrity: p.integrity, link: p.link === true, dev: p.dev === true, installScript: p.hasInstallScript === true })
  }
  return out
}

/**
 * The static report of one plugin folder. `base` is the same folder on the base branch (absent
 * for a new plugin). `template` marks plugins/_template: built and tested, never published, its
 * id not its folder's name.
 */
export function checkPlugin({ dir, base = null, built = null, rebuilt = null }) {
  const folder = basename(dir)
  const template = folder === '_template'
  const findings = []
  const add = (level, check, message, file, line) => findings.push({ level, check, message, ...(file ? { file } : {}), ...(line ? { line } : {}) })

  const manifest = tryJson(join(dir, 'manifest.json'))
  const baseManifest = base ? tryJson(join(base, 'manifest.json')) : null
  const report = {
    id: typeof manifest?.id === 'string' ? manifest.id : folder, folder, template,
    version: typeof manifest?.version === 'string' ? manifest.version : null,
    baseVersion: typeof baseManifest?.version === 'string' ? baseManifest.version : null,
    status: !base || !existsSync(base) ? 'new' : treeHash(dir) === treeHash(base) ? 'unchanged' : 'changed',
    findings, diff: {}, dependencies: [], build: null,
  }

  // ── Layout ──
  for (const f of ['manifest.json', 'package.json', 'destinations.json', 'locales/en.json', 'README.md']) {
    if (!existsSync(join(dir, f))) add('error', 'layout', `${f} is missing`)
  }
  if (!['src/main.ts', 'src/main.js', 'main.ts', 'main.js'].some((f) => existsSync(join(dir, f)))) add('error', 'layout', 'no entry: src/main.ts')
  if (existsSync(join(dir, '.npmrc'))) add('error', 'npmrc', '.npmrc: npm\'s settings are CI\'s, never a plugin\'s (it could change where packages come from)', '.npmrc')
  if (!existsSync(join(dir, 'test')) || !walk(join(dir, 'test')).some((f) => /\.test\.[cm]?[jt]s$/.test(f))) add('error', 'layout', 'no test: test/*.test.ts')
  for (const f of ['dist', 'main.js']) {
    if (existsSync(join(dir, f))) add('error', 'built-output', `${f} is in the folder: CI builds main.js from the source; never commit a build`, f)
  }

  // ── What the template leaves behind ──
  if (!template) {
    const readme = existsSync(join(dir, 'README.md')) ? readFileSync(join(dir, 'README.md'), 'utf8') : ''
    if (readme.startsWith('# Plugin template')) add('error', 'template', 'README.md is the template\'s: say what this plugin is', 'README.md')
  }

  // ── Manifest ──
  if (manifest === undefined) add('error', 'manifest', 'manifest.json is not JSON')
  else if (manifest) {
    if (!PLUGIN_ID_PATTERN.test(String(manifest.id))) add('error', 'manifest', 'id: lowercase letters, digits and dashes, up to 64')
    else if (!template && manifest.id !== folder) add('error', 'manifest', `id "${manifest.id}" is not the folder's name, ${folder}`)
    if (!VERSION_PATTERN.test(String(manifest.version))) add('error', 'manifest', 'version: a version such as 1.2.0')
    if (!template && manifest.author === 'Your name or handle') add('error', 'template', 'author is the template\'s: the person or handle that answers for the plugin', 'manifest.json')
    if ('minAppVersion' in manifest) add('warning', 'manifest', 'minAppVersion is written by the build (the SDK version); leave it out')
    for (const p of manifest.permissions ?? []) if (!PERMISSIONS.includes(p)) add('error', 'manifest', `permission ${p} is not one of ${PERMISSIONS.join(', ')}`)
    for (const r of manifest.requires ?? []) if (!ABILITIES.includes(r)) add('error', 'manifest', `requires ${r}: not an ability (${ABILITIES.join(', ')})`)
    if ((manifest.permissions ?? []).length === 0) add('warning', 'manifest', 'asks no permission: a sync can write nothing')
    if (manifest.maxJobMinutes !== undefined) add('info', 'manifest', `asks ${manifest.maxJobMinutes} minutes a job (15 by default): say why`)
    const icon = typeof manifest.icon === 'string' ? manifest.icon : null
    if (!icon || !existsSync(join(dir, icon))) add('error', 'icon', `the icon ${icon ?? '(none)'} is not in the folder`)
    else {
      const bad = iconProblem(readFileSync(join(dir, icon)))
      if (bad) add('error', 'icon', `${icon} ${bad}`, icon)
    }
  }

  // ── Version ──
  if (report.status === 'changed') {
    if (report.version && report.baseVersion && !versionBelow(report.baseVersion, report.version)) {
      add('error', 'version', `the folder changed and version ${report.version} is not above ${report.baseVersion} on the base branch`)
    }
  }
  if (report.status === 'new' && !template) add('info', 'version', `a new plugin, at ${report.version}`)

  // ── Destinations ──
  const dest = tryJson(join(dir, 'destinations.json'))
  const destOk = dest && Array.isArray(dest.network) && Array.isArray(dest.browser)
  if (dest !== null && !destOk) add('error', 'destinations', 'destinations.json: { "network": [hosts], "browser": [hosts] }')
  const network = destOk ? dest.network : []
  const browser = destOk ? dest.browser : []
  for (const h of [...network, ...browser]) {
    if (typeof h !== 'string' || !HOSTNAME.test(h)) add('error', 'destinations', `"${h}" is not a host name (api.example.com, or *.example.com)`)
    else if (LOCAL_HOST.test(h.replace(/^\*\./, ''))) add('error', 'destinations', `${h} is this machine or its network: a plugin calls only its provider`)
  }
  if (!template) for (const h of [...network, ...browser]) {
    if (typeof h === 'string' && /(^|\.)example\.com$/.test(h)) add('error', 'template', `${h} is the template's example host: name the provider's`, 'destinations.json')
  }
  const needsBrowser = (manifest?.requires ?? []).includes('browser')
  if (needsBrowser && browser.length === 0) add('error', 'destinations', 'requires the browser and names no site it opens (destinations.json "browser")')
  if (!needsBrowser && browser.length > 0) add('error', 'destinations', 'names browser sites but does not require the browser')

  // ── Files and code ──
  const seenHosts = new Set()
  for (const f of existsSync(dir) ? walk(dir) : []) {
    const bytes = readFileSync(join(dir, f))
    const ext = extname(f).toLowerCase()
    if (f === manifest?.icon) continue
    if (isBinary(bytes)) { add('error', 'files', 'a binary file: only the icon may be one', f); continue }
    if (/\.(?:wasm|node|so|dylib|dll|exe)$/i.test(f) || /\.min\.[cm]?js$/i.test(f)) { add('error', 'files', 'compiled or minified code', f); continue }
    if (!TEXT.has(ext)) add('warning', 'files', `an unexpected kind of file (${ext || 'no extension'})`, f)
    if (f === 'package-lock.json') continue
    const text = bytes.toString('utf8')
    const lines = text.split(/\r?\n/)
    if (!CODE.has(ext)) continue
    const isTest = f.startsWith('test/')
    lines.forEach((line, i) => {
      for (const m of line.matchAll(URL_IN_TEXT)) seenHosts.add(m[1].toLowerCase().replace(/\.$/, ''))
      if (line.length > LINE_MAX) add('error', 'obfuscation', `a line of ${line.length} characters: minified or generated code cannot be reviewed`, f, i + 1)
      if (/['"`][A-Za-z0-9+/=_-]{200,}['"`]/.test(line)) add('error', 'obfuscation', 'a long encoded string: say what it is, as readable source', f, i + 1)
      // Tests run only in CI's test job, never in a household: they are held to the errors alone.
      for (const [level, check, re, message] of CODE_RULES) if ((level === 'error' || !isTest) && re.test(line)) add(level, check, message, f, i + 1)
    })
  }
  const declared = [...network, ...browser]
  for (const host of [...seenHosts].sort()) {
    if (host === 'example.com' || host.endsWith('.example.com') || host.endsWith('.example')) {
      if (!declared.some((d) => hostMatches(host, d))) add('warning', 'destinations', `${host} appears in the source and is not in destinations.json`)
      continue
    }
    if (LOCAL_HOST.test(host)) add('error', 'destinations', `${host} appears in the source: a plugin calls only its provider`)
    else if (!declared.some((d) => hostMatches(host, d))) add('error', 'destinations', `${host} appears in the source and is not in destinations.json`)
  }

  // ── package.json ──
  const pkg = tryJson(join(dir, 'package.json'))
  let sdkPin = null
  if (pkg === undefined) add('error', 'package', 'package.json is not JSON')
  else if (pkg) {
    if (pkg.private !== true) add('error', 'package', 'package.json must say "private": true: a plugin is never published to npm')
    for (const s of Object.keys(pkg.scripts ?? {})) {
      if (LIFECYCLE.includes(s)) add('error', 'install-script', `scripts.${s} runs on install: a plugin has no install script`)
      else if (!['test', 'build'].includes(s)) add('info', 'package', `scripts.${s}: say what it is for`)
    }
    for (const field of ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies']) {
      for (const [name, spec] of Object.entries(pkg[field] ?? {})) {
        if (name === '@goaldy/sdk') sdkPin = spec
        if (spec === SDK_PLACEHOLDER && name === '@goaldy/sdk') continue
        if (!EXACT_VERSION.test(String(spec))) add('error', 'pinned', `${field}.${name} is "${spec}": pin one exact version from npm`)
      }
    }
    if (pkg.bundleDependencies || pkg.bundledDependencies) add('error', 'pinned', 'bundled dependencies: every dependency comes from npm, by the lockfile')
    if (pkg.overrides) add('warning', 'pinned', 'overrides: say why each is needed')
    if (sdkPin === null) add('error', 'sdk', '@goaldy/sdk is not a dependency')
    else if (sdkPin === SDK_PLACEHOLDER) add('error', 'sdk', `@goaldy/sdk is pinned at ${SDK_PLACEHOLDER}: the SDK is not on npm yet, so nothing can be installed or built here (docs/plugins/authoring.md, "Before the SDK is on npm")`)
  }
  report.sdk = sdkPin

  // ── Lockfile ──
  const lock = tryJson(join(dir, 'package-lock.json'))
  const baseLock = base ? tryJson(join(base, 'package-lock.json')) : null
  if (lock === undefined) add('error', 'lockfile', 'package-lock.json is not JSON')
  else if (lock === null) { if (sdkPin !== SDK_PLACEHOLDER) add('error', 'lockfile', 'package-lock.json is missing: commit the lockfile npm install wrote') }
  else {
    if (!(lock.lockfileVersion >= 2)) add('error', 'lockfile', 'package-lock.json is older than lockfileVersion 2: run npm install with npm 9 or later')
    const root = lock.packages?.[''] ?? {}
    for (const field of ['dependencies', 'devDependencies']) {
      if (JSON.stringify(root[field] ?? {}) !== JSON.stringify(pkg?.[field] ?? {})) add('error', 'lockfile', `package-lock.json's ${field} differ from package.json's: run npm install`)
    }
    const pkgs = lockfilePackages(lock)
    for (const p of pkgs) {
      if (p.link) { add('error', 'lockfile', `${p.path} is a link to a folder: every dependency comes from npm`); continue }
      // The address npm gives that very package: an alias (`npm:other@1.0.0`) or a tarball from
      // anywhere else lands under the name without being it.
      const at = p.path.slice(p.path.lastIndexOf('node_modules/') + 'node_modules/'.length)
      const expected = `https://registry.npmjs.org/${at}/-/${at.split('/').pop()}-${p.version}.tgz`
      if (p.name !== at) add('error', 'lockfile', `${at} is installed from the package ${p.name}: an alias; name the package itself`)
      else if (p.resolved !== expected) add('error', 'lockfile', `${p.name}@${p.version} is not from registry.npmjs.org at its own address (${p.resolved ?? 'no address'})`)
      if (!/^sha512-/.test(p.integrity ?? '')) add('error', 'lockfile', `${p.name}@${p.version} has no sha512 integrity`)
      if (p.installScript) {
        if (INSTALL_SCRIPT_ALLOWED.has(p.name)) add('info', 'install-script', `${p.name}@${p.version} has an install script (the SDK's bundler; CI never runs it)`)
        else add('error', 'install-script', `${p.name}@${p.version} has an install script: no dependency may need one`)
      }
    }
    report.dependencies = pkgs.map((p) => `${p.name}@${p.version}`).sort()
    const before = lockfilePackages(baseLock).map((p) => `${p.name}@${p.version}`)
    report.diff.dependencies = setDiff(report.dependencies, base ? before : [])
  }

  // ── What changed since the base ──
  const secretIds = (m) => (m?.settings ?? []).filter((s) => s?.type === 'secret').map((s) => String(s.id))
  const settingIds = (m) => (m?.settings ?? []).map((s) => `${s?.id}:${s?.type}`)
  const baseDest = base ? tryJson(join(base, 'destinations.json')) : null
  report.diff.permissions = setDiff(manifest?.permissions, baseManifest?.permissions)
  report.diff.requires = setDiff(manifest?.requires, baseManifest?.requires)
  report.diff.network = setDiff(network, baseDest?.network)
  report.diff.browser = setDiff(browser, baseDest?.browser)
  report.diff.settings = setDiff(settingIds(manifest), settingIds(baseManifest))
  report.diff.secretSettings = setDiff(secretIds(manifest), secretIds(baseManifest))
  const asks = [...report.diff.permissions.added, ...report.diff.requires.added, ...report.diff.network.added, ...report.diff.browser.added]
  if (report.status === 'changed' && asks.length > 0) {
    add('warning', 'new-reach', `this version asks more than ${report.baseVersion} did (${asks.join(', ')}): the release notes must say so to the household`)
  }

  // ── The build ──
  if (built) {
    const b = buildInfo(built, manifest, sdkPin, add)
    const r = rebuilt ? buildInfo(rebuilt, manifest, sdkPin, () => {}) : null
    report.build = { ...b, reproducible: r ? r.sha256Main === b.sha256Main && r.sha256Manifest === b.sha256Manifest : null }
    if (r && !report.build.reproducible) add('error', 'reproducible', 'two builds of the same source differ: the published main.js must be reproducible from source')
  }
  return report
}

function buildInfo(dir, manifest, sdkPin, add) {
  const mainPath = join(dir, 'main.js')
  const manifestPath = join(dir, 'manifest.json')
  if (!existsSync(mainPath) || !existsSync(manifestPath)) { add('error', 'build', 'the build wrote no main.js or manifest.json'); return { sha256Main: null, sha256Manifest: null } }
  const main = readFileSync(mainPath)
  const mf = readFileSync(manifestPath)
  if (main.length > MAIN_MAX_BYTES) add('error', 'build', `main.js is ${main.length} bytes, over the host's ${MAIN_MAX_BYTES}`)
  if (mf.length > MANIFEST_MAX_BYTES) add('error', 'build', `manifest.json is ${mf.length} bytes, over the host's ${MANIFEST_MAX_BYTES}`)
  const out = JSON.parse(mf.toString('utf8'))
  if (out.id !== manifest?.id || out.version !== manifest?.version) add('error', 'build', 'the built manifest names another id or version')
  if (sdkPin && sdkPin !== SDK_PLACEHOLDER && out.minAppVersion !== sdkPin) add('error', 'build', `the built minAppVersion ${out.minAppVersion} is not the pinned SDK ${sdkPin}`)
  return { sha256Main: sha256(main), sha256Manifest: sha256(mf), bytesMain: main.length, bytesManifest: mf.length, minAppVersion: out.minAppVersion ?? null }
}

function main() {
  const { values } = parseArgs({ options: { plugin: { type: 'string' }, base: { type: 'string' }, built: { type: 'string' }, rebuilt: { type: 'string' }, out: { type: 'string' } } })
  if (!values.plugin) { process.stderr.write('Usage: plugin-check.mjs --plugin <dir> [--base <dir>] [--built <dir> --rebuilt <dir>] [--out <file>]\n'); process.exit(2) }
  const report = checkPlugin({ dir: values.plugin, base: values.base ?? null, built: values.built ?? null, rebuilt: values.rebuilt ?? null })
  const json = `${JSON.stringify(report, null, 2)}\n`
  if (values.out) writeFileSync(values.out, json); else process.stdout.write(json)
  for (const f of report.findings) {
    const where = f.file ? ` ${f.file}${f.line ? `:${f.line}` : ''}` : ''
    process.stderr.write(`${f.level} ${report.folder} [${f.check}]${where}: ${f.message}\n`)
  }
  process.exit(report.findings.some((f) => f.level === 'error') ? 1 : 0)
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main()
