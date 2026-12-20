// The smoke test's household client (smoke.sh, compose.smoke.yml service `client`): one call to
// Goaldy over the project's network, as a household's script makes it. The token and the body
// come from the environment (SMOKE_TOKEN, SMOKE_BODY), never argv.
//   node api.mjs METHOD PATH [token|none]
// Prints the status on the first line and the body after it; `000` and why when no answer came.
const [method, path, auth = 'token'] = process.argv.slice(2)
const headers = {}
if (auth === 'token') headers.authorization = `Bearer ${process.env.SMOKE_TOKEN ?? ''}`
const body = process.env.SMOKE_BODY || undefined
if (body) headers['content-type'] = 'application/json'
try {
  const res = await fetch(`http://goaldy:3000${path}`, { method, headers, ...(body ? { body } : {}), signal: AbortSignal.timeout(60_000) })
  process.stdout.write(`${res.status}\n${await res.text()}\n`)
} catch (e) {
  process.stdout.write(`000\n${e?.cause?.code ?? e?.name ?? 'error'}\n`)
}
