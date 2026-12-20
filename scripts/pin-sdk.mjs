#!/usr/bin/env node
/**
 * The day @goaldy/sdk is first on npm: pins every plugin still on the placeholder to that version
 * and writes its lockfile. Run once, review the diff, commit it in one pull request.
 *
 *   node scripts/pin-sdk.mjs 13.0.0
 *
 * Refuses a version npm does not have. Touches only package.json files that pin the placeholder
 * (docs/plugins/authoring.md, "Before the SDK is on npm"); a plugin pinned to a real version keeps it.
 */
import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { EXACT_VERSION, SDK_PLACEHOLDER } from './lib/plugin-rules.mjs'

const version = process.argv[2]
if (!version || !EXACT_VERSION.test(version) || version === SDK_PLACEHOLDER) {
  process.stderr.write('Usage: node scripts/pin-sdk.mjs <the published @goaldy/sdk version, e.g. 13.0.0>\n')
  process.exit(2)
}
const onNpm = execFileSync('npm', ['view', `@goaldy/sdk@${version}`, 'version'], { encoding: 'utf8' }).trim()
if (onNpm !== version) { process.stderr.write(`npm has no @goaldy/sdk ${version}\n`); process.exit(1) }

for (const name of readdirSync('plugins').sort()) {
  const file = join('plugins', name, 'package.json')
  if (!existsSync(file)) continue
  const text = readFileSync(file, 'utf8')
  if (!text.includes(`"${SDK_PLACEHOLDER}"`)) continue
  writeFileSync(file, text.replace(`"${SDK_PLACEHOLDER}"`, `"${version}"`))
  execFileSync('npm', ['install', '--package-lock-only', '--ignore-scripts', '--no-audit', '--no-fund', '--registry=https://registry.npmjs.org/'], { cwd: join('plugins', name), stdio: 'inherit' })
  process.stdout.write(`${name}: @goaldy/sdk ${version}, package-lock.json written\n`)
}
