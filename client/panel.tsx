import type { PluginTheme } from "@getpaseo/plugin";
import {
  type AgentRef,
  type PluginWorkspacePanelProps,
  type WorkspaceRef,
  useAgent,
  useAgents,
  usePaseo,
  useRpc,
  useSettings,
  useTranslation,
  useWorkspace,
  useWorkspaces,
} from "@getpaseo/plugin/client";
import { ScrollView, useToast } from "@getpaseo/plugin/client/ui";
import { useEffect, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { ITEMS_KEY, answerMessage, readItems, type Decision } from "../shared/items";
import { removeItemsRpc } from "../shared/rpc";
import { defaultSettings, isOrchestratorWorkspace, settingsDefinition } from "../shared/settings";
import { DecisionCard } from "./decision-card";
import { elapsed, errorText } from "./format";
import { messages } from "./i18n";
import { Card, Muted, Section } from "./ui";

type Navigation = PluginWorkspacePanelProps["navigation"];

/** Workspace statuses that mean a child workspace is waiting on someone. */
const STUCK = new Set(["needs_input", "failed", "attention"]);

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
function AgentItems({ theme, agentRef, showTitle }: { theme: PluginTheme; agentRef: AgentRef; showTitle: boolean }) {
  const { t } = useTranslation(messages);
  const paseo = usePaseo();
  const toast = useToast();
  const removeItems = useRpc(removeItemsRpc);
  const agent = useAgent(agentRef, (a) => ({ id: a.id, title: a.title, raw: a.metadata[ITEMS_KEY] }));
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
      {showTitle ? <Text style={{ color: c.foreground, fontWeight: "600", marginBottom: 10 }}>{agent.title ?? agent.id}</Text> : null}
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

function ChildWorkspace({ theme, workspaceRef, navigation }: { theme: PluginTheme; workspaceRef: WorkspaceRef; navigation: Navigation }) {
  const workspace = useWorkspace(workspaceRef, (w) => ({
    id: w.id,
    name: w.name,
    status: w.status,
    label: w.indicatorLabel,
    since: w.statusEnteredAt,
  }));
  if (!workspace) return null;
  const c = theme.colors;
  const color = workspace.status === "failed" ? c.statusDanger : STUCK.has(workspace.status) ? c.statusWarning : c.foregroundMuted;
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => navigation?.openWorkspace({ workspaceId: workspace.id })}
      style={{ paddingVertical: 4 }}
    >
      <Text style={{ color: c.foreground, fontSize: 13 }}>
        {workspace.name}{" "}
        <Text style={{ color }}>
          · {workspace.label ?? workspace.status} {elapsed(workspace.since)}
        </Text>
      </Text>
    </Pressable>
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

  const agents = useAgents({
    where: (a) => active && a.workspaceId === workspaceId && !a.background && hasItems(a.metadata[ITEMS_KEY]),
    orderBy: ["lastActivityAt", "desc"],
  });
  const children = useWorkspaces({ where: (w) => active && w.parentWorkspace?.id === workspaceId && !w.archivingAt });
  const stuck = useWorkspaces({
    where: (w) => active && w.parentWorkspace?.id === workspaceId && !w.archivingAt && STUCK.has(w.status),
  });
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
      {agents.length === 0 ? (
        <AgentItemsEmpty theme={theme} />
      ) : (
        agents.map((ref) => <AgentItems key={ref.key} theme={theme} agentRef={ref} showTitle={agents.length > 1} />)
      )}
      {stuck.length > 0 ? (
        <Section theme={theme} title={t("stuck", { count: stuck.length })} warn>
          {stuck.map((ref) => (
            <ChildWorkspace key={ref.key} theme={theme} workspaceRef={ref} navigation={navigation} />
          ))}
        </Section>
      ) : null}
      <Section theme={theme} title={t("children", { count: children.length })}>
        {children.length === 0 ? <Muted theme={theme}>{t("noChildren")}</Muted> : null}
        {children.map((ref) => (
          <ChildWorkspace key={ref.key} theme={theme} workspaceRef={ref} navigation={navigation} />
        ))}
      </Section>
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
