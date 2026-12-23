#!/usr/bin/env node
/**
 * The automated part of the plugin review (docs/plugins/review.md). Reads one plugin folder, and
 * the same folder on the base branch when there is one; never runs the plugin's code.
 *
 *   node scripts/plugin-check.mjs --plugin plugins/<id> [--base <base checkout>/plugins/<id>] \
 *     [--built <dir> --rebuilt <dir>] [--out <file>] [--json]
 *
 * --built and --rebuilt are two `goaldy-plugin build` outputs of the same source in two folders:
 * their hashes go in the report, and they must be equal; the built main.js is scanned too, and the
 * built manifest's `files` must list each of the folder's plugin files with its SHA-256.
 * The plugin's files (README.md, CHANGELOG.md, doc-assets/*.png: lib/plugin-files.mjs) are held to
 * the SDK's rules, official and community plugins alike, the template and the sample too.
 * The report (written to --out, or printed with --json) holds findings at three levels (`error`
 * fails the check; `warning` and `info` are for the reviewer), what changed since the base
 * (permissions, abilities, destinations, settings, dependencies), the build's hashes and what the
 * bundle holds. The findings and a one-line verdict, last, are printed for a person. Exit 1 when a
 * finding is an error.
 *
 * It fails closed: a check that throws is an error finding (check-failed), never a missing report.
 * What it cannot see: computed property access, indirect eval, anything obfuscated, what a
 * dependency does. It prompts the reviewer, who reads the source and the dependency list; it is
 * never a verdict.
 */
import { createHash } from 'node:crypto'
import { existsSync, lstatSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { builtinModules } from 'node:module'
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { parseArgs } from 'node:util'
import { pathToFileURL } from 'node:url'
import { VERSION_PATTERN } from '@goaldy/sdk'
import {
  ABILITIES, EXACT_VERSION, MAIN_MAX_BYTES, MANIFEST_MAX_BYTES, PERMISSIONS, PLUGIN_ID_PATTERN, SDK_PLACEHOLDER,
  iconProblem, sha256, versionBelow,
} from './lib/plugin-rules.mjs'
import {
  ASSETS_DIR, changelogSections, isImagePath, isPluginFilePath, packedName, pluginFileProblem, pluginFilesProblem,
} from './lib/plugin-files.mjs'
import { fitPluginReport, validPluginReport } from './lib/report-shape.mjs'

/** npm runs these on install or pack: a plugin has none. */
const LIFECYCLE = ['preinstall', 'install', 'postinstall', 'preprepare', 'prepare', 'postprepare', 'prepublish', 'prepublishOnly', 'prepack', 'postpack', 'dependencies']
/** Packages whose install script is known and never run here (CI installs with --ignore-scripts): the SDK's bundler. */
const INSTALL_SCRIPT_ALLOWED = new Set(['esbuild'])
/** Every extension esbuild resolves and bundles as code. */
const CODE = new Set(['.ts', '.mts', '.cts', '.tsx', '.js', '.mjs', '.cjs', '.jsx'])
const TEXT = new Set([...CODE, '.json', '.md', '.txt'])
const PLAIN_NAMES = new Set(['LICENSE', 'LICENCE', 'NOTICE'])
const SKIP_DIRS = new Set(['node_modules', '.git'])
const BUILTIN = new Set(builtinModules)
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

/**
 * Every plain file below `dir`, by lstat: a symbolic link is never followed, only listed in
 * `links`; `modules` lists each node_modules folder found (skipped).
 */
function scan(dir, root = dir, out = { files: [], links: [], modules: [] }) {
  for (const name of readdirSync(dir).sort()) {
    const p = join(dir, name)
    const st = lstatSync(p, { throwIfNoEntry: false })
    if (!st) continue
    const rel = relative(root, p).split(sep).join('/')
    if (st.isSymbolicLink()) out.links.push(rel)
    else if (st.isDirectory()) { if (name === 'node_modules') out.modules.push(rel); else if (!SKIP_DIRS.has(name)) scan(p, root, out) } else if (st.isFile()) out.files.push(rel)
    else out.links.push(rel)
  }
  return out
}
const walk = (dir) => scan(dir).files

const isBinary = (b) => b.subarray(0, 8000).includes(0)
const readJson = (p) => JSON.parse(readFileSync(p, 'utf8'))
const tryJson = (p) => { try { return existsSync(p) ? readJson(p) : null } catch { return undefined } }
const asList = (v) => (Array.isArray(v) ? v : [])
const setDiff = (a, b) => { a = asList(a); b = asList(b); return { added: a.filter((x) => !b.includes(x)).sort(), removed: b.filter((x) => !a.includes(x)).sort() } }
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)

/** The import specifiers a line of source names, when the line is an import, an export from, a require or an import(). */
const IMPORT_LINE = /^\s*(?:import\b|export\b[^'"`]*\bfrom\b|\}\s*from\b)|\b(?:require|import)\s*\(/
const SPECIFIERS = /(?:\bfrom\s*|\bimport\s*|\b(?:require|import)\s*\(\s*)['"]([^'"\n]+)['"]/g
const packageOf = (spec) => (spec.startsWith('@') ? spec.split('/').slice(0, 2).join('/') : spec.split('/')[0])

/** Why an import is refused, or null: only the plugin's own files, Node's modules and declared dependencies. */
function importProblem(spec, fromFile, dir, declared) {
  if (spec.startsWith('./') || spec.startsWith('../') || spec === '.' || spec === '..') {
    const target = resolve(dirname(join(dir, fromFile)), spec)
    const rel = relative(resolve(dir), target)
    if (rel.startsWith('..') || isAbsolute(rel)) return `${spec} is outside the plugin folder: a plugin bundles only its own files and its dependencies`
    if (rel.split(sep).includes('node_modules')) return `${spec} reaches into node_modules by path: import the package by its name`
    return null
  }
  if (isAbsolute(spec) || /^[a-z]+:/i.test(spec) && !spec.startsWith('node:')) return `${spec} is an absolute path or an address: a plugin bundles only its own files and its dependencies`
  if (spec.startsWith('#')) return `${spec} is a package.json import map: name the file or the package`
  if (spec.startsWith('node:') || BUILTIN.has(spec) || BUILTIN.has(spec.split('/')[0])) return null
  return declared.has(packageOf(spec)) ? null : `${packageOf(spec)} is not a dependency in package.json: declare it, pinned`
}

/** A module path from one of esbuild's `// <path>` markers: one per bundled input. */
const BUNDLE_INPUT = /^\/\/ (\S+)$/

/**
 * What a built main.js holds, from esbuild's `// <path>` marker before each input: the inputs, the
 * packages (with the lockfile's versions), any input outside the plugin folder, and where the code
 * rules match. The rules' hits are for a human look: a dependency may use what a plugin may not.
 */
export function scanBundle(text, lock = null, dir = null) {
  const inputs = []
  const hits = new Map()
  let module = '(start)'
  for (const line of text.split(/\r?\n/)) {
    const m = BUNDLE_INPUT.exec(line)
    if (m && /[./]/.test(m[1])) { module = m[1]; inputs.push(module); continue }
    for (const [level, check, re] of CODE_RULES) {
      if (level === 'info' || !re.test(line)) continue
      const key = `${check}\0${module}`
      hits.set(key, (hits.get(key) ?? 0) + 1)
    }
  }
  const packages = new Set()
  for (const input of inputs) {
    const at = input.lastIndexOf('node_modules/')
    if (at < 0) continue
    const rest = input.slice(at + 'node_modules/'.length).split('/')
    const name = rest[0].startsWith('@') ? `${rest[0]}/${rest[1]}` : rest[0]
    const path = `${input.slice(0, at)}node_modules/${name}`
    // The lockfile's version; without one (an uninstalled pin), the installed package's own.
    let version = lock?.packages?.[path]?.version ?? lock?.packages?.[`node_modules/${name}`]?.version
    if (!version && dir) {
      const file = join(dir, path, 'package.json')
      const st = lstatSync(file, { throwIfNoEntry: false })
      if (st?.isFile()) { const v = tryJson(file)?.version; if (typeof v === 'string') version = v.slice(0, 40) }
    }
    packages.add(`${name}@${version ?? '?'}`)
  }
  const outside = inputs.filter((i) => i.startsWith('../') || i.startsWith('/') || /^[A-Za-z]:/.test(i))
  return {
    inputs: inputs.length,
    packages: [...packages].sort(),
    outside: [...new Set(outside)],
    hits: [...hits].map(([k, count]) => { const [check, mod] = k.split('\0'); return { check, module: mod, count } }).slice(0, 200),
  }
}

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

  const self = lstatSync(dir, { throwIfNoEntry: false })
  if (!self || self.isSymbolicLink() || !self.isDirectory()) {
    add('error', self?.isSymbolicLink() ? 'symlink' : 'layout', self?.isSymbolicLink() ? 'the plugin folder is a symbolic link: only a plain folder can be a plugin' : 'the plugin folder is not a folder')
    return { id: folder, folder, template, version: null, baseVersion: null, status: 'new', findings, diff: {}, dependencies: [], build: null, treeHash: null }
  }
  const tree = scan(dir)
  for (const l of tree.links) add('error', 'symlink', 'a symbolic link (or another special file): a plugin folder holds plain files only, and the check follows no link', l)

  let manifest = tryJson(join(dir, 'manifest.json'))
  if (manifest === null && existsSync(join(dir, 'manifest.json'))) manifest = 1
  if (manifest !== null && manifest !== undefined && !isObject(manifest)) { add('error', 'manifest', 'manifest.json is not a JSON object'); manifest = {} }
  const baseManifest = base ? tryJson(join(base, 'manifest.json')) : null
  const report = {
    id: typeof manifest?.id === 'string' && manifest.id.length <= 80 ? manifest.id : folder, folder, template, treeHash: treeHash(dir),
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
  if (!tree.files.some((f) => /^test\/.*\.test\.[cm]?[jt]sx?$/.test(f))) add('error', 'layout', 'no test: test/*.test.ts')
  for (const f of ['dist', 'main.js']) {
    if (existsSync(join(dir, f))) add('error', 'built-output', `${f} is in the folder: CI builds main.js from the source; never commit a build`, f)
  }

  // ── What the template leaves behind ──
  if (!template) {
    const readme = existsSync(join(dir, 'README.md')) ? readFileSync(join(dir, 'README.md'), 'utf8') : ''
    // The template's README is a skeleton of a plugin's page that says so in its first paragraph.
    if (readme.startsWith('# Plugin template') || readme.includes('Plugin template: replace') || readme.includes('Balances from My Provider, once or twice a day.')) add('error', 'template', 'README.md is the template\'s: say what this plugin is', 'README.md')
  }

  // ── The plugin's files: its page in Goaldy ──
  report.files = pluginFiles(dir, tree, manifest, add)

  // ── Manifest ──
  if (manifest === undefined) add('error', 'manifest', 'manifest.json is not JSON')
  else if (manifest) {
    if (!PLUGIN_ID_PATTERN.test(String(manifest.id))) add('error', 'manifest', 'id: lowercase letters, digits and dashes, up to 64')
    else if (!template && manifest.id !== folder) add('error', 'manifest', `id "${manifest.id}" is not the folder's name, ${folder}`)
    if (!VERSION_PATTERN.test(String(manifest.version))) add('error', 'manifest', 'version: a version such as 1.2.0')
    if (!template && manifest.author === 'Your name or handle') add('error', 'template', 'author is the template\'s: the person or handle that answers for the plugin', 'manifest.json')
    if ('minAppVersion' in manifest) add('warning', 'manifest', 'minAppVersion is written by the build (the SDK version); leave it out')
    for (const key of ['permissions', 'requires', 'settings']) {
      if (manifest[key] !== undefined && !Array.isArray(manifest[key])) add('error', 'manifest', `${key} is not a list`)
    }
    if (asList(manifest.settings).some((x) => !isObject(x))) add('error', 'manifest', 'every setting is an object: { "id", "type", "required" }')
    for (const p of asList(manifest.permissions)) if (!PERMISSIONS.includes(p)) add('error', 'manifest', `permission ${String(p).slice(0, 80)} is not one of ${PERMISSIONS.join(', ')}`)
    for (const r of asList(manifest.requires)) if (!ABILITIES.includes(r)) add('error', 'manifest', `requires ${String(r).slice(0, 80)}: not an ability (${ABILITIES.join(', ')})`)
    if (asList(manifest.permissions).length === 0) add('warning', 'manifest', 'asks no permission: a sync can write nothing')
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
  // The SDK does not export destinations.json's shape (its schema needs zod), so the check reads
  // it itself, kept to what the review needs: two lists of host names. The build applies the SDK's
  // full schema (its 50 hosts a list) in CI.
  const dest = tryJson(join(dir, 'destinations.json'))
  const destOk = dest && Array.isArray(dest.network) && Array.isArray(dest.browser)
  if (dest !== null && !destOk) add('error', 'destinations', 'destinations.json: { "network": [hosts], "browser": [hosts] }')
  const network = destOk ? dest.network : []
  const browser = destOk ? dest.browser : []
  for (const h of [...network, ...browser]) {
    if (typeof h !== 'string' || !HOSTNAME.test(h)) add('error', 'destinations', `"${String(typeof h === 'string' ? h : JSON.stringify(h)).slice(0, 120)}" is not a host name (api.example.com, or *.example.com)`)
    else if (LOCAL_HOST.test(h.replace(/^\*\./, ''))) add('error', 'destinations', `${h} is this machine or its network: a plugin calls only its provider`)
  }
  if (!template) for (const h of [...network, ...browser]) {
    if (typeof h === 'string' && /(^|\.)example\.com$/.test(h)) add('error', 'template', `${h} is the template's example host: name the provider's`, 'destinations.json')
  }
  const needsBrowser = asList(manifest?.requires).includes('browser')
  if (needsBrowser && browser.length === 0) add('error', 'destinations', 'requires the browser and names no site it opens (destinations.json "browser")')
  if (!needsBrowser && browser.length > 0) add('error', 'destinations', 'names browser sites but does not require the browser')

  // ── Files and code ──
  const seenHosts = new Set()
  const pkgEarly = tryJson(join(dir, 'package.json'))
  const declaredPackages = new Set(isObject(pkgEarly) ? ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies'].flatMap((k) => Object.keys(isObject(pkgEarly[k]) ? pkgEarly[k] : {})) : [])
  if (isObject(pkgEarly) && (pkgEarly.imports !== undefined || pkgEarly.browser !== undefined)) add('error', 'import', 'package.json "imports" or "browser" remaps modules at build time: name each file or package as it is', 'package.json')
  for (const f of ['tsconfig.json', 'jsconfig.json']) {
    const c = tryJson(join(dir, f))
    if (c === undefined || (isObject(c) && (c.extends !== undefined || (isObject(c.compilerOptions) && (c.compilerOptions.paths !== undefined || c.compilerOptions.baseUrl !== undefined))))) {
      add('error', 'import', `${f} with paths, baseUrl or extends changes what the build bundles: leave them out`, f)
    }
  }
  for (const f of tree.files) {
    const bytes = readFileSync(join(dir, f))
    const ext = extname(f).toLowerCase()
    if (f === manifest?.icon) continue
    if (f.startsWith(`${ASSETS_DIR}/`)) continue // the plugin's pictures: held to their own rules above
    if (isBinary(bytes)) {
      // A picture in docs/ is one left from before doc-assets/: say where it goes, once.
      if (/^docs\/[^/]+\.png$/i.test(f)) add('error', 'doc-assets', `a plugin's pictures live in ${ASSETS_DIR}/; rename the ${f.split('/')[0]} folder to ${ASSETS_DIR}`, f)
      else add('error', 'files', 'a binary file: only the icon may be one', f)
      continue
    }
    if (/\.(?:wasm|node|so|dylib|dll|exe)$/i.test(f) || /\.min\.[cm]?js$/i.test(f)) { add('error', 'files', 'compiled or minified code', f); continue }
    if (!TEXT.has(ext) && !PLAIN_NAMES.has(basename(f))) { add('error', 'files', `a kind of file the check does not read (${ext || 'no extension'}): source, JSON, Markdown or the icon only`, f); continue }
    if (f === 'package-lock.json') continue
    const text = bytes.toString('utf8')
    const lines = text.split(/\r?\n/)
    if (!CODE.has(ext)) continue
    const isTest = f.startsWith('test/')
    lines.forEach((line, i) => {
      for (const m of line.matchAll(URL_IN_TEXT)) seenHosts.add(m[1].toLowerCase().replace(/\.$/, ''))
      if (!isTest && IMPORT_LINE.test(line)) {
        for (const m of line.matchAll(SPECIFIERS)) {
          const bad = importProblem(m[1], f, dir, declaredPackages)
          if (bad) add('error', 'import', bad, f, i + 1)
        }
      }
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
  let pkg = pkgEarly
  let sdkPin = null
  if (pkg === undefined) add('error', 'package', 'package.json is not JSON')
  else if (pkg !== null && !isObject(pkg)) { add('error', 'package', 'package.json is not a JSON object'); pkg = null }
  else if (pkg) {
    if (pkg.private !== true) add('error', 'package', 'package.json must say "private": true: a plugin is never published to npm')
    for (const s of Object.keys(isObject(pkg.scripts) ? pkg.scripts : {})) {
      if (LIFECYCLE.includes(s)) add('error', 'install-script', `scripts.${s} runs on install: a plugin has no install script`)
      else if (!['test', 'build'].includes(s)) add('info', 'package', `scripts.${s}: say what it is for`)
    }
    for (const field of ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies']) {
      for (const [name, spec] of Object.entries(isObject(pkg[field]) ? pkg[field] : {})) {
        if (name === '@goaldy/sdk') sdkPin = spec
        if (spec === SDK_PLACEHOLDER && name === '@goaldy/sdk') continue
        if (!EXACT_VERSION.test(String(spec))) add('error', 'pinned', `${field}.${name} is "${spec}": pin one exact version from npm`)
      }
    }
    if (pkg.bundleDependencies || pkg.bundledDependencies) add('error', 'pinned', 'bundled dependencies: every dependency comes from npm, by the lockfile')
    if (pkg.overrides) add('warning', 'pinned', 'overrides: say why each is needed')
    if (sdkPin === null) add('error', 'sdk', '@goaldy/sdk is not a dependency')
    else if (sdkPin === SDK_PLACEHOLDER) add('error', 'sdk', `@goaldy/sdk is pinned at ${SDK_PLACEHOLDER}: expected until the SDK is on npm (authoring.md, "The SDK on npm")`)
  }
  report.sdk = sdkPin

  // ── Lockfile ──
  let lock = tryJson(join(dir, 'package-lock.json'))
  if (lock !== null && lock !== undefined && !isObject(lock)) { add('error', 'lockfile', 'package-lock.json is not a JSON object'); lock = null }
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
  const secretIds = (m) => asList(m?.settings).filter((s) => s?.type === 'secret').map((s) => String(s.id))
  const settingIds = (m) => asList(m?.settings).map((s) => `${s?.id}:${s?.type}`)
  const baseDestRaw = base ? tryJson(join(base, 'destinations.json')) : null
  const baseDest = isObject(baseDestRaw) ? baseDestRaw : null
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
    const b = buildInfo(built, manifest, sdkPin, add, report.files)
    const r = rebuilt ? buildInfo(rebuilt, manifest, sdkPin, () => {}) : null
    report.build = { ...b, reproducible: r ? r.sha256Main === b.sha256Main && r.sha256Manifest === b.sha256Manifest : null }
    if (r && !report.build.reproducible) add('error', 'reproducible', 'two builds of the same source differ: the published main.js must be reproducible from source')
    const mainPath = join(built, 'main.js')
    if (existsSync(mainPath)) {
      report.bundle = scanBundle(readFileSync(mainPath, 'utf8'), lock, dir)
      for (const o of report.bundle.outside.slice(0, 20)) add('error', 'bundle-input', `the build bundled ${o}, outside the plugin folder`)
      const n = report.bundle.hits.reduce((s, h) => s + h.count, 0)
      add('info', 'bundle', `main.js bundles ${report.bundle.inputs} files from ${report.bundle.packages.length} packages; ${n} lines match a code rule and need a human look (most are in dependencies)`)
    }
  }
  return fitPluginReport(report)
}

/** checkPlugin, failing closed: anything it throws is an error report, never no report. */
export function checkPluginSafely(opts, check = checkPlugin) {
  try {
    const r = check(opts)
    if (validPluginReport(r)) return r
    throw new Error('the report is not in the shape the renderer reads')
  } catch (e) {
    const folder = basename(opts.dir).slice(0, 80)
    const why = `${e?.name ?? 'Error'}: ${String(e?.message ?? e)}`.slice(0, 300)
    return {
      id: folder, folder, template: folder === '_template', version: null, baseVersion: null, status: 'new', treeHash: null,
      findings: [{ level: 'error', check: 'check-failed', message: `the check itself failed (${why}): treat the plugin as failing until it runs` }],
      diff: {}, dependencies: [], build: null,
    }
  }
}

/** The findings for a person, one a line, and the verdict last. */
export function summary(report) {
  const lines = report.findings.map((f) => `${f.level} [${f.check}]${f.file ? ` ${f.file}${f.line ? `:${f.line}` : ''}` : ''}: ${f.message}`)
  const errs = report.findings.filter((f) => f.level === 'error')
  const warns = report.findings.filter((f) => f.level === 'warning').length
  const w = `${warns} warning${warns === 1 ? '' : 's'}`
  if (errs.length === 0) lines.push(`${report.folder}: passes, ${w}`)
  else if (errs.every((f) => f.check === 'sdk' && report.sdk === SDK_PLACEHOLDER)) lines.push(`${report.folder}: FAILS only on the unpublished SDK pin (expected until @goaldy/sdk is on npm), ${w}`)
  else lines.push(`${report.folder}: FAILS, ${errs.length} error${errs.length === 1 ? '' : 's'}, ${w}`)
  return lines
}

/**
 * The folder's plugin files (lib/plugin-files.mjs), each held to the SDK's rules: what the build
 * packs, read without installing anything. Returns `[{ path, bytes, sha256 }]`, sorted; the
 * report keeps the path and the bytes.
 */
function pluginFiles(dir, tree, manifest, add) {
  for (const name of readdirSync(dir).sort()) {
    const expected = packedName(name)
    if (expected !== null && expected !== name) add('error', 'plugin-file', `${name}: name it ${expected}, as Goaldy reads it on every system`, name)
  }
  // Which files are read is the build's choice (the top-level README*.md, CHANGELOG.md and
  // destinations.json, and all of doc-assets/); whether each one may ship is the SDK's.
  const paths = tree.files.filter((f) => (!f.includes('/') && (/^README(?:\.[^/]*)?\.md$/.test(f) || f === 'CHANGELOG.md' || f === 'destinations.json')) || isImagePath(f))
  const all = {}
  const out = []
  let refused = false
  for (const path of paths) {
    const bytes = readFileSync(join(dir, path))
    all[path] = bytes
    const problem = pluginFileProblem(path, bytes)
    if (problem !== null) {
      // The SDK's words; the check's name says which kind of rule it is.
      const kind = isPluginFilePath(path) ? 'file-limit' : isImagePath(path) ? 'doc-assets' : 'plugin-file'
      add('error', kind, problem, path)
      refused = true
      continue
    }
    out.push({ path, bytes: bytes.length, sha256: sha256(bytes) })
  }
  // Each file passed: what is left of the SDK's verdict on the set is a count.
  const counts = refused ? null : pluginFilesProblem(all)
  if (counts !== null) add('error', /images/.test(counts) ? 'images-max' : 'files-max', counts)
  const changelog = join(dir, 'CHANGELOG.md')
  if (!existsSync(changelog)) add('error', 'changelog-missing', 'CHANGELOG.md is missing')
  else if (typeof manifest?.version === 'string' && !changelogSections(readFileSync(changelog, 'utf8')).some((c) => c.version === manifest.version)) {
    add('error', 'changelog-version', `CHANGELOG.md has no ## ${manifest.version.slice(0, 80)} section: add one for the version manifest.json names`, 'CHANGELOG.md')
  }
  return out
}

/**
 * The built manifest's `files` against the folder's: the same paths, each SHA-256 the source
 * file's, and each file in the output holding those very bytes.
 */
function builtFilesProblems(dir, out, files, add) {
  const listed = isObject(out.files) ? out.files : null
  if (files.length > 0 && listed === null) {
    add('error', 'build-files', 'the built manifest lists no files: README.md and CHANGELOG.md reach Goaldy only from @goaldy/sdk 13.1.0 on; pin it')
    return
  }
  const want = Object.fromEntries(files.map((f) => [f.path, f.sha256]))
  for (const path of [...new Set([...Object.keys(want), ...Object.keys(listed ?? {})])].sort()) {
    if (!(path in want)) { add('error', 'build-files', `the built manifest lists ${path.slice(0, 120)}, which the folder does not ship`); continue }
    if (listed[path] !== want[path]) { add('error', 'build-files', `the built manifest gives ${path} another SHA-256 than the folder's file`, path); continue }
    const st = lstatSync(join(dir, path), { throwIfNoEntry: false })
    if (!st?.isFile() || sha256(readFileSync(join(dir, path))) !== want[path]) add('error', 'build-files', `the build output's ${path} is not the folder's file`, path)
  }
}

function buildInfo(dir, manifest, sdkPin, add, files = []) {
  const mainPath = join(dir, 'main.js')
  const manifestPath = join(dir, 'manifest.json')
  if (!existsSync(mainPath) || !existsSync(manifestPath)) { add('error', 'build', 'the build wrote no main.js or manifest.json'); return { sha256Main: null, sha256Manifest: null } }
  let out
  try { out = JSON.parse(readFileSync(manifestPath, 'utf8')) } catch { out = null }
  if (!isObject(out)) { add('error', 'build', 'the built manifest.json is not a JSON object'); return { sha256Main: null, sha256Manifest: null } }
  const main = readFileSync(mainPath)
  const mf = readFileSync(manifestPath)
  if (main.length > MAIN_MAX_BYTES) add('error', 'build', `main.js is ${main.length} bytes, over the host's ${MAIN_MAX_BYTES}`)
  if (mf.length > MANIFEST_MAX_BYTES) add('error', 'build', `manifest.json is ${mf.length} bytes, over the host's ${MANIFEST_MAX_BYTES}`)
  if (out.id !== manifest?.id || out.version !== manifest?.version) add('error', 'build', 'the built manifest names another id or version')
  // minAppVersion is the release the contract last changed in, so it may be below the pinned SDK
  // (13.1.1 builds 13.1.0), never above it.
  if (sdkPin && sdkPin !== SDK_PLACEHOLDER && VERSION_PATTERN.test(String(sdkPin))) {
    const min = out.minAppVersion
    if (typeof min !== 'string' || !VERSION_PATTERN.test(min)) add('error', 'build', `the built minAppVersion ${JSON.stringify(min ?? null).slice(0, 80)} is not a version`)
    else if (versionBelow(sdkPin, min)) add('error', 'build', `the built minAppVersion ${min} is above the pinned SDK ${sdkPin}`)
  }
  builtFilesProblems(dir, out, files, add)
  return { sha256Main: sha256(main), sha256Manifest: sha256(mf), bytesMain: main.length, bytesManifest: mf.length, minAppVersion: out.minAppVersion ?? null }
}

function main() {
  const { values } = parseArgs({ options: { plugin: { type: 'string' }, base: { type: 'string' }, built: { type: 'string' }, rebuilt: { type: 'string' }, out: { type: 'string' }, json: { type: 'boolean' } } })
  if (!values.plugin) { process.stderr.write('Usage: plugin-check.mjs --plugin <dir> [--base <dir>] [--built <dir> --rebuilt <dir>] [--out <file>] [--json]\n'); process.exit(2) }
  const report = checkPluginSafely({ dir: values.plugin, base: values.base ?? null, built: values.built ?? null, rebuilt: values.rebuilt ?? null })
  const json = `${JSON.stringify(report, null, 2)}\n`
  if (values.out) writeFileSync(values.out, json)
  const human = `${summary(report).join('\n')}\n`
  if (values.json) { process.stdout.write(json); process.stderr.write(human) } else process.stdout.write(human)
  process.exit(report.findings.some((f) => f.level === 'error') ? 1 : 0)
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main()
