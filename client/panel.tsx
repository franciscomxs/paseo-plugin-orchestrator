import type { PluginTheme } from "@getpaseo/plugin";
import {
  type PluginWorkspacePanelProps,
  usePaseo,
  useRpc,
  useSettings,
  useTranslation,
  useWorkspace,
} from "@getpaseo/plugin/client";
import { ScrollView, useToast } from "@getpaseo/plugin/client/ui";
import { useEffect, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { answerMessage, type Decision } from "../shared/items";
import { mergePrs } from "../shared/pull-requests";
import { removeItemsRpc } from "../shared/rpc";
import { defaultSettings, isOrchestratorWorkspace, settingsDefinition } from "../shared/settings";
import { DecisionCard } from "./decision-card";
import { PullRequests } from "./pull-requests";
import { useWorkspaceAgents, type AgentContent } from "./workspace-agents";
import { elapsed, errorText } from "./format";
import { messages } from "./i18n";
import { Card, Muted, Section } from "./ui";


/** Re-renders every minute so "waiting 2h14" keeps counting while nothing else changes. */
function useMinuteTick() {
  const [, setTick] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setTick((tick) => tick + 1), 60_000);
    return () => clearInterval(timer);
  }, []);
}

type Owned<T> = T & { agentId: string };

/** The decisions and updates of every agent in the workspace; answers go back to the agent that asked. */
function WorkspaceItems({ theme, contents }: { theme: PluginTheme; contents: AgentContent[] }) {
  const { t } = useTranslation(messages);
  const paseo = usePaseo();
  const toast = useToast();
  const removeItems = useRpc(removeItemsRpc);
  const owned = contents.flatMap(({ agentId, items }) => items.map((item) => ({ ...item, agentId })));
  const byTime = (a: { createdAt: string }, b: { createdAt: string }) => a.createdAt.localeCompare(b.createdAt);
  const decisions = owned.filter((item): item is Owned<Decision> => item.kind === "decision").sort(byTime);
  const updates = owned.filter((item) => item.kind === "update").sort(byTime);
  const c = theme.colors;

  async function answer(decision: Owned<Decision>, text: string): Promise<boolean> {
    try {
      await paseo.agents.ref(decision.agentId).send(answerMessage(decision, text));
    } catch (error) {
      toast.error(t("sendFailed", { error: errorText(error) }));
      return false;
    }
    try {
      await removeItems({ agentId: decision.agentId, ids: [decision.id] });
    } catch (error) {
      toast.error(t("removeFailed", { error: errorText(error) }));
    }
    return true;
  }

  async function markRead() {
    const byAgent = new Map<string, string[]>();
    for (const update of updates) byAgent.set(update.agentId, [...(byAgent.get(update.agentId) ?? []), update.id]);
    try {
      await Promise.all([...byAgent].map(([agentId, ids]) => removeItems({ agentId, ids })));
    } catch (error) {
      toast.error(t("markReadFailed", { error: errorText(error) }));
    }
  }

  return (
    <View>
      <Section theme={theme} title={t("waiting", { count: decisions.length })} warn={decisions.length > 0}>
        {decisions.length === 0 ? <Muted theme={theme}>{t("nothingPending")}</Muted> : null}
        {decisions.map((decision) => (
          <DecisionCard key={`${decision.agentId}:${decision.id}`} theme={theme} decision={decision} onAnswer={(text) => answer(decision, text)} />
        ))}
      </Section>
      <Section theme={theme} title={t("updates", { count: updates.length })}>
        {updates.length === 0 ? <Muted theme={theme}>{t("nothingNew")}</Muted> : null}
        {updates.map((update) => (
          <Card key={`${update.agentId}:${update.id}`} theme={theme}>
            <Text style={{ color: c.foreground }}>{update.text}</Text>
            <Muted theme={theme}>{[update.scope, elapsed(update.createdAt)].filter(Boolean).join(" · ")}</Muted>
          </Card>
        ))}
        {updates.length > 0 ? (
          <Pressable accessibilityRole="button" onPress={() => void markRead()} style={{ alignSelf: "flex-end" }}>
            <Muted theme={theme}>{t("markRead")}</Muted>
          </Pressable>
        ) : null}
      </Section>
    </View>
  );
}

/** The "Orchestrator" Explorer tab. Shows content only in orchestrator workspaces. */
export function OrchestratorPanel({ theme, workspaceId, navigation }: PluginWorkspacePanelProps) {
  const { t } = useTranslation(messages);
  const settings = useSettings(settingsDefinition);
  useMinuteTick();
  const { workspacePrefix } = settings.status === "ready" ? settings.values : defaultSettings;
  const name = useWorkspace(workspaceId, (w) => w.name);
  const active = isOrchestratorWorkspace(name, workspacePrefix);

  const { agents, contents, readers } = useWorkspaceAgents(workspaceId, active);
  const c = theme.colors;

  if (settings.status === "loading" || settings.status === "error") {
    const text = settings.status === "loading" ? t("loading") : t("settingsError", { error: settings.error });
    return (
      <View style={{ flex: 1, padding: 16, backgroundColor: c.surface0 }}>
        <Muted theme={theme}>{text}</Muted>
      </View>
    );
  }

  if (!active) {
    return (
      <View style={{ flex: 1, padding: 16, backgroundColor: c.surface0 }}>
        <Muted theme={theme}>{t("notOrchestrator", { prefix: workspacePrefix })}</Muted>
      </View>
    );
  }

  return (
    <ScrollView style={{ flex: 1, backgroundColor: c.surface0 }} contentContainerStyle={{ padding: 16 }}>
      <Text style={{ color: c.foreground, fontWeight: "700", fontSize: 15, marginBottom: 14 }}>{name}</Text>
      {readers}
      <PullRequests
        theme={theme}
        prs={mergePrs(contents.map((content) => content.prs))}
        agentIds={agents.map((ref) => ref.id)}
        workspaceId={workspaceId}
        navigation={navigation}
      />
      <WorkspaceItems theme={theme} contents={contents} />
    </ScrollView>
  );
}
