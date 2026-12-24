---
name: goaldy-issue-report
description: Use when someone hits a bug, an error, a failed plugin sync or a question about Goaldy and wants to report it - reproduces it, collects the version, environment and redacted logs, routes security problems privately, searches existing issues, drafts the issue for the person to approve, and opens it with gh only after they approve the exact text.
---

# Report a Goaldy issue

The repository is public: github.com/nisan-tagar/goaldy. Anything you post there is public
forever. The person's ledger never goes in it: no account names or numbers, balances, amounts,
transactions, bank names tied to them, emails, tokens, or screenshots of a real ledger. A
made-up example with the same shape is what the issue form asks for.

## Never

- Never post anything the person has not approved word for word: title, body and labels.
- Never put a security problem in a public issue or discussion (step 1).
- Never paste raw logs. Every line is redacted (step 4) and read by you before it is shown.
- Never ask for, read or attach `goaldy.db`, a backup, `.env` or a screenshot of their ledger.
- Never include the API token, the setup or recovery token, `MFA_ENCRYPTION_KEY` or
  `GOALDY_PLUGIN_HOST_KEY`, even shortened.

## 1. Decide what it is

Ask what happened, then sort it:

| It is | Where it goes |
|---|---|
| A way to read or change data without signing in, a leaked secret, a plugin reaching what it should not, anything an attacker could use | **Private**: https://github.com/nisan-tagar/goaldy/security/advisories/new. Help the person write it with the same redaction; post nothing public, and stop here |
| A question, an idea, "how do I" | Discussions: https://github.com/nisan-tagar/goaldy/discussions. Draft the text; the person posts it |
| A plugin problem (a check, a discover or a sync that fails or writes the wrong thing) | An issue that names the plugin's **id and version**, and the plugin host's version |
| Goaldy did what it should not, or did not do what it should | An issue (the Bug form) |

Before calling it a bug, check the documented answers: the Troubleshooting page
(https://nisan-tagar.github.io/goaldy/docs/resources/troubleshooting/), the install skill's
table (`goaldy-install`), and for a plugin its own page's Troubleshooting table (the
Interactive Brokers one is `plugins/ibkr/README.md`). If one of them fixes it, there is
nothing to file.

## 2. Reproduce

Write the steps as the person takes them, numbered and short: the page, what they clicked or
sent, what they expected, what they got. Run them again with the person. If it can be shown on
the read-only public demo (https://goaldy-latest-1.onrender.com, `demo@goaldy.app` / `demo`;
the first visit takes about 40 seconds), do that: the demo's invented ledger can be described
freely. If it needs their data, replace every name and figure with an invented one of the same
shape (an account "Checking A" in the same currency, an amount with the same sign and
decimals).

## 3. Version and environment

Collect, and write down:

- **Goaldy version**: Settings › About & health, or the first lines of the log:

  ```bash
  docker compose logs goaldy | head
  ```

  With the API token in the environment (the person sets it; you never print it),
  `GET /api/version` answers the build version, commit and date:

  ```bash
  curl -fsS -H "Authorization: Bearer $GOALDY_TOKEN" http://localhost:3000/api/version
  ```

- **Where it runs**, one of the form's options: Docker on a server or NAS, Docker on a laptop,
  the public demo, somewhere else. Plus the OS, and:

  ```bash
  docker --version
  docker compose version
  ```

- Whether the plugin host is on, and the browser layer (`COMPOSE_FILE` in `.env` names
  `docker-compose.browser.yml`). Check `.env` with `grep -c '^COMPOSE_PROFILES=plugins' .env`;
  never print the file.
- **For a plugin problem**: the plugin's id and version (Settings › Plugins, or `id` and
  `version` in `GET /api/plugins`), the plugin host's version (`version` in
  `GET /api/plugin-host`), and the failed job's `kind`, `status`, `endReason` and `outcome`
  from `GET /api/plugin-jobs`. Take only those fields: a job's messages and result can name
  accounts and amounts.

## 4. Logs, redacted

Take only the lines around the error, into a scratch file outside any repository:

```bash
WORK=$(mktemp -d)                      # scratch, outside any repository
docker compose logs --tail 200 goaldy > "$WORK/goaldy-raw.log"
docker compose logs --tail 200 plugin-host > "$WORK/plugin-host-raw.log"   # plugin problems
```

(With `docker run`: `docker logs --tail 200 goaldy`.) Mask the patterns a machine can find:

```bash
sed -E \
  -e 's/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/[EMAIL]/g' \
  -e 's/(Bearer|token|Token|key|Key|secret|password)([=: "]+)[^ ",]+/\1\2[REDACTED]/g' \
  -e 's/[A-Za-z0-9+_-]{24,}={0,2}/[REDACTED]/g' \
  -e 's/[A-Z]{2}[0-9]{2}[A-Z0-9]{10,30}/[ACCOUNT-NO]/g' \
  -e 's/[0-9]{5,}/[NUMBER]/g' \
  -e 's/-?[0-9]{1,3}(,[0-9]{3})*\.[0-9]{2}/[AMOUNT]/g' \
  "$WORK/goaldy-raw.log" > "$WORK/goaldy-redacted.log"
```

Run the same on `plugin-host-raw.log`. Then read every remaining line yourself. Replace by hand what a pattern cannot see: account,
person, merchant and bank names (`[ACCOUNT-1]`, `[MERCHANT-1]`, the same placeholder for the
same thing each time), whole-number amounts, dates tied to a specific payment if they identify
it, and any line you are unsure of: drop it. Keep error names, status codes, route paths, stack
frames and Goaldy's own messages. Show the person the redacted lines and ask them to confirm
nothing is theirs. Delete the raw files when done (`rm` inside `$WORK` only).

## 5. Search first

```bash
gh auth status
gh issue list --repo nisan-tagar/goaldy --state all --search "<error text or feature words>"
```

Search with Goaldy's words (an error message, a page name, the plugin id), never the person's
data. If an open issue matches, offer to add a comment with the new facts instead (same
approval rule). Mention a closed one that matches: the fix may be in a later release.

## 6. Draft

Write the draft to a file in `$WORK` and show it in full. Follow the Bug form's fields:

```markdown
### Goaldy version
v13.1.0

### What happened
What I did, what I expected, what I got.

### Steps to reproduce
1. ...

### Logs or screenshots
(redacted lines)

### Where it runs
Docker on a laptop (Linux, Docker 27, Compose v2)

### Privacy
- [x] This report contains no personal or financial data of mine or anyone else's.
```

The title says what fails in plain words; a plugin problem starts with the plugin id and
version (`ibkr 0.1.1: sync fails with ...`) and adds the plugin host's version under the
Goaldy version. The version above is an example: write the person's.

Labels: the Bug form applies `app`. Use only labels that exist (`gh label list --repo
nisan-tagar/goaldy`): `app` for the app and plugins, `runner` for install, the Docker image,
compose and upgrades, `sdk` for the MCP server and API clients.

## 7. Approve, then open

Show the exact title, labels and body, and ask: "Shall I open this issue as written?" Change
anything they ask and show it again. Only after a plain yes:

```bash
gh issue create --repo nisan-tagar/goaldy --title "<the approved title>" --label app --body-file "$WORK/goaldy-issue.md"
```

Give the person the issue's link. Without `gh` signed in, give them
https://github.com/nisan-tagar/goaldy/issues/new/choose and the approved text to paste. Delete
`$WORK` afterwards.
