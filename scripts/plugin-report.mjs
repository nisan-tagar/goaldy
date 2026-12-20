#!/usr/bin/env node
/**
 * The plugin check's report: combined from each plugin's (plugin-check.mjs), and rendered as the
 * pull request comment.
 *
 *   node scripts/plugin-report.mjs combine --reports <dir> --pr <n> --head <sha> --paths <file> \
 *     [--expect <ids file>] [--problems <json file>] --out report.json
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

export const MARKER = '<!-- goaldy-plugin-check -->'
/** The comment's budget, well under GitHub's 65,536 characters. */
export const COMMENT_BUDGET = 50_000
const LEVELS = ['error', 'warning', 'info']
const FINDINGS_SHOWN = 60
const DIFF_KEYS = ['permissions', 'requires', 'network', 'browser', 'settings', 'secretSettings', 'dependencies']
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

const isStr = (v, max = 2000) => typeof v === 'string' && v.length <= max
const strList = (v, n = 500, max = 300) => Array.isArray(v) && v.length <= n && v.every((x) => isStr(x, max))
const optStr = (v, max) => v === undefined || v === null || isStr(v, max)

/** The report, if it has the shape this script writes; otherwise null. */
export function validReport(r) {
  if (!r || typeof r !== 'object' || r.schema !== 1 || !Array.isArray(r.plugins) || r.plugins.length > 100) return null
  if (!Number.isInteger(r.pr) || !isStr(r.head, 64) || !strList(r.otherPaths ?? [])) return null
  if (r.touched !== undefined && typeof r.touched !== 'boolean') return null
  for (const p of r.plugins) {
    if (!p || !isStr(p.folder, 80) || !isStr(p.id, 80) || !['new', 'changed', 'unchanged', 'removed'].includes(p.status)) return null
    if (!optStr(p.version, 80) || !optStr(p.baseVersion, 80) || !optStr(p.treeHash, 64)) return null
    if (!Array.isArray(p.findings) || p.findings.length > 2000) return null
    for (const f of p.findings) {
      if (!LEVELS.includes(f?.level) || !isStr(f.check, 40) || !isStr(f.message, 1000)) return null
      if (!optStr(f.file, 300) || (f.line !== undefined && !Number.isInteger(f.line))) return null
    }
    for (const k of DIFF_KEYS) {
      const d = p.diff?.[k]
      if (d !== undefined && (!strList(d.added, 5000) || !strList(d.removed, 5000))) return null
    }
    if (p.dependencies !== undefined && !strList(p.dependencies, 5000)) return null
    const b = p.build
    if (b !== undefined && b !== null) {
      if (typeof b !== 'object' || !optStr(b.sha256Main, 64) || !optStr(b.sha256Manifest, 64) || !optStr(b.minAppVersion, 80)) return null
      if (b.bytesMain !== undefined && !Number.isInteger(b.bytesMain)) return null
      if (![true, false, null, undefined].includes(b.reproducible)) return null
    }
    const u = p.bundle
    if (u !== undefined && u !== null) {
      if (typeof u !== 'object' || !Number.isInteger(u.inputs) || !strList(u.packages, 5000) || !strList(u.outside, 5000)) return null
      if (!Array.isArray(u.hits) || u.hits.length > 200 || !u.hits.every((h) => isStr(h?.check, 40) && isStr(h.module, 300) && Number.isInteger(h.count))) return null
    }
  }
  return r
}

const stub = (folder, message, check = 'check-failed') => ({
  id: folder, folder, template: folder === '_template', status: 'new', version: null, baseVersion: null,
  findings: [{ level: 'error', check, message }], diff: {}, dependencies: [], build: null,
})

export function combine({ reportsDir, pr, head, paths, expect = [], problems = [] }) {
  const byFolder = new Map()
  for (const f of readdirSync(reportsDir).filter((n) => n.endsWith('.json')).sort()) {
    let r = null
    try { r = JSON.parse(readFileSync(join(reportsDir, f), 'utf8')) } catch { r = null }
    if (r && typeof r === 'object' && typeof r.folder === 'string' && Array.isArray(r.findings)) byFolder.set(r.folder, r)
  }
  for (const id of expect) {
    if (!byFolder.has(id)) byFolder.set(id, stub(id, 'the check wrote no report for this plugin: the check itself failed, so treat the plugin as failing'))
  }
  for (const p of problems) {
    const folder = String(p.id).slice(0, 80)
    const message = String(p.message).slice(0, 1000)
    const r = byFolder.get(folder)
    if (r) r.findings.unshift({ level: 'error', check: 'plugin-set', message })
    else byFolder.set(folder, stub(folder, message, 'plugin-set'))
  }
  const plugins = [...byFolder.keys()].sort().map((k) => byFolder.get(k))
  return { schema: 1, pr, head, touched: paths.some((p) => p.startsWith('plugins/')), otherPaths: paths.filter((p) => !p.startsWith('plugins/')).slice(0, 500), plugins }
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

const LIMITS = [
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
  const footer = ['', ...LIMITS, `The check automates part of [the review](${REVIEW_URL}); the owner reads the rest and merges. Nothing here is approval.`]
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
  if (cmd === 'combine') {
    const problems = values.problems ? JSON.parse(readFileSync(values.problems, 'utf8')) : []
    const report = combine({ reportsDir: values.reports, pr: Number(values.pr), head: values.head ?? '', paths: lines(values.paths), expect: lines(values.expect), problems })
    writeFileSync(values.out, `${JSON.stringify(report, null, 2)}\n`)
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
