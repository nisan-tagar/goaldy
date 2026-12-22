---
title: Assistant
description: The in-app chat with your own key, and the proposals you apply.
sidebar: { order: 11 }
sources: [closed:docs/areas/ai/README.md, closed:docs/areas/ai/chat.md, closed:docs/areas/ai/proposals.md, closed:docs/areas/ai/mcp.md, closed:docs/areas/transactions/categorization.md]
verified: v13.0.0
---

An assistant beside the page you are on, answering from your ledger, with a key you bring.

## What you can do

- **Choose a vendor and a model** in Settings › AI assistant: Anthropic, OpenAI or Google, one key at a time. The key is never shown back.
- **Ask about what is on screen.** The panel opens beside the page and shows, as chips, exactly what the next message will send: the page, its period, its accounts and anything you attached. The page is always sent; the period, the accounts and each attachment can be removed for the next message.
- **Ask about one thing**: a transaction, a budget, a report block, with **Ask**.
- **Read short answers** with cards drawn by the app, references that light up the page, and the tools it used, folded away.
- **Apply its changes yourself.** The assistant never writes the ledger. Each change it wants is a card naming every field and the value it replaces. Apply or cancel; a change of more than 50 rows asks twice; Undo for ten minutes.
- **Choose what it can see** in Settings › AI assistant.

## What it does not do

- **Goaldy never bills you** and never relays the call: your key, billed by that vendor.
- **No writing without you.** Every write is a card you apply.
- **No automatic categorization.** Rules tag transactions; the assistant tags only through a card you apply.

To use your own agent instead, with its own model, connect it over [MCP](/goaldy/docs/api/mcp/). Over MCP, writes happen at once.

## Where next

- [Privacy](/goaldy/docs/resources/privacy/): what is sent to the vendor.
- [MCP](/goaldy/docs/api/mcp/)
