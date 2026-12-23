/**
 * A plugin's files beside main.js and manifest.json (@goaldy/sdk 13.1): its README (one per
 * language), CHANGELOG.md, destinations.json and the pictures its README shows, doc-assets/*.png.
 * `goaldy-plugin build` packs them and lists each one's SHA-256 in the built manifest's `files`;
 * the catalogue build publishes them to the Pages site, where Goaldy fetches and checks them.
 *
 * Every rule about these files is the SDK's own, from its public entry, never copied: which paths
 * a plugin may ship, the limits, the PNG and text checks, the changelog's sections, the names off
 * by case. What lives here is this repository's own: where a file's cap is looked up
 * (`maxBytesOf`), the shape of a built manifest's `files`, and the flat release asset names.
 */
import {
  MANIFEST_FILES_MAX, PLUGIN_IMAGES_MAX, PLUGIN_IMAGE_MAX_BYTES, PLUGIN_TEXT_MAX_BYTES,
  changelogSections, isPluginFilePath, packedName, pluginFileProblem, pluginFilesProblem,
} from '@goaldy/sdk'

export { MANIFEST_FILES_MAX, PLUGIN_IMAGES_MAX, changelogSections, isPluginFilePath, packedName, pluginFileProblem, pluginFilesProblem }

/** The folder of a plugin's pictures. */
export const ASSETS_DIR = 'doc-assets'

export const isImagePath = (path) => path.startsWith(`${ASSETS_DIR}/`)
/** The SDK's cap for a file at `path`: a picture's, or a text file's. */
export const maxBytesOf = (path) => (isImagePath(path) ? PLUGIN_IMAGE_MAX_BYTES : PLUGIN_TEXT_MAX_BYTES)

/**
 * Why a built manifest's `files` would not be accepted, or null: an object of path to lower-case
 * hex SHA-256, each path one a plugin ships, within the SDK's counts. Absent is fine: a manifest
 * built before 13.1 lists none.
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
