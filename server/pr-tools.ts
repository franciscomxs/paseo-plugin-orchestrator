import { defineAgentTool, type AgentToolResult } from "@getpaseo/plugin/server";
import { z } from "zod";
import { MAX_TRACKED_PRS, parsePrRef, prId, prUrl, type TrackedPr } from "../shared/pull-requests";
import type { ListStore } from "./list-store";
import type { PrMonitor } from "./pr-monitor";

const pr = z.string().trim().min(1).describe('Pull request URL or "owner/repo#123".');

const listPrs = (prs: TrackedPr[]) => (prs.length ? prs.map((entry) => entry.id).join("\n") : "no tracked pull requests");

export function createPrTools(store: ListStore<TrackedPr>, monitor: PrMonitor) {
  const track = defineAgentTool({
    name: "orq_track_pr",
    title: "Track a pull request",
    description:
      "Pins a GitHub pull request to the top of the orchestrator panel. The plugin checks its status (draft, open, comments, changes requested, approved, merged) and CI on GitHub by itself. " +
      "Call it once, right after a pull request is opened for this task. Use orq_untrack_pr when it no longer needs following.",
    input: z.object({
      pr,
      workspaceId: z
        .string()
        .trim()
        .min(1)
        .optional()
        .describe("Workspace implementing the PR. Optional: without it, the panel links the workspace on the PR's head branch."),
    }),
    async execute(input, { agent, paseo }) {
      const ref = parsePrRef(input.pr);
      if (!ref) return { text: 'Not a GitHub pull request. Use "https://github.com/owner/repo/pull/123" or "owner/repo#123".', isError: true };
      const entry: TrackedPr = { id: prId(ref), url: prUrl(ref), ...ref, workspaceId: input.workspaceId };
      const result = await store.mutate<AgentToolResult>(paseo, agent.id, (prs) => {
        if (prs.some((tracked) => tracked.id === entry.id)) return { entries: null, result: { text: `${entry.id} is already tracked.` } };
        if (prs.length >= MAX_TRACKED_PRS)
          return { entries: null, result: { text: `Too many tracked pull requests (${MAX_TRACKED_PRS}). Untrack some first.`, isError: true } };
        return { entries: [...prs, entry], result: { text: `${entry.id} tracked.` } };
      });
      monitor.watch(paseo, agent.id);
      if (!result.isError) void monitor.refresh(paseo, agent.id).catch((error) => console.error("[orchestrator] first check failed:", error));
      return result;
    },
  });

  const untrack = defineAgentTool({
    name: "orq_untrack_pr",
    title: "Stop tracking a pull request",
    description: "Removes a pull request from the orchestrator panel, e.g. after it is merged and nothing else is pending on it.",
    input: z.object({ pr }),
    async execute(input, { agent, paseo }) {
      const ref = parsePrRef(input.pr);
      const id = ref ? prId(ref) : input.pr;
      return store.mutate<AgentToolResult>(paseo, agent.id, (prs) => {
        const rest = prs.filter((tracked) => tracked.id !== id);
        if (rest.length < prs.length) return { entries: rest, result: { text: `${id} untracked.` } };
        return { entries: null, result: { text: `${id} is not tracked. Tracked:\n${listPrs(prs)}`, isError: true } };
      });
    },
  });

  return [track, untrack];
}
