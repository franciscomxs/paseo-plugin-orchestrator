# Orchestrator panel for Paseo

A [Paseo](https://paseo.sh) plugin for people who run one **orchestrator agent** that delegates
work to several other agents and workspaces (for example, one workspace per pull request).

Feedback from many workspaces lands in a single chat, and decisions get buried. This plugin pins
what needs you in a tab beside the chat, so nothing waits for hours unnoticed.

![The Orchestrator tab beside the chat](docs/images/panel.png)

## What it does

- **Orchestrator tab** in the Explorer, next to Files and Changes, with three sections:
  - **Waiting for you:** decisions the orchestrator asked for. Each one carries the context, 2 to 4
    options with details and trade-offs, and a recommendation. Answer with one tap or a free reply.
  - **Unread updates:** relevant news posted by the orchestrator (PR opened, review, failing CI…).
  - **Workspaces:** the workspaces the orchestrator created, with the stuck ones highlighted.
- **Agent tools** for agents in orchestrator workspaces: `orq_request_decision`, `orq_post_update`
  and `orq_resolve`.
- **Timeline filters** that hide noise in every workspace: Paseo's "Agent … ended its turn but is
  still working" notices, and any assistant message matching patterns you configure.

![A decision with its context, options and trade-offs](docs/images/decision-details.png)

![Timeline before and after the filters](docs/images/timeline-filter.png)

## Requirements

- Paseo 0.17.5 or later, on the daemon and on every app that connects to it.
- Plugins enabled on the daemon (Settings → Plugins → Enable plugins). Plugins are trusted,
  unsandboxed code: read the source before installing.

## Install

```bash
paseo plugin install github:franciscomxs/paseo-plugin-orchestrator
```

The client code runs on desktop, web, iOS and Android.

## Set up

1. **Name your orchestrator workspaces** with the configured prefix, `[ORQ]` by default, for
   example `[ORQ] Payments platform`. Only agents in those workspaces get the tools, and only
   those workspaces show content in the tab.
2. **Open the tab**: in the Explorer of an orchestrator workspace, pick **Orchestrator**.
3. **Tell the orchestrator how to use the tools.** The tool descriptions already explain them, but
   a short instruction in its prompt makes it consistent, for example:

   > Whenever you need a decision from me, use `orq_request_decision` with the context, the options
   > with their trade-offs, and your recommendation. Post relevant news with `orq_post_update`,
   > never routine checks. When I answer in chat instead of the panel, call `orq_resolve`.

Agents that were already open pick up the tools the next time Paseo reopens them, which happens
before their next prompt.

## Settings

Settings → Plugins → Orchestrator panel (cog):

| Setting | Default | Effect |
|---|---|---|
| Orchestrator name prefix | `[ORQ]` | Workspaces whose name starts with it are orchestrators. Case-insensitive. |
| Hide "still working" notices | on | Hides Paseo's notice that a delegated agent ended its turn but keeps working. |
| Hidden message patterns | empty | One JavaScript regular expression per line. Assistant messages that match are hidden. Invalid patterns are ignored and flagged. |

Settings are stored on the daemon. Filter changes apply to messages rendered after saving; other
devices pick them up when they reload the plugin.

## Agent tools

| Tool | Input | Result |
|---|---|---|
| `orq_request_decision` | `question`, `context`, `options` (2–4, each with `label`, `details`, `tradeoffs`), `recommendation` (`option`, `reason`), optional `scope` | Pins the decision. Labels must be unique and the recommendation must be one of them. At most 20 open decisions per agent. |
| `orq_post_update` | `text`, optional `scope` | Adds an update. The newest 30 are kept. |
| `orq_resolve` | `id` | Removes a decision or update resolved outside the panel. |

`scope` is a short label such as `PROJ-123 · api #42`.

When you answer from the panel, the orchestrator receives a message like:

```text
[Decision d-lq3x9a1b] Retry failed webhooks automatically or surface them for manual replay?
Answer: Retry with backoff
```

and the decision leaves the panel. Each decision takes one answer: once it is sent, the card stops
offering answer buttons, even if removing it fails.

## How it works and what data it touches

- Items live in the orchestrator agent's Paseo metadata, under the `orchestrator.items` key. They
  are stored by the Paseo daemon like any other agent data.
- The daemon side of the plugin writes items one at a time per agent, so the agent tools and the
  panel never overwrite each other.
- Your answers are sent to the orchestrator agent as chat messages, and from there to its provider,
  like anything else you type to it.
- The plugin makes no network calls of its own.

## Known limitations

- Paseo has no per-workspace visibility for Explorer tabs, so the **Orchestrator** tab is listed in
  every workspace. Outside orchestrator workspaces it only shows a one-line hint.
- Tool calls such as "Ran 2 commands" are not filtered: nothing in them says which workflow ran
  them.

## Development

```bash
npm install
npm run check                      # typecheck + tests
paseo plugin install "$PWD"        # install this folder
paseo plugin reload paseo-plugin-orchestrator   # after each change
paseo plugin logs paseo-plugin-orchestrator
```

Layout:

| Path | Runs in | Contents |
|---|---|---|
| `shared/` | both | Item schemas and limits, settings, RPC contract |
| `server/` | daemon | `ItemStore` (serialized metadata writes) and the agent tools |
| `client/` | app | Panel, decision card, timeline filters, settings screen, translations |
| `test/` | Node | Unit tests (`npm test`) |

UI strings are in `client/i18n.ts` (English and Brazilian Portuguese). Add a language by copying
the `en` tree.

## License

[MIT](LICENSE)
