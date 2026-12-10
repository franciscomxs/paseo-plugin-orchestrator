import { settingsRpc } from "@getpaseo/plugin";
import type { PluginClientContext } from "@getpaseo/plugin/client";
import { compilePatterns, defaultSettings, isStillWorkingNotice, settingsDefinition, type Settings } from "../shared/settings";

/**
 * Hides timeline noise according to the plugin settings. Transformers are synchronous, so the
 * settings live in memory: loaded at start and refreshed whenever the settings screen saves.
 */
export function registerTimelineFilters(client: PluginClientContext) {
  let hideStillWorking = defaultSettings.hideStillWorkingNotices;
  let hidden: RegExp[] = [];

  const apply = (settings: Settings) => {
    hideStillWorking = settings.hideStillWorkingNotices;
    hidden = compilePatterns(settings.hiddenMessagePatterns);
  };

  const reload = async () => {
    try {
      const result = await client.rpc(settingsRpc(settingsDefinition.id).read, {});
      if (result.status === "ready") apply(settingsDefinition.schema.parse(result.values));
    } catch (error) {
      console.warn("[orchestrator] could not load settings; using defaults:", error);
    }
  };
  void reload();

  const removers = [
    client.addTimelineTransformer({
      id: "hide-still-working",
      query: { itemType: "tool_call" },
      transform({ item }) {
        const text = item.name === "agent_message" ? item.agentMessage?.text : undefined;
        return hideStillWorking && text && isStillWorkingNotice(text) ? { items: [] } : undefined;
      },
    }),
    client.addTimelineTransformer({
      id: "hide-matching-messages",
      query: { itemType: "assistant_message" },
      transform({ item, phase }) {
        const text = item.text.trim();
        return phase === "complete" && hidden.some((pattern) => pattern.test(text)) ? { items: [] } : undefined;
      },
    }),
  ];

  return { apply, remove: () => removers.forEach((remove) => remove()) };
}
