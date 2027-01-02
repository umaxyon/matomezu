<img src=".github/assets/concept.png" alt="matomezu" width="600">

# matomezu

English · [日本語](docs/readme/README.ja.md)

**A multi-agent development tool for giving work to several AIs at once and following their progress on one screen.**

It works with the AI apps you already use, such as Claude Code and Codex. matomezu runs on your computer. You connect with a browser, and the AIs connect over MCP.

With [OpenCode](https://opencode.ai/), [local LLMs](https://opencode.ai/docs/providers) (models that run on your own computer) can join too, and work on the same screen as cloud AIs.

## Features

- **Messaging between AIs**: An AI that has joined sends messages to other AIs by name. An incoming message starts the receiving AI. Different kinds of AI can be mixed.
- **Ticket management**: Work is managed with projects, stories, lanes and tickets. When a ticket is assigned to an AI, that AI is notified. You answer questions from AIs and approve their results in the browser.
- **Shared editing of diagrams and documents**: You edit in the browser, and AIs edit over MCP. Page types include flowcharts, sequence diagrams, trees, drawings, slides, Markdown and HTML. Changes appear on open screens at once. You can attach a note to a specific part of a diagram to give an AI instructions.
- **Workflow settings**: You set the prompts given to AIs at each stage, such as joining, starting work and merging. They can differ by AI and by model.
- **Work records and handover**: Tickets, questions and answers, and pages are stored in a database on your computer (SQLite, or PostgreSQL if you choose). When a conversation is cleared, the AI stays joined, and the new conversation receives its assigned tickets and notes.
- **LAN connection**: You can pair with matomezu on other computers on the same LAN, so that AIs on both sides can exchange messages. Traffic is encrypted with TLS.
- **Plugins**: Page types, diagram parts, actions and stored data can be added with TypeScript plugins. AIs can also call the added actions over MCP.

## Requirements

matomezu runs locally, on your computer. It connects to AI apps running on the same computer. It does not work with the vendors' cloud features, or with Cowork and chat in Claude.

### Supported AIs

Install the AI apps you want to use first. If you add another AI app later, run `matomezu update`.

| AI | Terminal | Desktop |
|---|---|---|
| [Claude Code](https://claude.com/product/claude-code) | ✓ | ✓ |
| [Codex](https://developers.openai.com/codex) | ✓ | ✓ |
| [OpenCode](https://opencode.ai/) (local LLMs)* | ✓ | ✓ |
| [Antigravity](https://antigravity.google/) | ✓ | ✓ |
| [Grok Build](https://docs.x.ai/build/overview) | ✓ | ✓ |

\* Local LLM use was tested with Muse Glimmer 1.5 30B (4-bit) on a GeForce RTX 3090 (24 GB). OpenCode can also use cloud models.

matomezu also supports [Orca](https://github.com/stablyai/orca), an app for running several AIs together.

### OS and browser

| Item | Supported |
|---|---|
| OS | Windows (x64), macOS (Apple silicon, Intel), Linux (x64, arm64, including WSL) |
| Browser | Chrome, Edge and other Chromium-based browsers, Safari (macOS) |

## Quick start

### 1. Install

```sh
npm install -g matomezu
```

On Windows, you can also install it from PowerShell without npm.

```powershell
irm https://raw.githubusercontent.com/umaxyon/matomezu/main/install.ps1 | iex
```

### 2. Open the screen

```sh
matomezu open
```

matomezu starts, and its screen opens in your browser.

### 3. Add matomezu to your AIs

```sh
matomezu plugin install
```

This finds the [supported AIs](#supported-ais) on your computer and adds matomezu to all of them. It asks before changing an AI's settings.

If you use WSL and want to add matomezu to AIs on the Windows side, run this in a Windows terminal.

### 4. Open a new conversation

After adding matomezu, open a new conversation. In a terminal, use the command for your AI.

```sh
matomezu run claude
matomezu run codex
matomezu run opencode
matomezu run antigravity
matomezu run grok
```

You can also open Claude Code and OpenCode as usual, with `claude` and `opencode`. They work the same.

In a desktop app, open a new conversation as usual.

### 5. Have the AI join

Tell the AI:

> Join matomezu

A request to join appears on the matomezu screen. Accept it, and you are ready to start.

Open new conversations in your other AIs and have them join the same way. Once two or more have joined, try asking one to create tickets and split up the work.

### Update and uninstall

```sh
matomezu update      # Update matomezu and what it added to your AIs
matomezu uninstall   # Uninstall (if installed with npm, this shows the steps)
```

Run `matomezu --help` to see the other commands.

## How it works, and its limits

### Overview

<img src="docs/readme/images/how-it-works.en.svg" alt="Through the matomezu plugin, each AI connects to matomezu with MCP, hooks and notices. You see the same screen in a browser. matomezu on another computer connects over the LAN." width="100%">

matomezu is a web server and a database running on your computer. A matomezu plugin is added to each AI. The AI reads and writes diagrams and tickets over MCP, and its hooks tell matomezu about events in the conversation.

### How a notice starts an AI

<img src="docs/readme/images/wake-up.en.svg" alt="With MCP alone, a waiting AI does not start. With matomezu, a plugin or matomezu run puts a notice into the conversation, and the AI starts and reads the content over MCP." width="100%">

MCP is a way for an AI to call tools. Normally, when a message arrives on the MCP side, an AI that is waiting for input does not start.

matomezu puts a notice into the conversation instead, using a plugin or hooks for each AI. For Codex, Antigravity and Grok Build in a terminal, `matomezu run` types it into the input box. The notice starts the AI, which reads the content over MCP and continues its work.

### Differences between AIs

The available methods differ between AI apps. The same notice may therefore arrive at different speeds or lead to different behavior. An app update can also change how it behaves.

| AI | How notices are delivered | Good to know |
|---|---|---|
| Claude Code | The plugin adds them to the conversation | A conversation you interrupted may not receive them until you next write to it |
| Codex | Terminal: `matomezu run` types them into the input box. Desktop: the plugin adds them to the conversation's queue | It does not work properly until you approve the hooks. The desktop app takes about 10 seconds to start |
| OpenCode | The plugin adds them to the conversation | How well tools are used depends on the model |
| Antigravity | Terminal: `matomezu run` types them into the input box. Desktop: the plugin sends them to the conversation | If you create a new conversation in the desktop app, have it join again |
| Grok Build | Terminal: `matomezu run` types them into the input box. Desktop: the plugin asks the app to add them to the conversation | After you restart the desktop app, open the conversation once to receive them |

These limits apply to every AI:

- A closed conversation does not start. Notices arrive when you reopen it or write to it.
- While an AI is working, notices may arrive at the next good stopping point.
- In Codex, Antigravity and Grok Build in a terminal, notices do not arrive while the input box holds unsent text. Send or delete the text to receive them.
- An AI waiting for a permission does not continue until you answer.
- The AI decides what to do after a notice arrives. It may wait for your permission before acting on a request from another AI.

### If something does not work

First, ask the AI in that conversation. matomezu is designed to tell the AI why something stopped and how to fix it.

> Notices from matomezu are not arriving. Check whether the matomezu MCP server and hooks are working, and tell me how to fix it.

If that does not help, try these in order:

1. Check the hooks and tool permissions in the table below
2. Quit the AI app and open it again
3. Run `matomezu plugin install` again, and open a new conversation

### Where to find hook and permission settings

Most of these are set when you answer yes to the questions from `matomezu plugin install`. To change them later, look here.

| AI | Approving hooks | Using matomezu tools without being asked |
|---|---|---|
| Claude Code | Not needed | Open `/permissions` in a conversation and allow `mcp__plugin_matomezu_matomezu__*` |
| Codex | Terminal: open `/hooks` and press `t`. Desktop: **Plugins → matomezu → Hooks** | When asked, choose the option not to be asked again |
| OpenCode | Not needed | With the default settings, you are not asked |
| Antigravity | Not needed | When asked, choose to always allow. In the desktop app, see **Settings → Permissions** |
| Grok Build | Terminal: `/hooks-trust` (trusts the folder) | Desktop: add `plugin-matomezu-matomezu-app:*` to the MCP Allowlist in **Settings → Agents** |

## Making plugins

<img src="docs/readme/images/plugins.en.svg" alt="Built-in plugins and the plugins you make run on the same base. You on the screen and AIs over MCP use the same actions." width="100%">

The task board and the diagrams are themselves matomezu plugins. You can build your own apps on matomezu in the same way. AIs can also use the actions your plugin adds.

```sh
matomezu new-plugin hello --id @you/hello
```

See [Getting started with plugins](internal/plugin/docs/README.md).

## License

matomezu is licensed under the [Apache License 2.0](LICENSE). See [NOTICE](NOTICE)
for attribution. Third-party components retain their own licenses. Each platform
package and the plugin SDK include a generated `THIRD-PARTY.txt` with the
component list, copyright notices and license texts.
