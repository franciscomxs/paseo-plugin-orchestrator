import { defineAgentTool, type AgentToolResult } from "@getpaseo/plugin/server";
import { z } from "zod";
import {
  MAX_DECISIONS,
  MAX_UPDATES,
  answerPrefix,
  optionSchema,
  recommendationSchema,
  type Decision,
  type Item,
  type Update,
} from "../shared/items";
import type { ListStore } from "./list-store";

/** Short, readable id; the timestamp part keeps it unique within one agent. */
const newId = (prefix: "d" | "u") =>
  `${prefix}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6).padEnd(4, "0")}`;

const scope = z.string().trim().max(120).optional().describe('Where it applies, e.g. "PROJ-123 · api #42".');

const listItems = (items: Item[]) =>
  items.length
    ? items.map((item) => `${item.id} (${item.kind}): ${item.kind === "decision" ? item.question : item.text}`).join("\n")
    : "no open items";

/** Returns an error message, or null when the decision is consistent. */
export function validateDecision(options: Decision["options"], recommended: string): string | null {
  const labels = options.map((option) => option.label);
  if (new Set(labels).size !== labels.length) return "option labels must be unique";
  if (!labels.includes(recommended)) return `recommendation.option must be one of: ${labels.join(", ")}`;
  return null;
}

/** Keeps the newest MAX_UPDATES updates, dropping the oldest first. */
export function appendUpdate(items: Item[], update: Update): Item[] {
  const updates = items.filter((item) => item.kind === "update");
  const overflow = updates.length + 1 - MAX_UPDATES;
  const dropped = new Set(updates.slice(0, Math.max(0, overflow)).map((item) => item.id));
  return [...items.filter((item) => !dropped.has(item.id)), update];
}

export function createItemTools(store: ListStore<Item>) {
  const requestDecision = defineAgentTool({
    name: "orq_request_decision",
    title: "Request a decision from the user",
    description:
      "Pins a pending decision to the orchestrator panel, highlighted, until the user answers. Use it whenever you need a decision from the user instead of only asking in chat. " +
      "Every decision carries the context, 2 to 4 options with details and trade-offs, and your recommendation. " +
      `The answer arrives as a user message starting with "[Decision <id>]"; answering from the panel removes the item. ` +
      "If the user answers directly in chat, call orq_resolve with the id. Write every field in the user's language.",
    input: z.object({
      question: z.string().trim().min(1).max(300).describe("Short, self-contained question."),
      scope,
      context: z.string().trim().min(1).max(2000).describe("What is going on and why this decision came up, in 2 to 4 sentences."),
      options: z.array(optionSchema).min(2).max(4),
      recommendation: recommendationSchema,
    }),
    async execute(input, { agent, paseo }) {
      const invalid = validateDecision(input.options, input.recommendation.option);
      if (invalid) return { text: invalid, isError: true };
      const decision: Decision = { id: newId("d"), kind: "decision", ...input, createdAt: new Date().toISOString() };
      const added = await store.mutate(paseo, agent.id, (items) => {
        const open = items.filter((item) => item.kind === "decision").length;
        return open >= MAX_DECISIONS ? { entries: null, result: false } : { entries: [...items, decision], result: true };
      });
      if (!added) return { text: `Too many open decisions (${MAX_DECISIONS}). Resolve some with orq_resolve first.`, isError: true };
      return { text: `Decision ${decision.id} pinned to the panel. The answer will arrive as "${answerPrefix(decision.id)} ...".` };
    },
  });

  const postUpdate = defineAgentTool({
    name: "orq_post_update",
    title: "Post an update",
    description:
      "Posts to the orchestrator panel something relevant the user should see that needs no decision: PR opened or merged, new review, failing CI, conflict, workspace finished. " +
      `Never use it for checks with nothing new. Only the latest ${MAX_UPDATES} updates are kept. Write in the user's language.`,
    input: z.object({
      text: z.string().trim().min(1).max(300).describe("One short sentence."),
      scope,
    }),
    async execute(input, { agent, paseo }) {
      const update: Update = { id: newId("u"), kind: "update", ...input, createdAt: new Date().toISOString() };
      await store.mutate(paseo, agent.id, (items) => ({ entries: appendUpdate(items, update), result: null }));
      return { text: `Update ${update.id} posted.` };
    },
  });

  const resolve = defineAgentTool({
    name: "orq_resolve",
    title: "Resolve a panel item",
    description: "Removes from the panel a decision or update already resolved outside it, e.g. when the user answered directly in chat.",
    input: z.object({ id: z.string().min(1) }),
    async execute({ id }, { agent, paseo }) {
      return store.mutate<AgentToolResult>(paseo, agent.id, (items) => {
        const rest = items.filter((item) => item.id !== id);
        if (rest.length < items.length) return { entries: rest, result: { text: `Item ${id} resolved.` } };
        return { entries: null, result: { text: `Item ${id} not found. Open items:\n${listItems(items)}`, isError: true } };
      });
    },
  });

  return [requestDecision, postUpdate, resolve];
}
