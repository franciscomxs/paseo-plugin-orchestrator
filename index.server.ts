import type { PluginServerContext } from "@getpaseo/plugin/server";
import { removeItemsRpc } from "./shared/rpc";
import { defaultSettings, isOrchestratorWorkspace, settingsDefinition } from "./shared/settings";
import { ItemStore } from "./server/store";
import { createAgentTools } from "./server/tools";

export default function contribute(server: PluginServerContext) {
  const settings = server.registerSettings(settingsDefinition);
  const store = new ItemStore();
  const tools = createAgentTools(store);

  server.handle(removeItemsRpc, async ({ agentId, ids }, { paseo }) => ({
    removed: await store.remove(paseo, agentId, ids),
  }));

  // Agents in orchestrator workspaces get the panel tools. Any failure here only skips the tools:
  // this hook runs for every agent that opens, and a throw would block the open.
  server.addHook("agent.open.before", async ({ request }, { paseo }) => {
    if (request.background || !request.workspaceId) return undefined;
    try {
      const current = await settings.read();
      const { workspacePrefix } = current.status === "ready" ? current.values : defaultSettings;
      const workspace = await paseo.workspaces.ref(request.workspaceId).refresh();
      if (!isOrchestratorWorkspace(workspace?.name, workspacePrefix)) return undefined;
      return { ...request, tools: [...(request.tools ?? []), ...tools] };
    } catch (error) {
      console.error("[orchestrator] skipped panel tools:", error);
      return undefined;
    }
  });

  return () => {};
}
