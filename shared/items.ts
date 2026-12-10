import { z } from "zod";

/** Agent metadata key that holds the open panel items of one orchestrator agent. */
export const ITEMS_KEY = "orchestrator.items";
/** Agent metadata key holding the agent's own id, so the panel can tell which agent is in focus. */
export const AGENT_ID_KEY = "orchestrator.agentId";

/** Most recent updates kept per agent; older ones are dropped. */
export const MAX_UPDATES = 30;
/** Open decisions allowed per agent; the tool refuses new ones above this. */
export const MAX_DECISIONS = 20;

export const optionSchema = z.object({
  label: z.string().trim().min(1).max(80).describe("Short name, shown as the answer button."),
  details: z.string().trim().min(1).max(600).describe("What happens if this option is chosen."),
  tradeoffs: z.string().trim().min(1).max(600).describe("What is gained and what is lost."),
});

export const recommendationSchema = z.object({
  option: z.string().trim().min(1).max(80).describe("The label of the recommended option."),
  reason: z.string().trim().min(1).max(400).describe("Why, in one or two sentences."),
});

const scopeSchema = z.string().trim().max(120);

export const decisionSchema = z.object({
  id: z.string(),
  kind: z.literal("decision"),
  question: z.string(),
  scope: scopeSchema.optional(),
  context: z.string(),
  options: z.array(optionSchema),
  recommendation: recommendationSchema,
  createdAt: z.string(),
});

export const updateSchema = z.object({
  id: z.string(),
  kind: z.literal("update"),
  text: z.string(),
  scope: scopeSchema.optional(),
  createdAt: z.string(),
});

export const itemSchema = z.discriminatedUnion("kind", [decisionSchema, updateSchema]);

export type Decision = z.output<typeof decisionSchema>;
export type Update = z.output<typeof updateSchema>;
export type Item = z.output<typeof itemSchema>;

/** Tolerant read: drops malformed entries instead of failing the whole list. */
export function readItems(value: unknown): Item[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry) => {
    const parsed = itemSchema.safeParse(entry);
    return parsed.success ? [parsed.data] : [];
  });
}

/** Prefix of the message sent to the agent when the user answers from the panel. */
export const answerPrefix = (id: string) => `[Decision ${id}]`;

/** Formats the user's answer as the message the orchestrator agent receives. */
export const answerMessage = (decision: Decision, answer: string) =>
  `${answerPrefix(decision.id)} ${decision.question}\nAnswer: ${answer}`;
