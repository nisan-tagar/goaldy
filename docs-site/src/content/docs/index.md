---
title: Goaldy documentation
description: Install Goaldy, get your data in, add plugins and script against it.
tableOfContents: false
prev: false
next: false
editUrl: false
sources: [public:README.md, public:docs/quickstart.md]
verified: v13.0.0
---

<p class="lead">Run it, fill it, extend it.</p>

```bash
docker run -d --name goaldy -p 3000:3000 \
  -v goaldy-data:/data --restart unless-stopped \
  ghcr.io/nisan-tagar/goaldy:latest
docker logs goaldy | grep -A1 "Setup token"
```

Open `http://localhost:3000/setup` and enter the token the second command prints.

<ul class="sections-list">
  <li><a href="getting-started/install/"><b>Getting started</b><span>Install, first boot, data in, backups</span></a></li>
  <li><a href="product/"><b>Product</b><span>What each part of Goaldy does and does not do</span></a></li>
  <li><a href="plugins/"><b>Plugins</b><span>Use, write and review plugins</span></a></li>
  <li><a href="skills/"><b>Claude skills</b><span>Agents that install, onboard, report issues and write plugins</span></a></li>
  <li><a href="api/"><b>API</b><span>Tokens, the reference, MCP</span></a></li>
  <li><a href="roadmap/"><b>Roadmap</b><span>Shipped, next, later</span></a></li>
</ul>

<ul class="plain-links">
  <li><a href="https://github.com/nisan-tagar/goaldy/releases">Releases</a></li>
  <li><a href="https://github.com/nisan-tagar/goaldy/issues">Issues</a></li>
  <li><a href="https://goaldy-latest-1.onrender.com">Live demo</a></li>
</ul>
