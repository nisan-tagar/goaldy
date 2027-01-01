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
| Change a published version after a household has seen it | Goaldy's pinned checksums, and immutable releases once the owner enables them (below) |
| Send the household's sign-in details anywhere | **Only review.** A plugin can open a connection to anywhere: the internet, the LAN, a cloud metadata address, a port Goaldy publishes on the machine (where it holds no credential, and reaches what any machine on the LAN reaches) |
| Write false figures, or delete its own trades, on accounts it is approved for | **Only review**, and the household who reads the figures |
| Hide what it does: encoded or minified code, behaviour that changes by date or by an answer from a server | **Only review** |
| Bring any of the above in a dependency | **Only review** |
| Use its browser to read a file the browser's user can read, or escape the page's renderer (Chromium's own sandbox is off in the container) | The browser's own user and the container only; **review** for the intent |
| Pretend to be another provider, or describe itself falsely | **Only review** |
| Run from a folder the household placed by hand | Nothing here: a plugin from a folder skips this review entirely, and the household that installs it trusts it |
| Be malicious in its very first published version | **Only review**: Goaldy's checksum pin protects a version only after it has seen it, and the catalogue is not yet signed |

## What the automated check is, and is not

The Plugin check fails closed: a plugin it was asked about and could not check, a link, a file or
a submodule under `plugins/`, or a report it cannot read is an error and a red check, never "No
plugin changed". It reads every file in the plugin folder (any kind it cannot read is refused),
refuses an import from outside the folder or of an undeclared package, and lists what the built
`main.js` bundles, with the lines where a code rule matches, for a human look. It holds the page's
files (`README.md`, `CHANGELOG.md` with this version's section, `doc-assets/*.png`) to the SDK's
limits, and checks that the build lists each one with its SHA-256. It does not read what they say.

It cannot see computed property access, indirect eval, or anything obfuscated, and it does not
judge a dependency. A reviewer reads the source and the dependency list: the check prompts the
review, it is never a verdict.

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
      `child_process`, workers, `vm`, native addons, WebAssembly without its source. The check
      finds the plain forms only; read for the rest: `(0, eval)`, `globalThis['ev' + 'al']`,
      `[].constructor.constructor`, `process['binding']`.
- [ ] Every file the build bundles is the plugin's own or a declared dependency's: the comment's
      **Bundled** line, and no `bundle-input` error.
- [ ] No obfuscated, minified, generated or encoded source; every string means what it says.
- [ ] Nothing that changes behaviour by the date, by an environment variable or by a server's
      answer beyond the provider's data.
- [ ] Files only inside `ctx.tmpDir`; nothing read outside it.
- [ ] Code run in the provider's page (`page.evaluate` and the like) only reads that page.

### 5. Dependencies

- [ ] Every dependency is needed, pinned to one exact version, and its name is the package's own
      (no alias); `package-lock.json` is committed and from registry.npmjs.org only (checked).
- [ ] No install script anywhere in the tree, but the SDK's own bundler, which CI never runs.
      The check reads the lockfile's `hasInstallScript`: that is the lockfile's claim, which an
      author can edit. CI installs with `--ignore-scripts` everywhere, so it never matters there;
      on your own machine, install the same way.
- [ ] Each new dependency was looked at: its repository, its maintainers, its age, what it does
      at import, and the comment's **Needs a human look** lines in it. Fewer is better; none is
      best.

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
- [ ] The two builds in the check match (`reproduced: yes`). Note the comment's **Build** line on
      the commit you reviewed: the SHA-256 of `main.js`, of `manifest.json`, and of the source
      folder. After the merge they are compared with the release's.

### 9. Resources

- [ ] Requests are bounded: no loop that runs until the provider stops answering, pages with an
      end, a sensible count against 20,000.
- [ ] Memory is bounded: no whole history held at once when it can be streamed.
- [ ] Every request takes `ctx.signal`.

### 10. Texts

- [ ] The name, description and labels say what the plugin is and does, and name the provider
      truthfully. The author is the person or handle that answers for it.
- [ ] Read `README.md`, every `README.<ll>.md`, `CHANGELOG.md`, the setup steps, the field help,
      the messages and every picture in `doc-assets/` like code: households read them as Goaldy's
      own words. They say what the plugin does and leaves out, truthfully. Nothing asks for a
      sign-in value anywhere but the connection form, and no link or picture leads somewhere that
      would.
- [ ] `CHANGELOG.md`'s section for this version says what changes for the household.

### 11. An update

- [ ] Anything this version asks beyond the last one (permissions, abilities, destinations, secret
      settings, dependencies: the comment lists them) is justified, and the pull request's title
      says it in plain words: it becomes the release notes the household sees with the update.

### Verdict

**Approve**, **changes needed** (with each item to fix) or **reject** (with the reason), and the
evidence for every item. The owner merges.

## After the merge

`plugin-publish.yml` builds the merged source again, in a job that runs no plugin code and no
plugin test, releases `<id>-<version>` with `main.js`, `manifest.json` and the page's files,
downloads each back to check its SHA-256, and rebuilds the catalogue, which copies the page's files
to the Pages site; `pages.yml` refuses to publish a catalogue in
which a released version's files changed.

Then compare, by hand, the release's notes (and the run's summary) with the **Build** line of the
check on the commit you reviewed:

- **Source folder equal, `main.js` equal**: households get what you reviewed. The build depends
  only on the plugin's folder (its lockfile included) and the SDK it pins, so a merge commit that
  differs from the reviewed one elsewhere (another plugin, the docs) builds the same bytes.
- **Source folder different**: the folder changed after your review (a later commit). Review that
  change; until then treat the release as unreviewed and unlist it (below).
- **Source folder equal, `main.js` different**: the build is not what was checked: the build
  environment differs, or something tampered with it. Unlist the plugin and find out why before
  anything else.

The release is published by the time you compare: the comparison finds a problem, it does not
prevent one. Planned: publish fetches the pull request's check report and refuses to release when
the folder's hash differs from the reviewed one. Check also that the release has exactly those two files and that `plugins.json`
lists them with the same SHA-256.

## Unlisting a plugin

Delete its folder in a pull request and merge it. The deploy refuses to drop a plugin whose
folder still exists, and to empty the catalogue while any plugin folder is left; each plugin that leaves is named in the Pages run's summary. Every push to `main` under `plugins/` rebuilds
and deploys the catalogue, a release or no release, so the plugin leaves `plugins.json` within
minutes (check the Pages run). Its releases stay: they are immutable once that setting is on, and
Goaldy keeps the hashes it pinned. A household that installed it keeps the installed version
running and gets no more updates from here; Goaldy raises no notice when a plugin leaves the
catalogue (it drops the icon, nothing else), so for a harmful plugin, also tell households (a release note on the app, an issue)
to remove it in Settings › Plugins.

## How big the catalogue can be

Goaldy reads at most 2 MiB of `plugins.json` and refuses the whole document past that. The
catalogue builder stops the deploy at 1.5 MiB of exactly the bytes it writes. One version's entry
is about 1 to 1.5 kB (its manifest, hashes, date and notes; notes up to 2,000 characters make it
up to 3.5 kB). That is about 1,000 versions in all: 20 plugins listing the full 50 versions, or 200
listing 5. Icons are files of their own and do not count.

## Settings the owner turns on by hand

None of this is in a file; GitHub keeps it. In order:

1. **Pages**: Settings › Pages › Source: GitHub Actions. The `github-pages` environment deploys
   from `main` only (its default rule; keep it). **Never set a custom domain**: github.io would
   answer with a redirect, Goaldy follows none, and every household's catalogue would stop.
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
   check); block force pushes and deletion; include administrators.
6. **Tags**: an immutable release locks its tag, so a published version's tag cannot be moved or
   deleted; no tag rule beyond that is needed.
7. **No secret** is needed by any plugin workflow. Keep it so: a plugin workflow that asks for a
   secret is a change to review on its own.

## After an app release

Each app release (`vX.Y.Z`) is published on this repository, and three workflows follow it. A
plugin release (`<id>-X.Y.Z`) starts none of them.

- `plugin-e2e.yml` runs that release's images as a household does (the compose file, the browser
  layer built on the host image) and installs every plugin the published catalogue lists, at its
  newest version. On the lean host a plugin that needs the browser must be listed as the host
  cannot run it, and refused; every other one must install. Then on the host with its browser, the
  rest must install. Each installed `main.js` must be the released one, and the plugin itself must
  refuse a sign-in with blank credentials. The sample is installed from a catalogue and from a
  folder, and synced. It also runs weekly on the latest release, and by hand for any release.
- `pages-on-release.yml` rebuilds the landing page on `main`, so the docs' changelog lists the
  release.
- `sdk-compat.yml` waits up to 30 minutes for the release's `@goaldy/sdk` on npm, then runs each
  catalogue plugin's tests, a type check, two builds and the plugin check on it, in the runner's
  copy; nothing in the plugin changes. A plugin that pins that version already is skipped, and a
  release npm never gets an SDK for ends in one line. A failure opens an issue named for the SDK
  version, or comments on the open one: the plugin's author moves it in a new version, which you
  review as any update ([authoring.md](authoring.md#the-sdk-on-npm)). It also runs weekly, on
  what changed, and by hand for any version.

**No sign-in reaches a bank or a broker**, because banks lock an account after failed sign-ins.
The run's networks have no internet, checked before any sign-in, and the credentials are blank,
which a plugin refuses before it makes a call. Only the runner downloads the images, the
catalogue and the release files.

The host image follows its release by a few minutes, and only when the host changed. So the run
waits up to 20 minutes for `goaldy-plugin-host:<tag>`, then tests `:latest`, the host households
run. A failure opens an issue named for the tag, or comments on the open one: it says which
plugin and which step failed.

## Owner prerequisites for the end-to-end run

`plugin-e2e.yml` stops with one line until:

- `ghcr.io/nisan-tagar/goaldy` has a release with the plugin layer (`GET /api/plugin-host`
  answers, not 404), and the package is public;
- `ghcr.io/nisan-tagar/goaldy-plugin-host` exists and is **public**: GitHub creates a new package
  private; Package settings › Change visibility;
- `@goaldy/sdk` is on npm and `scripts/pin-sdk.mjs` has pinned the plugins here to it.
