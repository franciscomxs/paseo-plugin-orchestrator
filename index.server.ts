import type { PluginServerContext } from "@getpaseo/plugin/server";
import { AGENT_ID_KEY, ITEMS_KEY, readItems, type Item } from "./shared/items";
import { PRS_KEY, readPrs, type TrackedPr } from "./shared/pull-requests";
import { refreshPrsRpc, removeItemsRpc } from "./shared/rpc";
import { defaultSettings, isOrchestratorWorkspace, settingsDefinition } from "./shared/settings";
import { createItemTools } from "./server/item-tools";
import { ListStore } from "./server/list-store";
import { PrMonitor } from "./server/pr-monitor";
import { createPrTools } from "./server/pr-tools";

export default function contribute(server: PluginServerContext) {
  const settings = server.registerSettings(settingsDefinition);
  const items = new ListStore<Item>(ITEMS_KEY, readItems);
  const prs = new ListStore<TrackedPr>(PRS_KEY, readPrs);
  const monitor = new PrMonitor(prs);
  const tools = [...createItemTools(items), ...createPrTools(prs, monitor)];

  const current = async () => {
    const read = await settings.read();
    return read.status === "ready" ? read.values : defaultSettings;
  };
  let stopped = false;
  current()
    .then((values) => {
      if (!stopped) monitor.schedule(values.prRefreshMinutes);
    })
    .catch((error) => console.error("[orchestrator] could not read settings:", error));
  const unsubscribe = settings.subscribe((state) => {
    if (state.status === "ready") monitor.schedule(state.values.prRefreshMinutes);
  });

  server.handle(removeItemsRpc, async ({ agentId, ids }, { paseo }) => ({
    removed: await items.remove(paseo, agentId, ids),
  }));
  server.handle(refreshPrsRpc, async ({ agentId, workspaceIds }, { paseo }) => {
    monitor.watch(paseo, agentId, workspaceIds);
    return { checked: await monitor.refresh(paseo, agentId) };
  });

  // Agents in orchestrator workspaces get the panel tools. Any failure here only skips the tools:
  // this hook runs for every agent that opens, and a throw would block the open.
  server.addHook("agent.open.before", async ({ request }, { paseo }) => {
    if (request.background || !request.workspaceId) return undefined;
    try {
      const { workspacePrefix } = await current();
      const workspace = await paseo.workspaces.ref(request.workspaceId).refresh();
      if (!isOrchestratorWorkspace(workspace?.name, workspacePrefix)) return undefined;
      monitor.watch(paseo, request.agentId);
      // The agent's own id in its metadata lets the panel recognize it when its composer is in focus.
      // This hook may not change metadata, so it is written once the open is under way.
      if (request.metadata[AGENT_ID_KEY] !== request.agentId) {
        setTimeout(() => {
          paseo.agents
            .ref(request.agentId)
            .setMetadata({ [AGENT_ID_KEY]: request.agentId })
            .catch((error) => console.error("[orchestrator] could not store the agent id:", error));
        }, 1_000);
      }
      return { ...request, tools: [...request.tools, ...tools] };
    } catch (error) {
      console.error("[orchestrator] skipped panel tools:", error);
      return undefined;
    }
  });

  return () => {
    stopped = true;
    unsubscribe();
    monitor.stop();
  };
}
