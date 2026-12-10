import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";

/** Removes panel items through the same per-agent queue the agent tools use. */
export const removeItemsRpc = defineRpc({
  name: "items.remove",
  input: z.object({ agentId: z.string().min(1), ids: z.array(z.string()).min(1) }),
  output: z.object({ removed: z.number() }),
});

/** Checks the tracked pull requests of one agent on GitHub now. */
export const refreshPrsRpc = defineRpc({
  name: "pull-requests.refresh",
  input: z.object({ agentId: z.string().min(1) }),
  output: z.object({ checked: z.number() }),
});
