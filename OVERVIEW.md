Pins what an orchestrator agent needs from you in a tab beside the chat, for implementations split across several pull requests, one workspace each.

The Orchestrator tab in the Explorer shows the pull requests of the workspaces the orchestrator created (found by branch) with their CI and review status (checked on GitHub through the gh CLI) and links to each PR and to the workspace implementing it, the decisions waiting for you (each with context, options with details and trade-offs, and a recommendation), and unread updates. Workspaces waiting for permission or failing are highlighted in their row. You answer a decision with one tap or a free reply, and the answer goes to the orchestrator as a message.

Setup: name orchestrator workspaces with the configured prefix (`[ORQ]` by default). Agents in those workspaces get five tools: `orq_request_decision`, `orq_post_update`, `orq_resolve`, `orq_track_pr` and `orq_untrack_pr`. The pull request block needs `gh` logged in on the daemon's machine. Plugins must be enabled on the daemon. Requires Paseo 0.17.5 or later; works on desktop, web, iOS and Android.

The plugin also hides timeline noise in every workspace: Paseo's "still working" notices of delegated agents, and assistant messages matching regular expressions you set in the plugin settings.

Data: items are stored in the orchestrator agent's Paseo metadata. Answers are sent to the agent as chat messages. Its only network calls are the pull request checks, made with `gh api graphql`. The tab is listed in every workspace, because Paseo has no per-workspace visibility for Explorer tabs; outside orchestrator workspaces it shows a one-line hint.
