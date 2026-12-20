#!/usr/bin/env node
/**
 * Which plugins a change touches, read from git's own record of the trees, never from a glob or
 * a walk that follows links.
 *
 *   node scripts/plugin-ids.mjs --repo <checkout> --base <sha> [--head <rev>]   # what a change touches
 *   node scripts/plugin-ids.mjs --repo <checkout> --all [--head <rev>]          # every plugin
 *
 * Prints `{ ids, removed, problems, touched }`. `ids` are real folders (git mode 040000) named as a
 * plugin id: the only ones to check, build or publish. `problems` are what may never pass: an
 * entry under plugins/ that is a symbolic link, a file, a submodule or a name that is not an id,
 * and any link or submodule inside a plugin folder. `touched` is whether the change has any path
 * under plugins/: "no plugin changed" is true only when it is false.
 */
import { execFileSync } from 'node:child_process'
import { parseArgs } from 'node:util'
import { pathToFileURL } from 'node:url'

/** `_template` is checked and tested like a plugin; it is never published. */
export const FOLDER_PATTERN = /^(?:_template|[a-z0-9][a-z0-9-]{0,63})$/
const KIND = { '040000': 'folder', '120000': 'link', '160000': 'submodule' }

/** The first segment under plugins/ of every changed path, a path that is plugins/<name> itself included. */
export function changedFolders(paths) {
  const out = new Set()
  for (const p of paths) {
    const m = /^plugins\/([^/]+)(?:\/|$)/.exec(p)
    if (m) out.add(m[1])
  }
  return [...out].sort()
}

const git = (repo, args) => execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })

/** The entries of `path` at `rev`: name, kind (folder, link, submodule, file). With `recursive`, every entry below. */
function entries(repo, rev, path, recursive = false) {
  let out
  try { out = git(repo, ['ls-tree', '-z', ...(recursive ? ['-r', '-t'] : []), rev, '--', path]) } catch { return [] }
  return out.split('\0').filter(Boolean).map((line) => {
    const [meta, name] = line.split('\t')
    const mode = meta.split(' ')[0]
    return { name, kind: KIND[mode] ?? 'file' }
  })
}

const what = { link: 'a symbolic link', file: 'a file, not a folder', submodule: 'a submodule (a gitlink)' }

/**
 * A name from the tree, as it may be printed: a git path can hold a newline, which in a workflow
 * log would start a workflow command. JSON's escapes leave no line break or control; at most 80.
 */
export const shown = (name) => {
  const s = JSON.stringify(String(name)).slice(1, -1)
  return s.length > 80 ? `${s.slice(0, 77)}...` : s
}

export function pluginSet({ repo, base = null, head = 'HEAD', all = false }) {
  // plugins/ itself must be a plain folder: a link there would swap every plugin at once.
  const top = entries(repo, head, 'plugins').find((e) => e.name === 'plugins')
  if (top && top.kind !== 'folder') {
    return { ids: [], removed: [], problems: [{ id: 'plugins', message: `plugins is ${what[top.kind]}: it must be a plain folder` }], touched: true }
  }
  const atHead = new Map(entries(repo, head, 'plugins/').map((e) => [e.name.slice('plugins/'.length), e.kind]))
  const atBase = base ? new Map(entries(repo, base, 'plugins/').map((e) => [e.name.slice('plugins/'.length), e.kind])) : new Map()
  let names
  let touched
  if (all) { names = [...atHead.keys()].sort(); touched = names.length > 0 } else {
    const paths = git(repo, ['diff', '--name-only', '-z', '--no-renames', base, head]).split('\0').filter(Boolean)
    names = changedFolders(paths)
    touched = names.length > 0
  }
  const ids = []
  const removed = []
  const problems = []
  for (const name of names) {
    const kind = atHead.get(name)
    if (kind === undefined) { if (atBase.get(name) === 'folder') removed.push(name); continue }
    if (!FOLDER_PATTERN.test(name)) { problems.push({ id: shown(name), message: `plugins/${shown(name)} is not a plugin id (lowercase letters, digits and dashes, up to 64)` }); continue }
    if (kind !== 'folder') { problems.push({ id: name, message: `plugins/${name} is ${what[kind]}: only a plain folder can be a plugin` }); continue }
    ids.push(name)
    for (const e of entries(repo, head, `plugins/${name}/`, true)) {
      if (e.kind === 'link' || e.kind === 'submodule') problems.push({ id: name, message: `${shown(e.name)} is ${what[e.kind]}: a plugin folder holds plain files only` })
      else if (e.kind === 'folder' && e.name.split('/').pop() === 'node_modules') problems.push({ id: name, message: `${shown(e.name)} is committed: dependencies come from the lockfile, never from the repository` })
    }
  }
  return { ids, removed, problems, touched }
}

function main() {
  const { values } = parseArgs({ options: { repo: { type: 'string' }, base: { type: 'string' }, head: { type: 'string' }, all: { type: 'boolean' } } })
  if (!values.repo || (!values.all && !values.base)) {
    process.stderr.write('Usage: plugin-ids.mjs --repo <dir> (--base <sha> | --all) [--head <rev>]\n'); process.exit(2)
  }
  process.stdout.write(`${JSON.stringify(pluginSet({ repo: values.repo, base: values.base ?? null, head: values.head ?? 'HEAD', all: values.all === true }))}\n`)
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main()
