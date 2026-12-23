/**
 * A plugin's files beside main.js and manifest.json (@goaldy/sdk 13.1): its README (one per
 * language), CHANGELOG.md, destinations.json and the pictures its README shows, doc-assets/*.png.
 * `goaldy-plugin build` packs them and lists each one's SHA-256 in the built manifest's `files`;
 * the catalogue build publishes them to the Pages site, where Goaldy fetches and checks them.
 *
 * Which paths a plugin may ship, and how many files, come from the SDK itself (its public entry):
 * never copied here. The byte limits, the image count and the changelog heading are the SDK's
 * unpublished internal rules (docs.ts): copied, and plugin-files.test.mjs pins each copy to the
 * README of the SDK installed in scripts/, so a drift fails the tests. The build applies the SDK's
 * full rules again in CI; the check says the same thing earlier, without installing the plugin.
 */
import { MANIFEST_FILES_MAX, isPluginFilePath } from '@goaldy/sdk'

export { MANIFEST_FILES_MAX, isPluginFilePath }

/** docs.ts PLUGIN_TEXT_MAX_BYTES: a Markdown file or destinations.json. */
export const PLUGIN_TEXT_MAX_BYTES = 64 * 1024
/** docs.ts PLUGIN_IMAGE_MAX_BYTES: one doc-assets/*.png. */
export const PLUGIN_IMAGE_MAX_BYTES = 200 * 1024
/** docs.ts PLUGIN_IMAGES_MAX: doc-assets/*.png files in one version. */
export const PLUGIN_IMAGES_MAX = 8
/** docs.ts CHANGELOG_HEADING: `## 1.2.0`, `## v1.2.0`, `## [1.2.0] - 2026-12-12`; the version is group 1. */
export const CHANGELOG_HEADING = /^##[ \t]+\[?v?(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)\]?(?:[ \t].*)?$/

/** The folder of a plugin's pictures. */
export const ASSETS_DIR = 'doc-assets'
/** A top-level name the build packs (build.ts PACKED_TOP): README.md, README.<ll>.md, CHANGELOG.md, destinations.json. */
export const PACKED_TOP = /^(?:README(?:\.[^/]*)?\.md|CHANGELOG\.md|destinations\.json)$/

export const isImagePath = (path) => path.startsWith(`${ASSETS_DIR}/`)
export const maxBytesOf = (path) => (isImagePath(path) ? PLUGIN_IMAGE_MAX_BYTES : PLUGIN_TEXT_MAX_BYTES)
const kB = (bytes) => `${bytes / 1024} kB`

/**
 * The exact name a top-level entry is meant to have when it differs only by case (`Readme.md`,
 * `Doc-Assets`), else null (build.ts packedName): Goaldy reads the exact name on every system.
 */
export function packedName(name) {
  const lower = name.toLowerCase()
  const exact = { 'readme.md': 'README.md', 'changelog.md': 'CHANGELOG.md', 'destinations.json': 'destinations.json', [ASSETS_DIR]: ASSETS_DIR }
  if (Object.hasOwn(exact, lower)) return exact[lower]
  const locale = /^readme\.([a-z]{2})\.md$/.exec(lower)
  return locale ? `README.${locale[1]}.md` : null
}

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
/** A C0 control character other than tab, line feed and carriage return. */
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/

/**
 * Why one plugin file is refused, or null, in the SDK's words (docs.ts pluginFileProblem): its
 * path, its size, a picture that is not a PNG, Markdown that is not UTF-8 plain text. Returns
 * `[check, message]`: `plugin-file` for a path a plugin never ships, `doc-assets` for one under
 * doc-assets/ that is not `<name>.png`, `file-limit` for the rest.
 */
export function pluginFileProblem(path, bytes) {
  if (path === 'README.en.md') return ['plugin-file', 'README.en.md: English is README.md']
  if (!isPluginFilePath(path)) {
    if (isImagePath(path)) return ['doc-assets', `${path.slice(0, 120)}: only doc-assets/*.png images are packed, named in lower-case letters, digits and dashes, a letter or digit first`]
    return ['plugin-file', `${path.slice(0, 120)} is not a file a plugin ships: README.md, README.<ll>.md, CHANGELOG.md, destinations.json or doc-assets/<name>.png`]
  }
  const max = maxBytesOf(path)
  if (bytes.length > max) return ['file-limit', `${path} is over ${kB(max)}`]
  if (isImagePath(path)) {
    if (bytes.length < 33 || !bytes.subarray(0, 8).equals(PNG_SIGNATURE) || bytes.toString('latin1', 12, 16) !== 'IHDR') return ['file-limit', `${path} is not a PNG`]
  } else if (path.endsWith('.md')) {
    let text
    try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes) } catch { return ['file-limit', `${path} is not UTF-8 text`] }
    if (CONTROL.test(text)) return ['file-limit', `${path} holds control characters (such as NUL): Markdown is plain text, tabs and line ends only`]
  }
  return null
}

/** A fenced code block's fence: a `##` line inside one is code, not a heading. */
const FENCE = /^ {0,3}(`{3,}|~{3,})/
const LEVEL_TWO = /^##(?:[ \t]|$)/

/** The versions a changelog has a section for, in file order, as the SDK reads them (docs.ts changelogSections). */
export function changelogVersions(markdown) {
  const out = []
  let fence = null
  for (const line of markdown.replace(/\r\n?/g, '\n').split('\n')) {
    const f = FENCE.exec(line)?.[1]
    if (fence === null && f) fence = f
    else if (fence !== null && f && f.startsWith(fence)) fence = null
    else if (fence === null && LEVEL_TWO.test(line)) {
      const version = CHANGELOG_HEADING.exec(line)?.[1]
      if (version !== undefined && !out.includes(version)) out.push(version)
    }
  }
  return out
}

/**
 * Why a built manifest's `files` would not be accepted, or null: an object of at most
 * MANIFEST_FILES_MAX paths, each one a plugin ships (the SDK's rule), each a lower-case hex SHA-256,
 * at most PLUGIN_IMAGES_MAX pictures. Absent is fine: a manifest built before 13.1 lists none.
 */
export function manifestFilesProblem(files) {
  if (files === undefined) return null
  if (files === null || typeof files !== 'object' || Array.isArray(files)) return 'files is not an object of path to SHA-256'
  const paths = Object.keys(files)
  if (paths.length > MANIFEST_FILES_MAX) return `files lists ${paths.length} files, over ${MANIFEST_FILES_MAX}`
  for (const path of paths) {
    if (!isPluginFilePath(path)) return `files lists ${JSON.stringify(path.slice(0, 120))}, not a file a plugin ships`
    if (typeof files[path] !== 'string' || !/^[0-9a-f]{64}$/.test(files[path])) return `files gives ${path} no SHA-256 in lower-case hex`
  }
  const images = paths.filter(isImagePath).length
  if (images > PLUGIN_IMAGES_MAX) return `files lists ${images} images, over ${PLUGIN_IMAGES_MAX}`
  return null
}

/**
 * A release's assets are flat: `doc-assets/setup.png` is uploaded as `doc-assets-setup.png`. No
 * other file a plugin ships starts with `doc-assets-`, so the name reads back to one path.
 */
export const releaseAssetName = (path) => (isImagePath(path) ? `${ASSETS_DIR}-${path.slice(ASSETS_DIR.length + 1)}` : path)
export const pathOfReleaseAsset = (name) => (name.startsWith(`${ASSETS_DIR}-`) ? `${ASSETS_DIR}/${name.slice(ASSETS_DIR.length + 1)}` : name)
