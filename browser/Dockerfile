# The plugin host with its browser: the released host image unchanged, plus
# Chromium from Debian's packages and the browser's own user. Goaldy publishes no
# image with a browser: a household that runs a plugin needing one builds this
# locally, through docker-compose.browser.yml (docs/plugins/install.md).
# Building it again with --no-cache takes Debian's newest Chromium; nothing
# updates it otherwise.
#
# The package list is Moneyman's (https://github.com/daniel-hauser/moneyman, MIT,
# its Dockerfile), which runs Israeli bank sites with this Chromium: the browser,
# NSS, the GTK and X libraries a headless Chromium still loads, and the Noto
# fonts (Hebrew included). --no-install-recommends.
#
# HOST_IMAGE is the host image it builds on: docker-compose.browser.yml passes
# GOALDY_PLUGIN_HOST_IMAGE, the one variable docker-compose.yml names the host
# image by, so the layer always sits on the host the compose file runs.
ARG HOST_IMAGE=ghcr.io/nisan-tagar/goaldy-plugin-host:latest
FROM ${HOST_IMAGE}

# The browser user and group (10003): every browser runs as them, never as the
# plugin user (10002) or the host. No home, no shell; the host gives each
# browser a folder of its own. The packages bring setuid files of their own: no
# file keeps the bit, as in the host image.
RUN apt-get update \
 && apt-get install -y --no-install-recommends \
      chromium libnss3 fonts-noto-core fonts-noto-unhinted libatk-bridge2.0-0 libgtk-3-0 libdrm2 libgbm1 \
      libx11-xcb1 libxcomposite1 libxdamage1 libxfixes3 libxkbcommon0 libxrandr2 \
 && rm -rf /var/lib/apt/lists/* /var/cache/apt/archives/* \
 && groupadd --system --gid 10003 goaldy-browser \
 && useradd --system --uid 10003 --gid 10003 --no-create-home --home-dir /nonexistent --shell /usr/sbin/nologin goaldy-browser \
 && find / -xdev -type f -perm /6000 -exec chmod ug-s {} +

# Chromium's managed policy, which no flag, page or protocol call can change: no
# file://, chrome:// or other browser-internal page; no file dialog or File
# System Access; no secure DNS, built-in DNS client, QUIC or prediction; WebRTC
# only through the host's proxy; no extension. Root's, read-only: the root file
# system is.
COPY policy.json /etc/chromium/policies/managed/goaldy.json

# With these set and the binary present, the host states the `browser` ability.
# The path is Chromium's binary itself: Debian's /usr/bin/chromium is a script
# that adds flags of its own and exports Google API keys.
ENV GOALDY_BROWSER_UID=10003 \
    GOALDY_BROWSER_GID=10003 \
    GOALDY_BROWSER_PATH=/usr/lib/chromium/chromium
