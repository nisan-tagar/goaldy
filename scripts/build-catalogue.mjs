#!/usr/bin/env node
/**
 * Writes plugins.json, the catalogue Goaldy fetches from this repository's Pages site, and each
 * plugin's icon beside it. Run by pages.yml after it has downloaded every plugin release.
 *
 *   node scripts/build-catalogue.mjs --releases <dir> --plugins plugins --out site \
 *     [--meta <releases.json>] [--previous <plugins.json>] [--origin <url>]
 *
 * --releases holds one folder per release tag, `<id>-<version>/` with its `main.js`,
 * `manifest.json` and the plugin's files as downloaded (release assets are flat:
 * `doc-assets/setup.png` is the asset `doc-assets-setup.png`). --plugins is the plugin sources: only a folder named as a plugin
 * id is a plugin (`_template` is not), and its icon is taken from there. --meta is the releases
 * API's list (`tag_name`, `published_at`, `body`). --previous is the catalogue published now: a
 * version it lists whose files differ from the release's is a tampered release, and nothing is
 * written. The document is exactly what Goaldy's catalogue schema accepts
 * (docs/plugins/authoring.md, "How a plugin reaches a household").
 *
 * A version's files (README.md, CHANGELOG.md, doc-assets/*.png: lib/plugin-files.mjs) are the ones
 * its built manifest lists in `files`, path to SHA-256. The catalogue lists no hash of its own:
 * `sha256Manifest` covers them. Each is checked against the manifest (a file missing, different,
 * over its limit or not listed stops the publish) and written to the Pages site at the address
 * Goaldy derives, `<out>/plugins/files/<id>/<version>/<path>`, for every release found, listed
 * or not, since a household may be on an older one. A version's release notes are listed only when
 * it ships no CHANGELOG.md: Goaldy shows the changelog instead.
 *
 * Only a plain folder is a plugin, by lstat: a symbolic link under plugins/ is never followed or
 * listed, and an icon must be a plain file. The size checked is that of the exact bytes written
 * (compact JSON), against CATALOGUE_BUDGET_BYTES: three quarters of the 2 MiB Goaldy reads
 * (apps/web/lib/server/plugins/catalogue.ts in the app: CATALOGUE_MAX_BYTES = 2 * 1024 * 1024).
 * Past it the publish stops; past the 2 MiB itself every Goaldy would refuse the whole catalogue.
 *
 * Never an empty or a silently shrunk catalogue: a plugin listed now drops out only when its
 * folder is gone (`dropped`, for the run's summary); one whose folder remains with no release
 * found stops the deploy. An empty catalogue replaces a non-empty one only when no plugin folder
 * is left (and so every listed one is gone): that is intent, whichever later run deploys it.
 */
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { parseArgs } from 'node:util'
import { pathToFileURL } from 'node:url'
import {
  CATALOGUE_MAX_BYTES, MAIN_MAX_BYTES, MANIFEST_MAX_BYTES, PLUGIN_ID_PATTERN, PLUGINS_MAX, VERSION_PATTERN, VERSIONS_MAX,
  byVersionDesc, iconProblem, manifestProblem, pluginAssetUrls, sha256,
} from './lib/plugin-rules.mjs'
import { isPluginFilePath, manifestFilesProblem, maxBytesOf, pathOfReleaseAsset, pluginFileProblem, releaseAssetName } from './lib/plugin-files.mjs'

export const DEFAULT_ORIGIN = 'https://nisan-tagar.github.io/goaldy'
const SOURCE_BASE = 'https://github.com/nisan-tagar/goaldy/tree/main/plugins/'
const NOTES_MAX = 2000
/** Where the publish stops: well under the CATALOGUE_MAX_BYTES Goaldy reads. */
export const CATALOGUE_BUDGET_BYTES = Math.floor(CATALOGUE_MAX_BYTES * 0.75)
/** Where it warns. */
const CATALOGUE_WARN_BYTES = Math.floor(CATALOGUE_MAX_BYTES * 0.5)

export class CatalogueError extends Error {}

/** A plain folder, never a link to one. */
const isDir = (p) => { const st = lstatSync(p, { throwIfNoEntry: false }); return st !== undefined && st.isDirectory() }
const isFile = (p) => { const st = lstatSync(p, { throwIfNoEntry: false }); return st !== undefined && st.isFile() }

/** The plugin ids: folders of `pluginsDir` named as a plugin id, sorted. */
export function pluginIds(pluginsDir) {
  return readdirSync(pluginsDir).filter((n) => PLUGIN_ID_PATTERN.test(n) && isDir(join(pluginsDir, n))).sort()
}

/** The version a release tag gives `id`, or null when the tag is not one of its releases. */
export function versionOfTag(tag, id) {
  if (!tag.startsWith(`${id}-`)) return null
  const version = tag.slice(id.length + 1)
  return VERSION_PATTERN.test(version) ? version : null
}

function readBounded(path, max, what) {
  if (!isFile(path)) throw new CatalogueError(`${what} is missing, or not a plain file`)
  const size = lstatSync(path).size
  if (size > max) throw new CatalogueError(`${what} is ${size} bytes, over ${max}`)
  return readFileSync(path)
}

/**
 * The catalogue, the icons to write beside it and warnings. Throws CatalogueError on anything that
 * must not be published: an asset over its limit, a manifest that names another plugin or version,
 * a bad icon, a release whose files differ from what the published catalogue lists.
 */
export function buildCatalogue({ releasesDir, pluginsDir, meta = [], previous = null, origin = DEFAULT_ORIGIN, now = new Date(), budget = CATALOGUE_BUDGET_BYTES }) {
  const tags = isDir(releasesDir) ? readdirSync(releasesDir).filter((t) => isDir(join(releasesDir, t))) : []
  const metaByTag = new Map(meta.map((r) => [r.tag_name, r]))
  const before = new Map()
  for (const p of previous?.plugins ?? []) for (const v of p.versions ?? []) before.set(`${p.id}@${v.manifest?.version}`, v)
  const seenTags = new Set()
  const warnings = []
  const icons = new Map()
  const files = new Map()
  const plugins = []

  for (const id of pluginIds(pluginsDir)) {
    const versions = []
    for (const tag of tags) {
      const version = versionOfTag(tag, id)
      if (version === null) continue
      seenTags.add(tag)
      const dir = join(releasesDir, tag)
      const main = readBounded(join(dir, 'main.js'), MAIN_MAX_BYTES, `${tag}/main.js`)
      const manifestBytes = readBounded(join(dir, 'manifest.json'), MANIFEST_MAX_BYTES, `${tag}/manifest.json`)
      let manifest
      try { manifest = JSON.parse(manifestBytes.toString('utf8')) } catch { throw new CatalogueError(`${tag}/manifest.json is not JSON`) }
      const problem = manifestProblem(manifest, id, version) ?? manifestFilesProblem(manifest.files)
      if (problem) throw new CatalogueError(`${tag}/manifest.json ${problem}`)
      const listedFiles = manifest.files ?? {}
      for (const [path, bytes] of releaseFiles(dir, tag, listedFiles)) files.set(`${id}/${version}/${path}`, bytes)
      // The addresses are the derived ones, given so a reader sees where the files are; Goaldy
      // refuses any other and derives them itself.
      const urls = pluginAssetUrls(id, version)
      const entry = { manifest, mainUrl: urls.main, manifestUrl: urls.manifest, sha256Main: sha256(main), sha256Manifest: sha256(manifestBytes) }
      const listed = before.get(`${id}@${version}`)
      if (listed && (listed.sha256Main !== entry.sha256Main || listed.sha256Manifest !== entry.sha256Manifest)) {
        throw new CatalogueError(`${tag}: the release's files are not the ones the published catalogue lists. A release was replaced; nothing is published.`)
      }
      const m = metaByTag.get(tag)
      if (typeof m?.published_at === 'string') entry.publishedAt = m.published_at
      if (typeof m?.body === 'string' && m.body.trim() !== '' && !Object.hasOwn(listedFiles, 'CHANGELOG.md')) entry.notes = m.body.trim().slice(0, NOTES_MAX)
      versions.push(entry)
    }
    if (versions.length === 0) continue
    versions.sort((a, b) => byVersionDesc(a.manifest.version, b.manifest.version))
    if (versions.length > VERSIONS_MAX) {
      warnings.push(`${id}: ${versions.length} versions, only the newest ${VERSIONS_MAX} are listed`)
      versions.length = VERSIONS_MAX
    }
    const iconFile = join(pluginsDir, id, versions[0].manifest.icon)
    if (!isFile(iconFile)) throw new CatalogueError(`${id}: its icon ${versions[0].manifest.icon} is missing from plugins/${id}/, or not a plain file`)
    const icon = readFileSync(iconFile)
    const bad = iconProblem(icon)
    if (bad) throw new CatalogueError(`${id}: its icon ${bad}`)
    icons.set(id, icon)
    plugins.push({ id, source: 'official', iconUrl: `${origin}/plugins/icons/${id}.png`, sourceUrl: `${SOURCE_BASE}${id}`, versions })
  }

  for (const key of before.keys()) {
    const [id, version] = key.split('@')
    if (!seenTags.has(`${id}-${version}`)) warnings.push(`${key} was listed and has no release now: it is no longer listed`)
  }
  const listedNow = [...new Set((previous?.plugins ?? []).map((p) => p?.id))].filter((id) => typeof id === 'string' && PLUGIN_ID_PATTERN.test(id))
  const kept = new Set(plugins.map((p) => p.id))
  const dropped = []
  for (const id of listedNow.sort()) {
    if (kept.has(id)) continue
    if (isDir(join(pluginsDir, id))) throw new CatalogueError(`${id} is listed now, plugins/${id}/ still exists, and no release of it was found: nothing is published`)
    dropped.push(id)
  }
  if (plugins.length === 0 && listedNow.length > 0) {
    if (pluginIds(pluginsDir).length > 0) throw new CatalogueError(`plugins.json would be empty, and the published one lists ${listedNow.length} plugins: nothing is published (an empty catalogue is published only when no plugin folder is left)`)
  }
  if (plugins.length > PLUGINS_MAX) throw new CatalogueError(`${plugins.length} plugins, over ${PLUGINS_MAX}`)
  const catalogue = { schemaVersion: 1, generatedAt: now.toISOString(), plugins }
  const text = `${JSON.stringify(catalogue)}\n`
  const bytes = Buffer.byteLength(text)
  if (bytes > budget) throw new CatalogueError(`plugins.json would be ${bytes} bytes, over the budget of ${budget} (Goaldy reads at most ${CATALOGUE_MAX_BYTES}): list fewer versions a plugin; nothing is published`)
  if (bytes > CATALOGUE_WARN_BYTES) warnings.push(`plugins.json is ${bytes} bytes, past half of the ${CATALOGUE_MAX_BYTES} Goaldy reads`)
  return { catalogue, icons, files, warnings, text, bytes, dropped }
}

/**
 * A release's plugin files, by path, each the one its manifest lists: present as a plain file,
 * within its limit, with the listed SHA-256. A plugin file in the release that is not listed is
 * refused too: what is published is exactly what the manifest pins.
 */
function releaseFiles(dir, tag, listed) {
  const out = []
  for (const [path, hash] of Object.entries(listed).sort(([a], [b]) => (a < b ? -1 : 1))) {
    const name = releaseAssetName(path)
    const bytes = readBounded(join(dir, name), maxBytesOf(path), `${tag}/${name}`)
    if (sha256(bytes) !== hash) throw new CatalogueError(`${tag}/${path} is not the file its manifest lists: its SHA-256 differs. Nothing is published.`)
    const problem = pluginFileProblem(path, bytes)
    if (problem !== null) throw new CatalogueError(`${tag}: ${problem}. Nothing is published.`)
    out.push([path, bytes])
  }
  for (const name of readdirSync(dir).sort()) {
    if (name === 'main.js' || name === 'manifest.json') continue
    const path = pathOfReleaseAsset(name)
    if (!Object.hasOwn(listed, path)) throw new CatalogueError(`${tag}/${name.slice(0, 120)} is in the release and not in its manifest's files: nothing is published`)
  }
  return out
}

/**
 * Writes `<out>/plugins.json`, exactly the bytes measured, `<out>/plugins/icons/<id>.png` and each
 * version's files at `<out>/plugins/files/<id>/<version>/<path>`, in place of any written before.
 */
export function writeCatalogue(out, { text, icons, files = new Map() }) {
  mkdirSync(join(out, 'plugins', 'icons'), { recursive: true })
  for (const [id, bytes] of icons) writeFileSync(join(out, 'plugins', 'icons', `${id}.png`), bytes)
  const filesDir = join(out, 'plugins', 'files')
  rmSync(filesDir, { recursive: true, force: true })
  for (const [rel, bytes] of files) {
    const [id, version, ...rest] = rel.split('/')
    const path = rest.join('/')
    // Each part was checked when it was read; checked again where it is written.
    if (!PLUGIN_ID_PATTERN.test(id) || !VERSION_PATTERN.test(version) || !isPluginFilePath(path)) throw new CatalogueError(`${rel.slice(0, 200)} is not a plugin file's address`)
    const target = join(filesDir, id, version, path)
    mkdirSync(dirname(target), { recursive: true })
    writeFileSync(target, bytes)
  }
  writeFileSync(join(out, 'plugins.json'), text)
}

function main() {
  const { values } = parseArgs({
    options: {
      releases: { type: 'string' }, plugins: { type: 'string' }, out: { type: 'string' },
      meta: { type: 'string' }, previous: { type: 'string' }, origin: { type: 'string' },
    },
  })
  if (!values.releases || !values.plugins || !values.out) {
    process.stderr.write('Usage: build-catalogue.mjs --releases <dir> --plugins <dir> --out <dir> [--meta <json>] [--previous <json>] [--origin <url>]\n')
    process.exit(2)
  }
  const readJson = (p) => (p && existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : null)
  try {
    const built = buildCatalogue({
      releasesDir: values.releases, pluginsDir: values.plugins,
      meta: readJson(values.meta) ?? [], previous: readJson(values.previous), origin: values.origin ?? DEFAULT_ORIGIN,
    })
    for (const id of built.dropped) process.stdout.write(`dropped: ${id} (its folder is gone)\n`)
    for (const w of built.warnings) process.stderr.write(`warning: ${w}\n`)
    writeCatalogue(values.out, built)
    const n = built.catalogue.plugins.reduce((s, p) => s + p.versions.length, 0)
    process.stdout.write(`plugins.json: ${built.catalogue.plugins.length} plugins, ${n} versions, ${built.bytes} bytes of ${CATALOGUE_BUDGET_BYTES}; ${built.files.size} plugin files\n`)
  } catch (e) {
    if (!(e instanceof CatalogueError)) throw e
    process.stderr.write(`build-catalogue: ${e.message}\n`)
    process.exit(1)
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main()
