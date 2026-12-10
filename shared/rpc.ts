import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";

/** Removes panel items through the same per-agent queue the agent tools use. */
export const removeItemsRpc = defineRpc({
  name: "items.remove",
  input: z.object({ agentId: z.string().min(1), ids: z.array(z.string()).min(1) }),
  output: z.object({ removed: z.number() }),
});

/**
 * Checks the pull requests of one agent on GitHub now. `workspaceIds` are the workspaces the agent
 * created; the plugin looks up the pull request of each one's branch.
 */
export const refreshPrsRpc = defineRpc({
  name: "pull-requests.refresh",
  input: z.object({ agentId: z.string().min(1), workspaceIds: z.array(z.string().min(1)).max(50).default([]) }),
  output: z.object({ checked: z.number() }),
});
