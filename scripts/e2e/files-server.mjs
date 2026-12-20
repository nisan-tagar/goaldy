// The smoke test's TLS file server (smoke.sh, compose.smoke.yml service `files`). One process
// answers three names, by the Host header, inside the smoke project's networks only:
// - `github.com` answers every GET with a 302 to the same path on its asset host, as a real
//   release download does;
// - `release-assets.githubusercontent.com` serves /www/release: the release files, at exactly
//   the paths Goaldy derives for a plugin version;
// - `plugins.smoke.test` serves /www/catalogue: plugins.json and the icons.
// Its certificate is the run's own throwaway one. Every request is logged as one JSON line.
import { readFileSync, statSync } from 'node:fs'
import { createServer } from 'node:https'
import { extname, join, normalize } from 'node:path'

const ROOTS = { 'release-assets.githubusercontent.com': '/www/release', 'plugins.smoke.test': '/www/catalogue' }
const TYPES = { '.json': 'application/json', '.js': 'application/javascript', '.png': 'image/png' }

createServer({ key: readFileSync('/tls/server.key'), cert: readFileSync('/tls/server.pem') }, (req, res) => {
  const host = (req.headers.host ?? '').replace(/:443$/, '')
  const path = new URL(req.url ?? '/', 'https://x').pathname
  const answer = (status, type, body, headers = {}) => {
    process.stdout.write(`${JSON.stringify({ host, method: req.method, path, status })}\n`)
    res.writeHead(status, { 'content-type': type, 'content-length': Buffer.byteLength(body), ...headers })
    res.end(body)
  }
  if (req.method !== 'GET') return answer(405, 'text/plain', 'no')
  if (host === 'github.com') return answer(302, 'text/plain', '', { location: `https://release-assets.githubusercontent.com${path}` })
  const root = ROOTS[host]
  const file = root === undefined ? null : normalize(join(root, path))
  if (file === null || !file.startsWith(`${root}/`)) return answer(404, 'text/plain', 'not found')
  try {
    if (!statSync(file).isFile()) return answer(404, 'text/plain', 'not found')
    return answer(200, TYPES[extname(file)] ?? 'application/octet-stream', readFileSync(file))
  } catch {
    return answer(404, 'text/plain', 'not found')
  }
}).listen(443, () => process.stdout.write(`${JSON.stringify({ event: 'listening' })}\n`))
