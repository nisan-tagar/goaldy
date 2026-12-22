/**
 * The rules a published plugin is held to, as Goaldy and its plugin host hold it. Each value is a
 * copy of the one in @goaldy/sdk (contract.ts and its unpublished internal entry) or the plugin
 * host's installer; the comment beside it names where. When the SDK changes one, change it here in
 * the same pull request.
 */
import { createHash } from 'node:crypto'

/** contract.ts PLUGIN_ID_PATTERN: also the plugin's folder name on the host. */
export const PLUGIN_ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,63}$/
/** contract.ts VERSION_PATTERN: semver, with an optional pre-release. */
export const VERSION_PATTERN = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/
/** contract.ts PERMISSIONS. A manifest naming any other fails a Goaldy that does not know it. */
export const PERMISSIONS = ['positions:write', 'trades:write', 'trades:delete', 'valuations:write', 'transactions:write']
/** contract.ts ABILITIES: what `requires` may name. */
export const ABILITIES = ['browser']
/** contract.ts MANIFEST_DEPTH_MAX. */
export const MANIFEST_DEPTH_MAX = 32
/** internal.ts DOWNLOAD_PREFIX: where every published version's two files are. Never configurable. */
export const DOWNLOAD_PREFIX = 'https://github.com/nisan-tagar/goaldy/releases/download/'
/** The plugin host's installer: DOWNLOAD_MAX_BYTES and MANIFEST_MAX_BYTES. */
export const MAIN_MAX_BYTES = 5 * 1024 * 1024
export const MANIFEST_MAX_BYTES = 256 * 1024
/** Goaldy's catalogue fetch: the document's cap, an icon's cap, versions per plugin, plugins. */
export const CATALOGUE_MAX_BYTES = 2 * 1024 * 1024
export const ICON_MAX_BYTES = 64 * 1024
export const VERSIONS_MAX = 50
export const PLUGINS_MAX = 500
/** This repository's own rule for an icon's size (Goaldy shows it small). */
export const ICON_MAX_PX = 256
/** The package.json pin of every plugin until @goaldy/sdk is on npm (docs/plugins/authoring.md). */
export const SDK_PLACEHOLDER = '0.0.0-unpublished'
/** An exact npm version: no range, tag, URL, git or file spec. */
export const EXACT_VERSION = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/

export const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex')

/** The addresses of a published version's files (internal.ts pluginAssetUrls). */
export function pluginAssetUrls(id, version) {
  const base = `${DOWNLOAD_PREFIX}${id}-${version}/`
  return { main: `${base}main.js`, manifest: `${base}manifest.json` }
}

/** True when `version` is below `floor` (internal.ts versionBelow): major, minor, patch; a pre-release is below its release. */
export function versionBelow(version, floor) {
  const [core = '', pre] = version.split('-', 2)
  const [floorCore = '', floorPre] = floor.split('-', 2)
  const a = core.split('.').map(Number)
  const b = floorCore.split('.').map(Number)
  for (let i = 0; i < 3; i++) if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) < (b[i] ?? 0)
  return pre !== undefined && floorPre === undefined
}

/** Newest first. */
export const byVersionDesc = (a, b) => (versionBelow(a, b) ? 1 : versionBelow(b, a) ? -1 : 0)

/** The deepest nesting of objects and arrays in a parsed JSON value, without recursion. */
export function depthOf(value) {
  let max = 0
  const stack = [[value, 1]]
  while (stack.length) {
    const [v, d] = stack.pop()
    if (v === null || typeof v !== 'object') continue
    if (d > max) max = d
    for (const child of Array.isArray(v) ? v : Object.values(v)) stack.push([child, d + 1])
  }
  return max
}

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

/** Why an icon is refused, or null when it is a PNG of at most ICON_MAX_BYTES and ICON_MAX_PX on each side. */
export function iconProblem(bytes) {
  if (bytes.length < 24 || !bytes.subarray(0, 8).equals(PNG_SIGNATURE) || bytes.toString('latin1', 12, 16) !== 'IHDR') return 'is not a PNG'
  if (bytes.length > ICON_MAX_BYTES) return `is ${bytes.length} bytes, over ${ICON_MAX_BYTES}`
  const width = bytes.readUInt32BE(16)
  const height = bytes.readUInt32BE(20)
  if (width > ICON_MAX_PX || height > ICON_MAX_PX) return `is ${width}x${height}, over ${ICON_MAX_PX} px`
  return null
}

/**
 * Why a released manifest would not be accepted, or null. Not the SDK's full schema (that is
 * unpublished): the build checked that when it wrote the file. This holds the parts that decide
 * where the files are and whether a Goaldy can read the catalogue at all.
 */
export function manifestProblem(m, id, version) {
  if (m === null || typeof m !== 'object' || Array.isArray(m)) return 'is not a JSON object'
  if (depthOf(m) > MANIFEST_DEPTH_MAX) return `nests deeper than ${MANIFEST_DEPTH_MAX} levels`
  if (m.id !== id) return `names the id ${JSON.stringify(m.id)}, not ${id}`
  if (m.version !== version) return `names the version ${JSON.stringify(m.version)}, not ${version}`
  for (const key of ['name', 'author', 'icon', 'minAppVersion']) if (typeof m[key] !== 'string' || m[key] === '') return `has no ${key}`
  if (!VERSION_PATTERN.test(m.minAppVersion)) return 'has a minAppVersion that is not a version'
  if (typeof m.description?.en !== 'string') return 'has no English description (the build writes it from locales/en.json)'
  if (!Array.isArray(m.permissions) || m.permissions.some((p) => !PERMISSIONS.includes(p))) return `asks a permission outside ${PERMISSIONS.join(', ')}`
  if (!Array.isArray(m.requires) || m.requires.some((r) => !ABILITIES.includes(r))) return `requires an ability outside ${ABILITIES.join(', ')}`
  if (!Array.isArray(m.provides) || !Array.isArray(m.settings) || typeof m.sync !== 'object' || m.sync === null) return 'lacks provides, settings or sync'
  return null
}
