import type { PluginClientContext } from "@getpaseo/plugin/client";
import { messages } from "./client/i18n";
import { OrchestratorPanel } from "./client/panel";
import { createSettingsScreen } from "./client/settings-screen";
import { registerTimelineFilters } from "./client/timeline";

export default function contribute(client: PluginClientContext) {
  const timeline = registerTimelineFilters(client);
  const removers = [
    client.addWorkspacePanel({
      id: "orchestrator",
      title: messages.message("panelTitle"),
      icon: "ListTodo",
      locations: ["explorer"],
      Component: OrchestratorPanel,
    }),
    client.addSettingsScreen({
      id: "settings",
      title: messages.message("settingsTitle"),
      icon: "Settings",
      Component: createSettingsScreen(timeline.apply),
    }),
  ];
  return () => {
    timeline.remove();
    removers.forEach((remove) => remove());
  };
}
