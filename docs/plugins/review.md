# Reviewing a plugin

No plugin is merged here, and so none is listed in Goaldy's catalogue, until it has passed this
review. The plugin host limits what a plugin can reach, but deliberately not everything: what it
leaves open is closed only here. The owner approves every merge. An agent may run the review
([the review-a-goaldy-plugin skill](../../.claude/skills/review-a-goaldy-plugin/SKILL.md)) and
write the verdict; it never merges.

## What the host stops anyway, and what only review stops

From the plugin host's isolation (a separate user per plugin, Node's permission model, its own
container and network, the relay to Goaldy). Node documents its permission model as no security
boundary against malicious code: where it is the only layer, the table says so.

| A plugin that tries to | Stopped by |
|---|---|
| Use a credential for Goaldy | The host: it never gets one. Its calls to Goaldy go through the host, which adds the job's token; port 3000 refuses that token |
| Call Goaldy beyond the five write routes, or for an account the household did not connect | The host's relay refuses it; Goaldy checks again |
| Write without the permission, or before an account's History from | Goaldy refuses it |
| Read Goaldy's data, the host's key, its socket, another plugin's files | The plugin's own user, the container, and Node's permission model |
| Write a file outside its job folder | Node's permission model, its own user, a read-only root |
| Start a program, a worker, a native addon | Node's permission model **alone** |
| Outlive its job, take more memory, time or requests than its limits | The host: the process group and the user are killed after every job; the memory cap, the deadline, 20,000 requests |
| Change a published version after a household has seen it | Goaldy's pinned checksums, and immutable releases |
| Send the household's sign-in details anywhere | **Only review.** A plugin can open a connection to anywhere: the internet, the LAN, a cloud metadata address, a port Goaldy publishes on the machine (where it holds no credential, and reaches what any machine on the LAN reaches) |
| Write false figures, or delete its own trades, on accounts it is approved for | **Only review**, and the household who reads the figures |
| Hide what it does: encoded or minified code, behaviour that changes by date or by an answer from a server | **Only review** |
| Bring any of the above in a dependency | **Only review** |
| Use its browser to read a file the browser's user can read, or escape the page's renderer (Chromium's own sandbox is off in the container) | The browser's own user and the container only; **review** for the intent |
| Pretend to be another provider, or describe itself falsely | **Only review** |
| Run from a folder the household placed by hand | Nothing here: a plugin from a folder skips this review entirely, and the household that installs it trusts it |
| Be malicious in its very first published version | **Only review**: Goaldy's checksum pin protects a version only after it has seen it, and the catalogue is not yet signed |

## Who approves

The owner, by merging. `CODEOWNERS` requires the owner's review on `plugins/`, `.github/`,
`scripts/` and the compose files. An agent's verdict, a passing check or another reviewer's
approval is evidence for the owner, never approval.

## The checklist

Run it on every pull request that touches `plugins/`. Each item gets **pass**, **fails** or
**n/a**, with the evidence (a file and line, a command's output). The automated part is in the
Plugin check comment; read the code for the rest.

### 1. Scope

- [ ] The pull request changes one plugin's folder and nothing else. A change to `.github/`,
      `scripts/` or another plugin is a separate pull request, reviewed on its own: until then the
      check's results prove nothing (the comment says so).
- [ ] `version` is raised (checked).

### 2. Permissions

- [ ] Each permission is used by the code, and the description says why. No permission "for later".
- [ ] `trades:delete` only with a reason to correct the plugin's own trades.
- [ ] `requires: ["browser"]` only when the provider has no usable API.
- [ ] `maxJobMinutes` above 15 only with a reason.

### 3. Destinations

- [ ] Every host in `destinations.json` belongs to the provider, and is named in the pull request.
- [ ] Every address the code builds (from a setting, a template, an answer) resolves only to those
      hosts. The check finds literal ones; read the rest.
- [ ] For a browser plugin: every site it opens is in `browser`, and it follows no link the page
      gives it to anywhere else.
- [ ] Nothing reaches this machine, the LAN, a metadata address or Goaldy.

### 4. Code

- [ ] No dynamic code: `eval`, `new Function`, string timers, code loaded from an address,
      `child_process`, workers, `vm`, native addons, WebAssembly without its source (checked;
      also read for disguised forms, such as `globalThis['ev' + 'al']`).
- [ ] No obfuscated, minified, generated or encoded source; every string means what it says.
- [ ] Nothing that changes behaviour by the date, by an environment variable or by a server's
      answer beyond the provider's data.
- [ ] Files only inside `ctx.tmpDir`; nothing read outside it.
- [ ] Code run in the provider's page (`page.evaluate` and the like) only reads that page.

### 5. Dependencies

- [ ] Every dependency is needed, pinned to one exact version, and its name is the package's own
      (no alias); `package-lock.json` is committed and from registry.npmjs.org only (checked).
- [ ] No install script anywhere in the tree, but the SDK's own bundler, which CI never runs
      (checked).
- [ ] Each new dependency was looked at: its repository, its maintainers, its age, what it does
      at import. Fewer is better; none is best.

### 6. Sign-in details

- [ ] Every sign-in value is a `secret` setting.
- [ ] It is sent only to the provider's hosts, only over HTTPS.
- [ ] It is never logged, never put in `progress`, a warning, a message, an account's name or id,
      or `state`.
- [ ] Anything the provider returns that works as a sign-in (a session token, a cookie) is kept
      only for the job, or, if the next job needs it, in `state` with the reason written down.

### 7. Writes

- [ ] Only to `ctx.accounts`, nothing dated before each one's `historyFrom` (a test shows it).
- [ ] Every write is safe to repeat: a trade carries a stable `externalId`.
- [ ] Amounts in major units (`12.50`), in the account's currency.
- [ ] A deletion only of trades this plugin wrote, and only to correct them.

### 8. The build

- [ ] No built file in the folder (checked). The `main.js` households get is the one CI builds
      from the merged source.
- [ ] The two builds in the check match (`reproduced: yes`).

### 9. Resources

- [ ] Requests are bounded: no loop that runs until the provider stops answering, pages with an
      end, a sensible count against 20,000.
- [ ] Memory is bounded: no whole history held at once when it can be streamed.
- [ ] Every request takes `ctx.signal`.

### 10. Texts

- [ ] The name, description and labels say what the plugin is and does, and name the provider
      truthfully. The author is the person or handle that answers for it.

### 11. An update

- [ ] Anything this version asks beyond the last one (permissions, abilities, destinations, secret
      settings, dependencies: the comment lists them) is justified, and the pull request's title
      says it in plain words: it becomes the release notes the household sees with the update.

### Verdict

**Approve**, **changes needed** (with each item to fix) or **reject** (with the reason), and the
evidence for every item. The owner merges.

## After the merge

`plugin-publish.yml` builds the merged source again, releases `<id>-<version>` with `main.js` and
`manifest.json`, downloads both back to check their SHA-256, and rebuilds the catalogue; `pages.yml`
refuses to publish a catalogue in which a released version's files changed. Check the release
has exactly those two files and that `plugins.json` lists them with the same SHA-256.

## Settings the owner turns on by hand

None of this is in a file; GitHub keeps it. In order:

1. **Pages**: Settings › Pages › Source: GitHub Actions. The `github-pages` environment deploys
   from `main` only (its default rule; keep it).
2. **Actions permissions**: Settings › Actions › General: Workflow permissions **Read repository
   contents** (each workflow asks for more where it needs it); **Allow GitHub Actions to create
   and approve pull requests** off; Actions **Allow actions created by GitHub** only (every action
   here is GitHub's, pinned by commit).
3. **Fork pull requests**: Settings › Actions › General › Approval for running fork pull request
   workflows: **Require approval for all external contributors**.
4. **Immutable releases**: Settings › General › Releases: **Enable release immutability**, before
   the first plugin release.
5. **Branch protection** on `main` (a ruleset): require a pull request; require review from Code
   Owners; dismiss approvals on new commits; require the checks **inspect** and **test** (Plugin
   check) and **privacy-scan**; block force pushes and deletion; include administrators.
6. **Tags**: an immutable release locks its tag, so a published version's tag cannot be moved or
   deleted; no tag rule beyond that is needed.
7. **No secret** is needed by any plugin workflow. Keep it so: a plugin workflow that asks for a
   secret is a change to review on its own.

## Owner prerequisites for the end-to-end run

`plugin-e2e.yml` runs weekly on the published images. It stops with one line until:

- `ghcr.io/nisan-tagar/goaldy` has a release with the plugin layer (`GET /api/plugin-host`
  answers, not 404), and the package is public;
- `ghcr.io/nisan-tagar/goaldy-plugin-host` exists and is **public**: GitHub creates a new package
  private; Package settings › Change visibility;
- `@goaldy/sdk` is on npm and `scripts/pin-sdk.mjs` has pinned the plugins here to it.
