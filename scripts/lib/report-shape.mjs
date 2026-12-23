/**
 * The plugin check's report: its one shape and its limits, for every script that writes or reads
 * it. plugin-check.mjs writes each plugin's report through `fitPluginReport`, which cuts any value
 * over its limit and records that as an error; plugin-report.mjs combines and renders with
 * `validReport`; the check's last step runs `plugin-report.mjs validate`, the same function, on the
 * report it uploads. So a report the checker can write is always one the renderer accepts, and one
 * the renderer would refuse fails the check (fix round 2, N1).
 */

export const LIMITS = {
  plugins: 1000, findings: 2000, folder: 80, id: 80, version: 80, check: 40, message: 1000, file: 300,
  head: 64, hash: 64, list: 5000, item: 300, otherPaths: 500, hits: 200, module: 300, files: 200,
}
export const LEVELS = ['error', 'warning', 'info']
export const STATUSES = ['new', 'changed', 'unchanged', 'removed']
export const DIFF_KEYS = ['permissions', 'requires', 'network', 'browser', 'settings', 'secretSettings', 'dependencies']
export const OVER_LIMIT = 'a value in this report was over its limit and was cut: names, paths, scripts and versions are bounded (scripts/lib/report-shape.mjs)'

const isStr = (v, max) => typeof v === 'string' && v.length <= max
const optStr = (v, max) => v === undefined || v === null || isStr(v, max)
const strList = (v, n = LIMITS.list, max = LIMITS.item) => Array.isArray(v) && v.length <= n && v.every((x) => isStr(x, max))

/** Why one plugin's report is not in the shape, or null. */
export function pluginReportProblem(p) {
  if (!p || typeof p !== 'object') return 'a plugin report is not an object'
  if (!isStr(p.folder, LIMITS.folder) || !isStr(p.id, LIMITS.id)) return 'folder or id'
  if (!STATUSES.includes(p.status)) return 'status'
  if (!optStr(p.version, LIMITS.version) || !optStr(p.baseVersion, LIMITS.version) || !optStr(p.treeHash, LIMITS.hash)) return 'version or treeHash'
  if (!Array.isArray(p.findings) || p.findings.length > LIMITS.findings) return 'findings'
  for (const f of p.findings) {
    if (!LEVELS.includes(f?.level) || !isStr(f.check, LIMITS.check) || !isStr(f.message, LIMITS.message)) return 'a finding'
    if (!optStr(f.file, LIMITS.file) || (f.line !== undefined && !Number.isInteger(f.line))) return 'a finding\'s file or line'
  }
  for (const k of DIFF_KEYS) {
    const d = p.diff?.[k]
    if (d !== undefined && (!strList(d.added) || !strList(d.removed))) return `diff.${k}`
  }
  if (p.dependencies !== undefined && !strList(p.dependencies)) return 'dependencies'
  if (p.files !== undefined) {
    if (!Array.isArray(p.files) || p.files.length > LIMITS.files) return 'files'
    if (!p.files.every((f) => isStr(f?.path, LIMITS.file) && Number.isInteger(f.bytes) && optStr(f.sha256, LIMITS.hash))) return 'a file'
  }
  const b = p.build
  if (b !== undefined && b !== null) {
    if (typeof b !== 'object' || !optStr(b.sha256Main, LIMITS.hash) || !optStr(b.sha256Manifest, LIMITS.hash) || !optStr(b.minAppVersion, LIMITS.version)) return 'build'
    if (b.bytesMain !== undefined && !Number.isInteger(b.bytesMain)) return 'build.bytesMain'
    if (![true, false, null, undefined].includes(b.reproducible)) return 'build.reproducible'
  }
  const u = p.bundle
  if (u !== undefined && u !== null) {
    if (typeof u !== 'object' || !Number.isInteger(u.inputs) || !strList(u.packages) || !strList(u.outside)) return 'bundle'
    if (!Array.isArray(u.hits) || u.hits.length > LIMITS.hits || !u.hits.every((h) => isStr(h?.check, LIMITS.check) && isStr(h.module, LIMITS.module) && Number.isInteger(h.count))) return 'bundle.hits'
  }
  return null
}

/** Why the combined report is not in the shape, or null. */
export function reportProblem(r) {
  if (!r || typeof r !== 'object' || r.schema !== 1) return 'not a report'
  if (!Array.isArray(r.plugins)) return 'plugins'
  if (r.plugins.length > LIMITS.plugins) return `more than ${LIMITS.plugins} plugins`
  if (!Number.isInteger(r.pr) || !isStr(r.head, LIMITS.head) || !strList(r.otherPaths ?? [], LIMITS.otherPaths)) return 'pr, head or otherPaths'
  if (r.touched !== undefined && typeof r.touched !== 'boolean') return 'touched'
  for (const p of r.plugins) { const why = pluginReportProblem(p); if (why) return `${String(p?.folder ?? '?').slice(0, 80)}: ${why}` }
  return null
}

export const validPluginReport = (p) => pluginReportProblem(p) === null
/** The report, if it is in the shape; otherwise null. */
export const validReport = (r) => (reportProblem(r) === null ? r : null)

/**
 * Cuts every value of a plugin's report to its limit, in place, and adds one error finding when
 * anything was cut: a report the checker writes always validates, and an over-long value fails.
 */
export function fitPluginReport(r) {
  let cut = false
  const str = (v, max) => { if (typeof v !== 'string') return v; if (v.length > max) { cut = true; return v.slice(0, max) } return v }
  const list = (v, n = LIMITS.list, max = LIMITS.item) => {
    if (!Array.isArray(v)) return v
    if (v.length > n) cut = true
    return v.slice(0, n).map((x) => str(String(x), max))
  }
  r.folder = str(String(r.folder ?? ''), LIMITS.folder)
  r.id = str(String(r.id ?? r.folder), LIMITS.id)
  for (const k of ['version', 'baseVersion']) if (typeof r[k] === 'string' && r[k].length > LIMITS.version) { r[k] = null; cut = true }
  if (!Array.isArray(r.findings)) r.findings = []
  if (r.findings.length > LIMITS.findings - 1) { r.findings = r.findings.slice(0, LIMITS.findings - 1); cut = true }
  for (const f of r.findings) {
    f.check = str(String(f.check), LIMITS.check)
    f.message = str(String(f.message), LIMITS.message)
    if (f.file !== undefined && String(f.file).length > LIMITS.file) { delete f.file; delete f.line; cut = true }
  }
  for (const k of DIFF_KEYS) {
    const d = r.diff?.[k]
    if (d) { d.added = list(d.added); d.removed = list(d.removed) }
  }
  if (r.dependencies !== undefined) r.dependencies = list(r.dependencies)
  if (Array.isArray(r.files)) {
    if (r.files.length > LIMITS.files) { r.files = r.files.slice(0, LIMITS.files); cut = true }
    for (const f of r.files) f.path = str(String(f.path), LIMITS.file)
  }
  if (r.build && typeof r.build === 'object') r.build.minAppVersion = str(r.build.minAppVersion, LIMITS.version)
  if (r.bundle && typeof r.bundle === 'object') {
    r.bundle.packages = list(r.bundle.packages)
    r.bundle.outside = list(r.bundle.outside)
    if (r.bundle.hits.length > LIMITS.hits) { r.bundle.hits = r.bundle.hits.slice(0, LIMITS.hits); cut = true }
    for (const h of r.bundle.hits) h.module = str(h.module, LIMITS.module)
  }
  if (cut) r.findings.push({ level: 'error', check: 'over-limit', message: OVER_LIMIT })
  return r
}
