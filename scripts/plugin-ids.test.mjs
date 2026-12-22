// node --test scripts/*.test.mjs
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { changedFolders, pluginSet } from './plugin-ids.mjs'

const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.test', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.test' } }).trim()
const put = (root, path, text = 'x\n') => { mkdirSync(join(root, path, '..'), { recursive: true }); writeFileSync(join(root, path), text) }

/** A repository whose base has plugins/sample and plugins/old; `edit` makes the head commit. */
function repo(edit) {
  const root = mkdtempSync(join(tmpdir(), 'plugin-ids-'))
  git(root, 'init', '-q', '-b', 'main')
  put(root, 'plugins/sample/manifest.json', '{}\n')
  put(root, 'plugins/old/manifest.json', '{}\n')
  put(root, 'docs/x/manifest.json', '{}\n')
  git(root, 'add', '-A'); git(root, 'commit', '-q', '-m', 'base')
  const base = git(root, 'rev-parse', 'HEAD')
  edit(root)
  git(root, 'add', '-A'); git(root, 'commit', '-q', '-m', 'head')
  return { root, base }
}

test('the changed folders are every first segment under plugins/, a bare path included', () => {
  assert.deepEqual(changedFolders(['plugins/a/x.ts', 'plugins/evil', 'plugins/b/c/d', 'docs/plugins/x.md', 'plugins/a/y']), ['a', 'b', 'evil'])
})

test('a plain change is one plugin to check; a removed folder is listed as removed', () => {
  const { root, base } = repo((r) => { put(r, 'plugins/sample/src/main.ts'); git(r, 'rm', '-rq', 'plugins/old') })
  const s = pluginSet({ repo: root, base, head: 'HEAD' })
  assert.deepEqual(s.ids, ['sample'])
  assert.deepEqual(s.removed, ['old'])
  assert.deepEqual(s.problems, [])
  assert.equal(s.touched, true)
})

test('a plugin folder that is a symlink is an error, never a plugin', () => {
  const { root, base } = repo((r) => symlinkSync('../docs/x', join(r, 'plugins', 'evil')))
  const s = pluginSet({ repo: root, base, head: 'HEAD' })
  assert.deepEqual(s.ids, [])
  assert.deepEqual(s.problems.map((p) => p.id), ['evil'])
  assert.match(s.problems[0].message, /symbolic link/)
})

test('a file named like a plugin, a gitlink and a bad name are errors', () => {
  const { root, base } = repo((r) => {
    put(r, 'plugins/lonely', 'not a folder\n')
    put(r, 'plugins/Bad_Name/manifest.json')
    // A repository inside: `git add` records it as a gitlink (mode 160000).
    put(r, 'plugins/sub/manifest.json'); git(join(r, 'plugins', 'sub'), 'init', '-q'); git(join(r, 'plugins', 'sub'), 'add', '-A')
    git(join(r, 'plugins', 'sub'), 'commit', '-q', '-m', 'inner')
  })
  const s = pluginSet({ repo: root, base, head: 'HEAD' })
  assert.deepEqual(s.ids, [])
  const by = Object.fromEntries(s.problems.map((p) => [p.id, p.message]))
  assert.match(by.lonely, /a file, not a folder/)
  assert.match(by.sub, /submodule/)
  assert.match(by.Bad_Name, /not a plugin id/)
})

test('a link or a submodule inside a plugin folder is an error for that plugin', () => {
  const { root, base } = repo((r) => { symlinkSync('.', join(r, 'plugins', 'sample', 'loop')) })
  const s = pluginSet({ repo: root, base, head: 'HEAD' })
  assert.deepEqual(s.ids, ['sample'])
  assert.deepEqual(s.problems.map((p) => p.id), ['sample'])
  assert.match(s.problems[0].message, /plugins\/sample\/loop is a symbolic link/)
})

test('a committed node_modules is an error for that plugin', () => {
  const { root, base } = repo((r) => put(r, 'plugins/sample/node_modules/x/index.js'))
  const s = pluginSet({ repo: root, base, head: 'HEAD' })
  assert.match(s.problems.map((p) => p.message).join(), /node_modules is committed/)
})

test('all: every entry under plugins/ in the head tree, with the same refusals', () => {
  const { root } = repo((r) => symlinkSync('../docs/x', join(r, 'plugins', 'evil')))
  const s = pluginSet({ repo: root, head: 'HEAD', all: true })
  assert.deepEqual(s.ids, ['old', 'sample'])
  assert.deepEqual(s.problems.map((p) => p.id), ['evil'])
})

test('nothing under plugins/ changed: no plugin, not touched', () => {
  const { root, base } = repo((r) => put(r, 'docs/y.md'))
  const s = pluginSet({ repo: root, base, head: 'HEAD' })
  assert.deepEqual([s.ids, s.problems, s.touched], [[], [], false])
})

test('a name with a newline is a problem whose message holds no line break (fix round 2)', () => {
  const { root, base } = repo((r) => put(r, 'plugins/a\n::warning::spoof/manifest.json'))
  const s = pluginSet({ repo: root, base, head: 'HEAD' })
  assert.equal(s.problems.length, 1)
  assert.doesNotMatch(s.problems[0].message, /[\r\n]/)
  assert.ok(!s.problems[0].id.includes('\n'))
})

test('plugins/ itself as a symbolic link is a problem, and the change touches plugins (fix round 2)', () => {
  const { root, base } = repo((r) => { git(r, 'rm', '-rq', 'plugins'); symlinkSync('docs', join(r, 'plugins')) })
  const s = pluginSet({ repo: root, base, head: 'HEAD' })
  assert.deepEqual(s.problems.map((p) => p.id), ['plugins'])
  assert.match(s.problems[0].message, /plugins is a symbolic link/)
  assert.equal(s.touched, true)
  assert.deepEqual(s.ids, [])
  assert.deepEqual(pluginSet({ repo: root, head: 'HEAD', all: true }).problems.map((p) => p.id), ['plugins'])
})
