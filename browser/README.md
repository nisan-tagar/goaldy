# The browser layer

Chromium on the plugin host, for a plugin whose manifest requires `browser`. Goaldy publishes no
image with a browser; you build this one on the released host image.

- `Dockerfile`: the released host image, plus Debian's Chromium, the browser's own user (10003)
  and the managed policy. The package list is
  [Moneyman's](https://github.com/daniel-hauser/moneyman) (MIT), which runs Israeli bank sites with
  this Chromium.
- `policy.json`: Chromium's managed policy: no `file://` or browser page, no extension, no secure
  DNS or QUIC, WebRTC only through the host's proxy.

How to switch it on: [docs/plugins/install.md](../docs/plugins/install.md#a-plugin-that-needs-a-browser).
Both files are MIT ([LICENSE-MIT](../LICENSE-MIT)).
