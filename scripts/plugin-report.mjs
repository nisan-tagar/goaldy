#!/usr/bin/env node
/**
 * The plugin check's report: combined from each plugin's (plugin-check.mjs), and rendered as the
 * pull request comment.
 *
 *   node scripts/plugin-report.mjs combine --reports <dir> --pr <n> --head <sha> --paths <NUL-separated file> \
 *     [--expect <ids file>] [--problems <json file>] --out report.json
 *   node scripts/plugin-report.mjs validate --report report.json      # exit 1 when render would refuse it
 *   node scripts/plugin-report.mjs render --report report.json [--tests <conclusion>] \
 *     [--inspect <conclusion>] [--checks-changed true|false]
 *
 * It fails closed. `combine` gives every plugin it was asked about (--expect) a report: one with no
 * report from the check gets an error (check-failed), and each problem of the plugin set (a link,
 * a file or a submodule under plugins/, scripts/plugin-ids.mjs) is an error on its plugin. `render`
 * says "No plugin changed" only when no path under plugins/ changed; a report it cannot read, or
 * an empty one for a change under plugins/, is "the check itself failed".
 *
 * `render` runs in plugin-comment.yml on a report from a pull request's run: the report is
 * untrusted data. Its shape and every length are checked first. Each value is printed inside a code
 * span, with backticks, line breaks, controls and direction overrides removed, so nothing in it
 * can format the comment, mention someone or link anything. The comment is built item by item
 * within a byte budget, and lists are cut whole, with "and N more": never a byte cut that could end
 * inside a code span. The test result, the inspection's result and whether the pull request
 * changes the checks themselves are passed in by the comment workflow, which reads them from
 * GitHub, not from the report.
 */
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { pathToFileURL } from 'node:url'
import { DIFF_KEYS, LEVELS, LIMITS, fitPluginReport, reportProblem, validReport } from './lib/report-shape.mjs'

export { validReport }

export const MARKER = '<!-- goaldy-plugin-check -->'
/** The comment's budget, well under GitHub's 65,536 characters. */
export const COMMENT_BUDGET = 50_000
const FINDINGS_SHOWN = 60
const CONCLUSIONS = ['success', 'failure', 'skipped', 'cancelled']
const REVIEW_URL = 'https://github.com/nisan-tagar/goaldy/blob/main/docs/plugins/review.md'

/** A value for the comment: one line, at most `max` characters, inside a code span. */
export function code(value, max = 200) {
  const s = String(value ?? '')
    .replace(/[`\r\n\t\u2028\u2029]/g, ' ')
    .replace(/[\u0000-\u001f\u007f\u061c\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, '')
    .replace(/<!--/g, '<!-')
    .slice(0, max)
  return s === '' ? '' : `\`${s}\``
}

const isStr = (v, max) => typeof v === 'string' && v.length <= max

const stub = (folder, message, check = 'check-failed') => ({
  id: folder.slice(0, LIMITS.id), folder: folder.slice(0, LIMITS.folder), template: folder === '_template', status: 'new', version: null, baseVersion: null,
  findings: [{ level: 'error', check, message }], diff: {}, dependencies: [], build: null,
})

export function combine({ reportsDir, pr, head, paths, expect = [], problems = [] }) {
  const byFolder = new Map()
  for (const f of readdirSync(reportsDir).filter((n) => n.endsWith('.json')).sort()) {
    let r = null
    try { r = JSON.parse(readFileSync(join(reportsDir, f), 'utf8')) } catch { r = null }
    if (r && typeof r === 'object' && typeof r.folder === 'string' && Array.isArray(r.findings)) byFolder.set(r.folder, r)
  }
  for (const raw of expect) {
    const id = String(raw).slice(0, LIMITS.folder)
    if (!byFolder.has(id)) byFolder.set(id, stub(id, 'the check wrote no report for this plugin: the check itself failed, so treat the plugin as failing'))
  }
  for (const p of problems) {
    const folder = String(p.id).slice(0, LIMITS.folder)
    const message = String(p.message).slice(0, LIMITS.message)
    const r = byFolder.get(folder)
    if (r) r.findings.unshift({ level: 'error', check: 'plugin-set', message })
    else byFolder.set(folder, stub(folder, message, 'plugin-set'))
  }
  const plugins = [...byFolder.keys()].sort().map((k) => fitPluginReport(byFolder.get(k)))
  // Never cut to fit: past LIMITS.plugins the report fails validation, so the check is red.
  const touched = paths.some((p) => p === 'plugins' || p.startsWith('plugins/'))
  const otherPaths = paths.filter((p) => p !== 'plugins' && !p.startsWith('plugins/')).slice(0, LIMITS.otherPaths).map((p) => p.slice(0, LIMITS.item))
  return { schema: 1, pr, head: String(head).slice(0, LIMITS.head), touched, otherPaths, plugins }
}

/** `items` as code spans, cut whole after `max`, with "and N more". */
function listOf(items, max, width = 120) {
  const shown = items.slice(0, max).map((x) => code(x, width)).join(', ')
  return items.length > max ? `${shown} and ${items.length - max} more` : shown
}

function diffLines(p) {
  const names = { permissions: 'Permissions', requires: 'Abilities', network: 'Network destinations', browser: 'Browser sites', settings: 'Settings', secretSettings: 'Sign-in (secret) settings', dependencies: 'Dependencies' }
  const out = []
  for (const k of DIFF_KEYS) {
    const d = p.diff?.[k]
    if (!d || (d.added.length === 0 && d.removed.length === 0)) continue
    const parts = []
    if (d.added.length) parts.push(`added ${listOf(d.added, 40)}`)
    if (d.removed.length) parts.push(`removed ${listOf(d.removed, 40)}`)
    out.push(`- ${names[k]}: ${parts.join('; ')}`)
  }
  return out
}

const SCAN_LIMITS = [
  'The scan cannot see computed property access, indirect eval, or anything obfuscated, and it reads no dependency\'s code but the bundle\'s rule hits.',
  'A reviewer reads the source and the dependency list: this check prompts the review, it is never a verdict.',
]

/** The comment's markdown. `tests` and `inspect` are the jobs' conclusions; `checksChanged` whether the PR changes .github/ or scripts/. */
export function render(raw, { tests = 'unknown', inspect = 'unknown', checksChanged = false } = {}) {
  const r = validReport(raw)
  const head = [MARKER, '## Plugin check', '']
  if (checksChanged) {
    head.push('> [!CAUTION]', '> This pull request changes `.github/` or `scripts/`: the check below ran the pull request\'s own version of itself, so it proves nothing. Review those files first.', '')
  }
  const footer = ['', ...SCAN_LIMITS, `The check automates part of [the review](${REVIEW_URL}); the owner reads the rest and merges. Nothing here is approval.`]
  if (!r) {
    head.push(`**The check itself failed**: its report is missing, or not in the shape the check writes (inspection: ${CONCLUSIONS.includes(inspect) ? inspect : 'unknown'}). Treat this pull request as failing until the check runs; the run's log says why.`)
    return `${[...head, ...footer].join('\n')}\n`
  }
  const errors = r.plugins.reduce((n, p) => n + p.findings.filter((f) => f.level === 'error').length, 0)
  head.push(`Commit ${code(r.head, 12)}. Tests: **${CONCLUSIONS.includes(tests) ? tests : 'unknown'}**. Errors: **${errors}**.`, '')
  if (r.plugins.length === 0) {
    head.push(r.touched ? 'Nothing was checked, yet this pull request changes `plugins/`: the check itself failed. Treat it as failing.' : 'No plugin changed.', '')
  }

  // Built item by item within the budget: once a line would not fit, the rest is counted, not cut.
  const body = []
  let used = Buffer.byteLength([...head, ...footer].join('\n')) + 400
  let cut = 0
  const push = (line) => {
    const n = Buffer.byteLength(line) + 1
    if (cut > 0 || used + n > COMMENT_BUDGET) { cut++; return false }
    used += n; body.push(line); return true
  }
  for (const p of r.plugins) {
    const ver = p.baseVersion ? `${code(p.baseVersion, 40)} to ${code(p.version, 40)}` : code(p.version, 40)
    if (!push(`### ${code(p.folder, 80)} ${p.status}${p.version ? `, ${ver}` : ''}`)) break
    push('')
    const diff = diffLines(p)
    if (diff.length) { push('**Asks for, compared with the base branch:**'); diff.forEach(push); push('') }
    if (p.build && typeof p.build === 'object') {
      const b = p.build
      push(`**Build:** main.js ${code(b.sha256Main, 64)} (${Number.isInteger(b.bytesMain) ? b.bytesMain : '?'} bytes), manifest.json ${code(b.sha256Manifest, 64)}, from source ${code(p.treeHash, 64)}, built with SDK ${code(b.minAppVersion, 40)}; reproduced: **${b.reproducible === true ? 'yes' : b.reproducible === false ? 'NO' : 'not checked'}**.`)
      push('')
    }
    if (Array.isArray(p.files) && p.files.length) {
      push(`**Plugin files** (read them like code): ${p.files.slice(0, 20).map((f) => `${code(f.path, 80)} ${Number.isInteger(f.bytes) ? f.bytes : '?'} bytes`).join(', ')}${p.files.length > 20 ? ` and ${p.files.length - 20} more` : ''}.`)
      push('')
    }
    if (p.bundle && typeof p.bundle === 'object') {
      const u = p.bundle
      push(`**Bundled:** ${u.inputs} files from ${u.packages.length} packages: ${listOf(u.packages, 40, 80)}.`)
      if (u.hits.length) push(`**Needs a human look** in main.js (a code rule matches; most are a dependency's own): ${listOf(u.hits.map((h) => `${h.check} in ${h.module} x${h.count}`), 15, 160)}.`)
      push('')
    } else if (Array.isArray(p.dependencies) && p.dependencies.length) {
      push(`**Installs ${p.dependencies.length} packages** (the full list is in the run's artefact).`); push('')
    }
    const sorted = [...p.findings].sort((a, b) => LEVELS.indexOf(a.level) - LEVELS.indexOf(b.level))
    let shown = 0
    for (const f of sorted.slice(0, FINDINGS_SHOWN)) {
      const where = isStr(f.file, 300) ? ` ${code(`${f.file}${Number.isInteger(f.line) ? `:${f.line}` : ''}`, 160)}` : ''
      if (!push(`- **${f.level}** ${code(f.check, 40)}${where}: ${code(f.message, 400)}`)) break
      shown++
    }
    if (shown < p.findings.length) push(`- and ${p.findings.length - shown} more findings in the run's artefact`)
    if (p.findings.length === 0) push('- nothing found')
    push('')
  }
  if (cut > 0) body.push(`And ${cut} more lines: the comment is full. Every finding is in the run's artefact and summary.`, '')
  if (r.otherPaths?.length) body.push(`Also changed outside \`plugins/\`: ${listOf(r.otherPaths, 30)}.`)
  return `${[...head, ...body, ...footer].join('\n')}\n`
}

function main() {
  const [cmd, ...rest] = process.argv.slice(2)
  const { values } = parseArgs({ args: rest, options: {
    reports: { type: 'string' }, pr: { type: 'string' }, head: { type: 'string' }, paths: { type: 'string' }, out: { type: 'string' },
    expect: { type: 'string' }, problems: { type: 'string' },
    report: { type: 'string' }, tests: { type: 'string' }, inspect: { type: 'string' }, 'checks-changed': { type: 'string' },
  } })
  const lines = (f) => (f ? readFileSync(f, 'utf8').split('\n').filter(Boolean) : [])
  // The diff's paths, NUL-separated (git diff -z): a name may hold a newline.
  const nulList = (f) => (f ? readFileSync(f, 'utf8').split('\0').filter(Boolean) : [])
  if (cmd === 'combine') {
    const problems = values.problems ? JSON.parse(readFileSync(values.problems, 'utf8')) : []
    const report = combine({ reportsDir: values.reports, pr: Number(values.pr), head: values.head ?? '', paths: nulList(values.paths), expect: lines(values.expect), problems })
    writeFileSync(values.out, `${JSON.stringify(report, null, 2)}\n`)
    return
  }
  if (cmd === 'validate') {
    let raw = null
    try { raw = JSON.parse(readFileSync(values.report, 'utf8')) } catch { raw = null }
    const why = reportProblem(raw)
    if (why) { process.stderr.write(`the report is not in the shape the comment reads (${why}): the check itself failed\n`); process.exit(1) }
    process.stdout.write('the report is in the shape the comment reads\n')
    return
  }
  if (cmd === 'render') {
    let raw = null
    try { raw = JSON.parse(readFileSync(values.report, 'utf8')) } catch { raw = null }
    process.stdout.write(render(raw, { tests: values.tests, inspect: values.inspect, checksChanged: values['checks-changed'] === 'true' }))
    return
  }
  process.stderr.write('Usage: plugin-report.mjs combine|render ...\n')
  process.exit(2)
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main()
