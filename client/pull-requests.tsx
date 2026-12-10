import type { PluginTheme } from "@getpaseo/plugin";
import {
  type AgentRef,
  type PluginWorkspacePanelProps,
  type WorkspaceRef,
  openExternalUrl,
  useAgent,
  useAgents,
  useRpc,
  useTranslation,
  useWorkspace,
  useWorkspaces,
} from "@getpaseo/plugin/client";
import { Icon } from "@getpaseo/plugin/client/ui";
import { useEffect, type ReactNode } from "react";
import { Pressable, Text, View } from "react-native";
import { PRS_KEY, linkWorkspaces, readPrs, type CiState, type PrStatus, type TrackedPr } from "../shared/pull-requests";
import { refreshPrsRpc } from "../shared/rpc";
import { elapsed } from "./format";
import { messages } from "./i18n";
import { Section } from "./ui";

type Colors = PluginTheme["colors"];
type Navigation = PluginWorkspacePanelProps["navigation"];

/** Group key for workspaces without a branch; never equal to a real branch name. */
const NO_BRANCH = "\u0000";

/** Workspace statuses that mean a workspace is waiting on someone ("attention" only means unread). */
const STUCK = new Set(["needs_input", "failed"]);

function statusColor(status: PrStatus | undefined, c: Colors) {
  switch (status) {
    case "changes_requested":
    case "closed":
      return c.statusDanger;
    case "comments":
      return c.statusWarning;
    case "approved":
    case "merged":
      return c.statusSuccess;
    case "open":
      return c.accent;
    default:
      return c.foregroundMuted;
  }
}

/** Lucide icon and color for the CI rollup of the PR's last commit. */
function ciIcon(ci: CiState | undefined, c: Colors) {
  switch (ci) {
    case "passing":
      return { name: "Check", color: c.statusSuccess };
    case "failing":
      return { name: "X", color: c.statusDanger };
    case "pending":
      return { name: "CircleDot", color: c.statusWarning };
    default:
      return { name: "Minus", color: c.foregroundMuted };
  }
}

function Tag({ label, color, icon, onPress }: { label: string; color: string; icon?: string; onPress?(): void }) {
  const body = (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 3, borderWidth: 1, borderColor: color, borderRadius: 6, paddingHorizontal: 6, paddingVertical: 1 }}>
      {icon ? <Icon name={icon} size={11} color={color} /> : null}
      <Text style={{ color, fontSize: 11 }}>{label}</Text>
    </View>
  );
  return onPress ? (
    <Pressable accessibilityRole="link" accessibilityLabel={label} onPress={onPress}>
      {body}
    </Pressable>
  ) : (
    body
  );
}

/** One row: CI icon, then title, subtitle and a line of tags and links, so it fits a narrow Explorer. */
function Row({ theme, first, icon, title, subtitle, children }: { theme: PluginTheme; first: boolean; icon: { name: string; color: string }; title: ReactNode; subtitle: ReactNode; children: ReactNode }) {
  const c = theme.colors;
  return (
    <View style={{ flexDirection: "row", gap: 8, paddingVertical: 8, borderTopWidth: first ? 0 : 1, borderTopColor: c.border }}>
      <View style={{ paddingTop: 2 }}>
        <Icon name={icon.name} size={14} color={icon.color} />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text numberOfLines={2} style={{ fontSize: 13, color: c.foregroundMuted }}>
          {title}
        </Text>
        {subtitle}
        <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6, marginTop: 5 }}>{children}</View>
      </View>
    </View>
  );
}

/** "lead · status age" of a workspace, highlighted when it waits on someone. Lead defaults to its name. */
function WorkspaceLine({ theme, workspaceRef, lead }: { theme: PluginTheme; workspaceRef: WorkspaceRef; lead?: string }) {
  const c = theme.colors;
  const workspace = useWorkspace(workspaceRef, (w) => ({ name: w.name, status: w.status, label: w.indicatorLabel, since: w.statusEnteredAt }));
  if (!workspace) return null;
  const color = workspace.status === "failed" ? c.statusDanger : STUCK.has(workspace.status) ? c.statusWarning : c.foregroundMuted;
  const parts = [lead ?? workspace.name, `${workspace.label ?? workspace.status} ${elapsed(workspace.since)}`.trim()];
  return (
    <Text numberOfLines={2} style={{ fontSize: 11, color, marginTop: 2 }}>
      {parts.join(" · ")}
    </Text>
  );
}

function PrRow({ theme, pr, first, workspace, navigation }: { theme: PluginTheme; pr: TrackedPr; first: boolean; workspace: WorkspaceRef | undefined; navigation: Navigation }) {
  const { t } = useTranslation(messages);
  const c = theme.colors;
  const status =
    pr.status === "comments"
      ? t("pr.comments", { count: pr.unresolvedComments ?? 0 })
      : pr.status
        ? t(`pr.${pr.status}`)
        : t(pr.error ? "pr.failed" : "pr.unknown");
  return (
    <Row
      theme={theme}
      first={first}
      icon={ciIcon(pr.ci, c)}
      title={
        <>
          <Text style={{ color: c.foreground }}>
            {pr.repo} #{pr.number}
          </Text>
          {pr.title ? ` ${pr.title}` : ""}
        </>
      }
      subtitle={workspace ? <WorkspaceLine theme={theme} workspaceRef={workspace} /> : null}
    >
      {pr.error ? <Icon name="TriangleAlert" size={13} color={c.statusWarning} /> : null}
      <Tag label={status} color={pr.error && !pr.status ? c.statusWarning : statusColor(pr.status, c)} />
      <Tag label="PR" icon="ExternalLink" color={c.accent} onPress={() => void openExternalUrl(pr.url)} />
      {workspace ? (
        <Tag label={t("pr.workspace")} icon="PanelLeft" color={c.foreground} onPress={() => navigation?.openWorkspace({ workspaceId: workspace.id })} />
      ) : null}
    </Row>
  );
}

function WorkspaceRow({ theme, workspaceRef, first, navigation }: { theme: PluginTheme; workspaceRef: WorkspaceRef; first: boolean; navigation: Navigation }) {
  const { t } = useTranslation(messages);
  const c = theme.colors;
  const name = useWorkspace(workspaceRef, (w) => w.name);
  return (
    <Row
      theme={theme}
      first={first}
      icon={{ name: "Minus", color: c.foregroundMuted }}
      title={<Text style={{ color: c.foreground }}>{name ?? ""}</Text>}
      subtitle={<WorkspaceLine theme={theme} workspaceRef={workspaceRef} lead={t("pr.noPrYet")} />}
    >
      <Tag label={t("pr.workspace")} icon="PanelLeft" color={c.foreground} onPress={() => navigation?.openWorkspace({ workspaceId: workspaceRef.id })} />
    </Row>
  );
}

/**
 * The pinned list: one row per pull request of the followed agent, with links to the PR and to the
 * workspace that implements it, then the agent's workspaces that have no pull request yet.
 */
export function PullRequests({
  theme,
  agentRef,
  workspaceId,
  navigation,
}: {
  theme: PluginTheme;
  agentRef: AgentRef | undefined;
  workspaceId: string;
  navigation: Navigation;
}) {
  const { t } = useTranslation(messages);
  const refreshPrs = useRpc(refreshPrsRpc);
  const raw = useAgent(agentRef ?? "", (a) => a.metadata[PRS_KEY]);
  const prs = readPrs(raw);
  const agentId = agentRef?.id;
  // Workspaces created by another agent that is still in this workspace belong to that agent's list.
  const others = useAgents({ where: (a) => a.workspaceId === workspaceId && !a.background && a.id !== agentId });
  const otherAgents = new Set(others.map((ref) => ref.id));
  // This workspace's live children, minus those another live agent here created; grouped by branch
  // to link each PR to its workspace.
  const byBranch = useWorkspaces({
    where: (w) => !w.archivingAt && w.parentWorkspace?.id === workspaceId && !(w.parentAgent && otherAgents.has(w.parentAgent.id)),
    orderBy: ["createdAt", "asc"],
    groupBy: (w) => w.branch ?? NO_BRANCH,
  });
  const named = useWorkspaces({ where: (w) => !w.archivingAt && prs.some((pr) => pr.workspaceId === w.id) });
  const children = byBranch.flatMap((group) => group.items.map((ref) => ({ ref, id: ref.id, branch: group.key === NO_BRANCH ? null : group.key })));
  const refs = new Map([...named, ...children.map((child) => child.ref)].map((ref) => [ref.id, ref]));
  const links = linkWorkspaces(prs, children, new Set(refs.keys()));
  const linked = new Set(links.values());
  const withoutPr = children.filter((child) => !linked.has(child.id)).map((child) => child.ref);
  const c = theme.colors;
  const workspaceIds = children.map((child) => child.id).join(",");

  // Checks right away when the tab opens or the agent's workspaces change; the server also finds the
  // PR of each workspace's branch, and keeps checking on its timer, including after a daemon restart.
  useEffect(() => {
    if (agentId) refreshPrs({ agentId, workspaceIds: workspaceIds ? workspaceIds.split(",") : [] }).catch(() => undefined);
  }, [agentId, workspaceIds]);

  if (prs.length === 0 && withoutPr.length === 0) return null;
  return (
    <Section theme={theme} title={t("pr.title", { count: prs.length })}>
      <View style={{ borderWidth: 1, borderColor: c.border, borderRadius: 10, backgroundColor: c.surface1, paddingHorizontal: 10 }}>
        {prs.map((pr, index) => (
          <PrRow key={pr.id} theme={theme} pr={pr} first={index === 0} workspace={refs.get(links.get(pr.id) ?? "")} navigation={navigation} />
        ))}
        {withoutPr.map((ref, index) => (
          <WorkspaceRow key={ref.key} theme={theme} workspaceRef={ref} first={prs.length + index === 0} navigation={navigation} />
        ))}
      </View>
    </Section>
  );
}
