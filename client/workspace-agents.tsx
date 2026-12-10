import { type AgentRef, useAgent, useAgents } from "@getpaseo/plugin/client";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { ITEMS_KEY, readItems, type Item } from "../shared/items";
import { PRS_KEY, readPrs, type TrackedPr } from "../shared/pull-requests";

/** What one agent of the workspace keeps in its metadata. */
export interface AgentContent {
  agentId: string;
  items: Item[];
  prs: TrackedPr[];
}

function AgentReader({ agentRef, onChange }: { agentRef: AgentRef; onChange(content: AgentContent | null): void }) {
  const raw = useAgent(agentRef, (a) => ({ items: a.metadata[ITEMS_KEY], prs: a.metadata[PRS_KEY] }));
  const key = JSON.stringify(raw);
  useEffect(() => {
    onChange(raw ? { agentId: agentRef.id, items: readItems(raw.items), prs: readPrs(raw.prs) } : null);
    return () => onChange(null);
  }, [key]);
  return null;
}

/**
 * The content of every agent in a workspace, gathered into one list: the panel is per workspace, while
 * each agent keeps its own decisions, updates and pull requests. `readers` must be rendered.
 */
export function useWorkspaceAgents(workspaceId: string, active: boolean): { agents: readonly AgentRef[]; contents: AgentContent[]; readers: ReactNode } {
  const agents = useAgents({ where: (a) => active && a.workspaceId === workspaceId && !a.background, orderBy: ["lastActivityAt", "desc"] });
  const [byAgent, setByAgent] = useState<Record<string, AgentContent>>({});
  const update = useCallback(
    (agentId: string) => (content: AgentContent | null) =>
      setByAgent((current) => {
        const { [agentId]: _old, ...rest } = current;
        return content ? { ...rest, [agentId]: content } : rest;
      }),
    [],
  );
  const readers = agents.map((ref) => <AgentReader key={ref.key} agentRef={ref} onChange={update(ref.id)} />);
  const contents = agents.flatMap((ref) => (byAgent[ref.id] ? [byAgent[ref.id] as AgentContent] : []));
  return { agents, contents, readers };
}
