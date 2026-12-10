Pins what an orchestrator agent needs from you in a tab beside the chat, for people who run one agent that delegates work to many workspaces.

The Orchestrator tab in the Explorer shows the decisions waiting for you (each with context, options with details and trade-offs, and a recommendation), unread updates, and the workspaces the orchestrator created, with stuck ones highlighted. You answer a decision with one tap or a free reply, and the answer goes to the orchestrator as a message.

Setup: name orchestrator workspaces with the configured prefix (`[ORQ]` by default). Agents in those workspaces get three tools: `orq_request_decision`, `orq_post_update` and `orq_resolve`. Plugins must be enabled on the daemon. Requires Paseo 0.17.5 or later; works on desktop, web, iOS and Android.

The plugin also hides timeline noise in every workspace: Paseo's "still working" notices of delegated agents, and assistant messages matching regular expressions you set in the plugin settings.

Data: items are stored in the orchestrator agent's Paseo metadata. Answers are sent to the agent as chat messages. The plugin makes no network calls of its own. The tab is listed in every workspace, because Paseo has no per-workspace visibility for Explorer tabs; outside orchestrator workspaces it shows a one-line hint.
