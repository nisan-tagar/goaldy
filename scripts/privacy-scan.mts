/**
 * Scans the working tree (or the staged blobs) for the owner's personal tokens.
 *
 *   pnpm privacy:scan             # tracked and untracked-not-ignored files
 *   pnpm privacy:scan --staged    # what a commit is about to record
 *   pnpm privacy:scan --dir <path> # every file under a folder, such as a built site
 *
 * The list is plaintext, one entry per line, at $GOALDY_PRIVACY_DENYLIST or
 * ~/.config/goaldy/privacy-denylist.txt. It is deliberately NOT in the repo (a
 * committed list, hashed or not, leaks what it names). With no list the scan
 * prints a notice and exits 0. In CI the list comes from the PRIVACY_DENYLIST secret.
 */
import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, relative } from 'node:path'
import { decodeText, findHits, ownerHandle, parseList } from './privacy-scan-core.mts'

const listPath = process.env.GOALDY_PRIVACY_DENYLIST || join(homedir(), '.config', 'goaldy', 'privacy-denylist.txt')
if (!existsSync(listPath)) {
  console.log(`privacy-scan: no list at ${listPath}; nothing to scan (the PRIVACY_DENYLIST secret feeds it in CI; see .github/workflows/privacy-scan.yml).`)
  process.exit(0)
}
const list = parseList(readFileSync(listPath, 'utf8'))
const staged = process.argv.includes('--staged')
const dirAt = process.argv.indexOf('--dir')
const dir = dirAt >= 0 ? process.argv[dirAt + 1] : undefined
if (dirAt >= 0 && !dir) { console.error('privacy-scan: --dir needs a folder'); process.exit(2) }
const run = (args: string[]): Buffer => execFileSync('git', args, { maxBuffer: 256 * 1024 * 1024 })
const names = (out: Buffer): string[] => out.toString('utf8').split('\0').filter(Boolean)

// The lockfile is integrity hashes; its base64 can contain any short substring by chance.
const SKIP = new Set(['pnpm-lock.yaml'])
/** Every file under a folder, as paths relative to the working directory. */
const walk = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap(e => {
  const p = join(d, e.name)
  return e.isDirectory() ? walk(p) : e.isFile() ? [relative('.', p)] : []
})
const files = dir
  ? walk(dir)
  : staged
    ? names(run(['diff', '--cached', '--name-only', '--diff-filter=ACMR', '-z']))
    : names(run(['ls-files', '--cached', '--others', '--exclude-standard', '-z']))

let origin = ''
try { origin = run(['remote', 'get-url', 'origin']).toString('utf8').trim() } catch { /* no remote: nothing is exempt */ }
const owner = ownerHandle(origin)
const handles = owner ? [owner] : []

let failed = 0
for (const file of files) {
  if (SKIP.has(file)) continue
  let buf: Buffer
  try { buf = staged ? run(['show', `:${file}`]) : readFileSync(file) } catch { continue }
  const text = decodeText(buf)
  if (text === null) continue
  for (const h of findHits(text, list, handles)) {
    console.log(`${file}:${h.line}: denylisted token "${h.token}"`)
    failed++
  }
}
process.exit(failed ? 1 : 0)
