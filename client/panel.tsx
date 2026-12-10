import type { PluginTheme } from "@getpaseo/plugin";
import {
  type AgentRef,
  type PluginWorkspacePanelProps,
  useAgent,
  useAgents,
  useComposers,
  usePaseo,
  useRpc,
  useSettings,
  useTranslation,
  useWorkspace,
} from "@getpaseo/plugin/client";
import { ScrollView, useToast } from "@getpaseo/plugin/client/ui";
import { useEffect, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { AGENT_ID_KEY, ITEMS_KEY, answerMessage, readItems, type Decision } from "../shared/items";
import { PRS_KEY } from "../shared/pull-requests";
import { removeItemsRpc } from "../shared/rpc";
import { defaultSettings, isOrchestratorWorkspace, settingsDefinition } from "../shared/settings";
import { DecisionCard } from "./decision-card";
import { PullRequests } from "./pull-requests";
import { elapsed, errorText } from "./format";
import { messages } from "./i18n";
import { Card, Muted, Section } from "./ui";


const hasItems = (value: unknown) => Array.isArray(value) && value.length > 0;

/** Re-renders every minute so "waiting 2h14" keeps counting while nothing else changes. */
function useMinuteTick() {
  const [, setTick] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setTick((tick) => tick + 1), 60_000);
    return () => clearInterval(timer);
  }, []);
}

/** The decisions and updates one orchestrator agent keeps in its metadata. */
function AgentItems({ theme, agentRef }: { theme: PluginTheme; agentRef: AgentRef }) {
  const { t } = useTranslation(messages);
  const paseo = usePaseo();
  const toast = useToast();
  const removeItems = useRpc(removeItemsRpc);
  const agent = useAgent(agentRef, (a) => ({ raw: a.metadata[ITEMS_KEY] }));
  if (!agent) return null;

  const items = readItems(agent.raw);
  const decisions = items.filter((item): item is Decision => item.kind === "decision");
  const updates = items.filter((item) => item.kind === "update");
  const c = theme.colors;

  async function answer(decision: Decision, text: string): Promise<boolean> {
    try {
      await paseo.agents.ref(agentRef).send(answerMessage(decision, text));
    } catch (error) {
      toast.error(t("sendFailed", { error: errorText(error) }));
      return false;
    }
    try {
      await removeItems({ agentId: agentRef.id, ids: [decision.id] });
    } catch (error) {
      toast.error(t("removeFailed", { error: errorText(error) }));
    }
    return true;
  }

  async function markRead() {
    try {
      await removeItems({ agentId: agentRef.id, ids: updates.map((update) => update.id) });
    } catch (error) {
      toast.error(t("markReadFailed", { error: errorText(error) }));
    }
  }

  return (
    <View>
      <Section theme={theme} title={t("waiting", { count: decisions.length })} warn={decisions.length > 0}>
        {decisions.length === 0 ? <Muted theme={theme}>{t("nothingPending")}</Muted> : null}
        {decisions.map((decision) => (
          <DecisionCard key={decision.id} theme={theme} decision={decision} onAnswer={(text) => answer(decision, text)} />
        ))}
      </Section>
      <Section theme={theme} title={t("updates", { count: updates.length })}>
        {updates.length === 0 ? <Muted theme={theme}>{t("nothingNew")}</Muted> : null}
        {updates.map((update) => (
          <Card key={update.id} theme={theme}>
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

const hasContent = (metadata: Readonly<Record<string, unknown>>) => hasItems(metadata[ITEMS_KEY]) || hasItems(metadata[PRS_KEY]);

/**
 * The agent the tab follows: the one in focus when it belongs to this workspace, otherwise the
 * workspace's most recently active agent with decisions, updates or pull requests, or any agent.
 */
function useShownAgent(workspaceId: string, active: boolean): { agent: AgentRef | undefined; focused: boolean } {
  // Paseo exposes the focused composer but not its agent id; the plugin stores the id in the metadata
  // of every orchestrator agent when it opens, and reads it back here.
  const focused = useComposers({ focused: true }).find((composer) => composer.context === "agent");
  const focusedId = focused?.agent.metadata[AGENT_ID_KEY];
  const inWorkspace = (a: { workspaceId: string; background: boolean }) => active && a.workspaceId === workspaceId && !a.background;
  const [match] = useAgents({ where: (a) => inWorkspace(a) && typeof focusedId === "string" && a.id === focusedId });
  const [latest] = useAgents({ where: (a) => inWorkspace(a) && hasContent(a.metadata), orderBy: ["lastActivityAt", "desc"] });
  const [any] = useAgents({ where: inWorkspace, orderBy: ["lastActivityAt", "desc"] });
  return match ? { agent: match, focused: true } : { agent: latest ?? any, focused: false };
}

/** "Following <agent>" under the workspace name, so it is clear whose content the tab shows. */
function Following({ theme, agentRef, focused }: { theme: PluginTheme; agentRef: AgentRef; focused: boolean }) {
  const { t } = useTranslation(messages);
  const title = useAgent(agentRef, (a) => a.title ?? a.id.slice(0, 8));
  return (
    <Text style={{ color: theme.colors.foregroundMuted, fontSize: 12, marginTop: -8, marginBottom: 14 }}>
      {t(focused ? "followingFocused" : "followingLatest", { agent: title ?? "" })}
    </Text>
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

  const { agent, focused } = useShownAgent(workspaceId, active);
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
      {agent ? <Following theme={theme} agentRef={agent} focused={focused} /> : null}
      <PullRequests key={`prs:${agent?.key ?? "none"}`} theme={theme} agentRef={agent} workspaceId={workspaceId} navigation={navigation} />
      {agent ? <AgentItems key={`items:${agent.key}`} theme={theme} agentRef={agent} /> : <AgentItemsEmpty theme={theme} />}
    </ScrollView>
  );
}

function AgentItemsEmpty({ theme }: { theme: PluginTheme }) {
  const { t } = useTranslation(messages);
  return (
    <Section theme={theme} title={t("waiting", { count: 0 })}>
      <Muted theme={theme}>{t("nothingPending")}</Muted>
    </Section>
  );
}
