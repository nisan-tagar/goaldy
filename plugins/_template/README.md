# Plugin template

Copy this folder to `plugins/<your-plugin-id>/` and make it yours. The whole guide:
[docs/plugins/authoring.md](../../docs/plugins/authoring.md). An agent can follow
[the write-a-goaldy-plugin skill](../../.claude/skills/write-a-goaldy-plugin/SKILL.md).

| File | What it is |
|---|---|
| `manifest.json` | id, name, version, permissions, settings |
| `locales/en.json` | the description and the setting labels the household reads |
| `destinations.json` | every host the plugin calls, and every site its browser opens |
| `src/api.ts` | the provider's own API: the only file that talks to it |
| `src/provider.ts` | `check`, `discover`, `sync` |
| `src/main.ts` | the entry; leave it as it is |
| `test/` | tests against the SDK's fake Goaldy: `npm test` |
| `icon.png` | a PNG, at most 256 px and 64 kB |
| `CLAUDE.md` | the plugin's design log: what it does, what was learned about the provider, decisions, the plan; an agent reads it first and updates it last |
