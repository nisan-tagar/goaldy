#!/usr/bin/env node
/**
 * The plugin check's report: combined from each plugin's (plugin-check.mjs), and rendered as the
 * pull request comment.
 *
 *   node scripts/plugin-report.mjs combine --reports <dir> --pr <n> --head <sha> --paths <file> --out report.json
 *   node scripts/plugin-report.mjs render --report report.json [--tests <conclusion>] [--checks-changed true|false]
 *
 * `render` runs in plugin-comment.yml on a report from a pull request's run: the report is
 * untrusted data. Every value is checked against the shape below and printed inside a code span
 * with its backticks removed, so nothing in it can format the comment, mention someone or link
 * anything. The test result and whether the pull request changes the checks themselves are
 * passed in by the comment workflow, which reads them from GitHub, not from the report.
 */
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { pathToFileURL } from 'node:url'

export const MARKER = '<!-- goaldy-plugin-check -->'
const LEVELS = ['error', 'warning', 'info']
const FINDINGS_SHOWN = 60
const DIFF_KEYS = ['permissions', 'requires', 'network', 'browser', 'settings', 'secretSettings', 'dependencies']

/** A value for the comment: one line, at most `max` characters, inside a code span. */
export function code(value, max = 200) {
  const s = String(value ?? '').replace(/[`\r\n\t]/g, ' ').replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, '').slice(0, max)
  return s === '' ? '' : `\`${s}\``
}

const isStr = (v, max = 2000) => typeof v === 'string' && v.length <= max
const strList = (v) => Array.isArray(v) && v.length <= 500 && v.every((x) => isStr(x, 300))

/** The report, if it has the shape this script writes; otherwise null. */
export function validReport(r) {
  if (!r || typeof r !== 'object' || r.schema !== 1 || !Array.isArray(r.plugins) || r.plugins.length > 100) return null
  if (!Number.isInteger(r.pr) || !isStr(r.head, 64) || !strList(r.otherPaths ?? [])) return null
  for (const p of r.plugins) {
    if (!p || !isStr(p.folder, 80) || !isStr(p.id, 80) || !['new', 'changed', 'unchanged', 'removed'].includes(p.status)) return null
    if (p.version !== null && !isStr(p.version, 80)) return null
    if (!Array.isArray(p.findings) || p.findings.length > 2000) return null
    for (const f of p.findings) if (!LEVELS.includes(f?.level) || !isStr(f.check, 40) || !isStr(f.message, 1000)) return null
    for (const k of DIFF_KEYS) {
      const d = p.diff?.[k]
      if (d !== undefined && (!strList(d.added) || !strList(d.removed))) return null
    }
  }
  return r
}

export function combine({ reportsDir, pr, head, paths }) {
  const plugins = readdirSync(reportsDir).filter((f) => f.endsWith('.json')).sort().map((f) => JSON.parse(readFileSync(join(reportsDir, f), 'utf8')))
  const otherPaths = paths.filter((p) => !p.startsWith('plugins/'))
  return { schema: 1, pr, head, otherPaths, plugins }
}

function diffLines(p) {
  const names = { permissions: 'Permissions', requires: 'Abilities', network: 'Network destinations', browser: 'Browser sites', settings: 'Settings', secretSettings: 'Sign-in (secret) settings', dependencies: 'Dependencies' }
  const out = []
  for (const k of DIFF_KEYS) {
    const d = p.diff?.[k]
    if (!d || (d.added.length === 0 && d.removed.length === 0)) continue
    const parts = []
    if (d.added.length) parts.push(`added ${d.added.slice(0, 40).map((x) => code(x, 120)).join(', ')}${d.added.length > 40 ? ` and ${d.added.length - 40} more` : ''}`)
    if (d.removed.length) parts.push(`removed ${d.removed.slice(0, 40).map((x) => code(x, 120)).join(', ')}`)
    out.push(`- ${names[k]}: ${parts.join('; ')}`)
  }
  return out
}

/** The comment's markdown. `tests` is the test job's conclusion; `checksChanged` whether the PR changes .github/ or scripts/. */
export function render(raw, { tests = 'unknown', checksChanged = false } = {}) {
  const r = validReport(raw)
  const lines = [MARKER, '## Plugin check', '']
  if (checksChanged) {
    lines.push('> [!CAUTION]', '> This pull request changes `.github/` or `scripts/`: the check below ran the pull request\'s own version of itself, so it proves nothing. Review those files first.', '')
  }
  if (!r) {
    lines.push('The check\'s report could not be read: it is not in the shape the check writes. Read the run\'s log instead.')
    return `${lines.join('\n')}\n`
  }
  const errors = r.plugins.reduce((n, p) => n + p.findings.filter((f) => f.level === 'error').length, 0)
  lines.push(`Commit ${code(r.head, 12)}. Tests: **${['success', 'failure', 'skipped', 'cancelled'].includes(tests) ? tests : 'unknown'}**. Errors: **${errors}**.`, '')
  if (r.plugins.length === 0) lines.push('No plugin changed.', '')
  for (const p of r.plugins) {
    const ver = p.baseVersion ? `${code(p.baseVersion, 40)} to ${code(p.version, 40)}` : code(p.version, 40)
    lines.push(`### ${code(p.folder, 80)} ${p.status}${p.version ? `, ${ver}` : ''}`, '')
    const diff = diffLines(p)
    if (diff.length) lines.push('**Asks for, compared with the base branch:**', ...diff, '')
    if (p.build && typeof p.build === 'object') {
      const b = p.build
      lines.push(`**Build:** main.js ${code(b.sha256Main, 64)} (${Number.isInteger(b.bytesMain) ? b.bytesMain : '?'} bytes), manifest.json ${code(b.sha256Manifest, 64)}, built with SDK ${code(b.minAppVersion, 40)}; reproduced: **${b.reproducible === true ? 'yes' : b.reproducible === false ? 'NO' : 'not checked'}**.`, '')
    }
    if (Array.isArray(p.dependencies) && p.dependencies.length) lines.push(`**Installs ${p.dependencies.length} packages** (the full list is in the run's artefact).`, '')
    const shown = [...p.findings].sort((a, b) => LEVELS.indexOf(a.level) - LEVELS.indexOf(b.level)).slice(0, FINDINGS_SHOWN)
    for (const f of shown) {
      const where = isStr(f.file, 300) ? ` ${code(`${f.file}${Number.isInteger(f.line) ? `:${f.line}` : ''}`, 160)}` : ''
      lines.push(`- **${f.level}** ${code(f.check, 40)}${where}: ${code(f.message, 400)}`)
    }
    if (p.findings.length > FINDINGS_SHOWN) lines.push(`- and ${p.findings.length - FINDINGS_SHOWN} more in the run's artefact`)
    if (p.findings.length === 0) lines.push('- nothing found')
    lines.push('')
  }
  if (r.otherPaths?.length) lines.push(`Also changed outside \`plugins/\`: ${r.otherPaths.slice(0, 30).map((x) => code(x, 120)).join(', ')}.`, '')
  lines.push('The check automates part of [the review](https://github.com/nisan-tagar/goaldy/blob/main/docs/plugins/review.md); the owner reads the rest and merges. Nothing here is approval.')
  return `${lines.join('\n')}\n`
}

function main() {
  const [cmd, ...rest] = process.argv.slice(2)
  const { values } = parseArgs({ args: rest, options: {
    reports: { type: 'string' }, pr: { type: 'string' }, head: { type: 'string' }, paths: { type: 'string' }, out: { type: 'string' },
    report: { type: 'string' }, tests: { type: 'string' }, 'checks-changed': { type: 'string' },
  } })
  if (cmd === 'combine') {
    const paths = values.paths ? readFileSync(values.paths, 'utf8').split('\n').filter(Boolean) : []
    const report = combine({ reportsDir: values.reports, pr: Number(values.pr), head: values.head ?? '', paths })
    writeFileSync(values.out, `${JSON.stringify(report, null, 2)}\n`)
    return
  }
  if (cmd === 'render') {
    let raw = null
    try { raw = JSON.parse(readFileSync(values.report, 'utf8')) } catch { raw = null }
    process.stdout.write(render(raw, { tests: values.tests, checksChanged: values['checks-changed'] === 'true' }))
    return
  }
  process.stderr.write('Usage: plugin-report.mjs combine|render ...\n')
  process.exit(2)
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main()
