#!/usr/bin/env node
/**
 * Lays out one plugin version's release assets from a `goaldy-plugin build` output: `main.js`,
 * `manifest.json`, and each file the built manifest lists in `files`, under its flat asset name
 * (`doc-assets/setup.png` is `doc-assets-setup.png`: lib/plugin-files.mjs), then `SHA256SUMS` for
 * them all, as `sha256sum -c` reads it. Run by plugin-publish.yml after the two builds matched, and
 * by the smoke test. Prints the asset names, one a line.
 *
 *   node scripts/release-files.mjs --built <build output> --out <release folder>
 *
 * Each listed file must be in the output with the listed SHA-256 and within its limit: the release
 * then holds exactly what the manifest pins, and build-catalogue.mjs checks the same again when it
 * publishes the files to the Pages site.
 */
import { createHash } from 'node:crypto'
import { lstatSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { pathToFileURL } from 'node:url'
import { MAIN_MAX_BYTES, MANIFEST_MAX_BYTES } from './lib/plugin-rules.mjs'
import { manifestFilesProblem, maxBytesOf, releaseAssetName } from './lib/plugin-files.mjs'

const sha256 = (b) => createHash('sha256').update(b).digest('hex')

function readPlain(path, max, what) {
  const st = lstatSync(path, { throwIfNoEntry: false })
  if (!st?.isFile()) throw new Error(`${what} is missing, or not a plain file`)
  if (st.size > max) throw new Error(`${what} is ${st.size} bytes, over ${max}`)
  return readFileSync(path)
}

/** Writes the assets and SHA256SUMS to `out`; answers the asset names, sorted. */
export function releaseAssets({ built, out }) {
  const assets = new Map([
    ['main.js', readPlain(join(built, 'main.js'), MAIN_MAX_BYTES, 'main.js')],
    ['manifest.json', readPlain(join(built, 'manifest.json'), MANIFEST_MAX_BYTES, 'manifest.json')],
  ])
  const manifest = JSON.parse(assets.get('manifest.json').toString('utf8'))
  const problem = manifestFilesProblem(manifest?.files)
  if (problem) throw new Error(`the built manifest.json: ${problem}`)
  for (const [path, hash] of Object.entries(manifest.files ?? {})) {
    const bytes = readPlain(join(built, path), maxBytesOf(path), path)
    if (sha256(bytes) !== hash) throw new Error(`${path} is not the file the built manifest lists: its SHA-256 differs`)
    assets.set(releaseAssetName(path), bytes)
  }
  const names = [...assets.keys()].sort()
  mkdirSync(out, { recursive: true })
  for (const name of names) writeFileSync(join(out, name), assets.get(name))
  writeFileSync(join(out, 'SHA256SUMS'), names.map((n) => `${sha256(assets.get(n))}  ${n}\n`).join(''))
  return names
}

function main() {
  const { values } = parseArgs({ options: { built: { type: 'string' }, out: { type: 'string' } } })
  if (!values.built || !values.out) { process.stderr.write('Usage: release-files.mjs --built <dir> --out <dir>\n'); process.exit(2) }
  try {
    for (const name of releaseAssets({ built: values.built, out: values.out })) process.stdout.write(`${name}\n`)
  } catch (e) {
    process.stderr.write(`release-files: ${e.message}\n`)
    process.exit(1)
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main()
