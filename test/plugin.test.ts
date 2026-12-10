import assert from "node:assert/strict";
import { test } from "node:test";
import type { AgentToolContext, AgentToolDefinition } from "@getpaseo/plugin/server";
import { ITEMS_KEY, MAX_DECISIONS, MAX_UPDATES, answerMessage, readItems, type Decision, type Item, type Update } from "../shared/items";
import { compilePatterns, invalidPatterns, isOrchestratorWorkspace, isStillWorkingNotice } from "../shared/settings";
import { ItemStore, type Paseo } from "../server/store";
import { appendUpdate, createAgentTools, validateDecision } from "../server/tools";

const update = (id: string): Update => ({ id, kind: "update", text: id, createdAt: "2026-01-01T00:00:00Z" });
const option = (label: string) => ({ label, details: "d", tradeoffs: "t" });
const tick = () => new Promise((resolve) => setTimeout(resolve, 1));

/** In-memory stand-in for the part of the Paseo API the store uses. */
function fakePaseo(initial: unknown[] = []) {
  const state = { stored: initial as unknown };
  const paseo = {
    agents: {
      ref: () => ({
        metadata: null as Record<string, unknown> | null,
        async refresh() {
          await tick();
          this.metadata = { [ITEMS_KEY]: state.stored };
        },
        async setMetadata(patch: Record<string, unknown>) {
          await tick();
          state.stored = patch[ITEMS_KEY];
        },
      }),
    },
  } as unknown as Paseo;
  return { paseo, items: () => readItems(state.stored) };
}

function runTool(tool: AgentToolDefinition | undefined, input: unknown, paseo: Paseo) {
  assert.ok(tool);
  const context = { agent: { id: "agent-1" }, paseo, signal: new AbortController().signal } as unknown as AgentToolContext;
  return tool.execute(tool.input.parse(input), context);
}

const decisionInput = {
  question: "Ship it?",
  context: "Everything is green.",
  options: [option("Yes"), option("No")],
  recommendation: { option: "Yes", reason: "Ready." },
};

test("orchestrator workspaces match the configured prefix, case-insensitively", () => {
  assert.ok(isOrchestratorWorkspace("[ORQ] Billing migration", "[ORQ]"));
  assert.ok(isOrchestratorWorkspace("  orq - Billing", "ORQ"));
  assert.ok(!isOrchestratorWorkspace("[PROJ-1] ORQ", "[ORQ]"));
  assert.ok(!isOrchestratorWorkspace("anything", "  "));
  assert.ok(!isOrchestratorWorkspace(null, "[ORQ]"));
});

test("still-working notices are recognized; final replies are not", () => {
  assert.ok(isStillWorkingNotice("Agent 0000 (Build API) ended its turn but is still working: background work"));
  assert.ok(!isStillWorkingNotice("Agent 0000 (Build API) finished."));
});

test("invalid patterns are skipped instead of breaking the timeline", () => {
  assert.equal(compilePatterns(["^status \\d+$", "(", " "]).length, 1);
  assert.deepEqual(invalidPatterns(["ok", "(", ""]), ["("]);
});

test("readItems drops malformed entries", () => {
  assert.equal(readItems([update("u-1"), { id: "x" }, "junk"]).length, 1);
  assert.deepEqual(readItems(undefined), []);
});

test("decisions need unique labels and a recommendation among them", () => {
  assert.equal(validateDecision([option("A"), option("B")], "A"), null);
  assert.match(validateDecision([option("A"), option("A")], "A") ?? "", /unique/);
  assert.match(validateDecision([option("A"), option("B")], "C") ?? "", /must be one of/);
});

test("only the newest updates are kept", () => {
  let items: Item[] = [];
  for (let i = 0; i < MAX_UPDATES + 5; i++) items = appendUpdate(items, update(`u-${i}`));
  assert.equal(items.length, MAX_UPDATES);
  assert.equal(items[0]?.id, "u-5");
});

test("the answer message carries the decision id", () => {
  const decision = { id: "d-1", question: "Q?" } as Decision;
  assert.equal(answerMessage(decision, "Yes"), "[Decision d-1] Q?\nAnswer: Yes");
});

test("the store serializes writes per agent so none is lost", async () => {
  const { paseo, items } = fakePaseo();
  const store = new ItemStore();
  await Promise.all([
    store.mutate(paseo, "a", (list) => ({ items: [...list, update("u-1")], result: null })),
    store.mutate(paseo, "a", (list) => ({ items: [...list, update("u-2")], result: null })),
    store.remove(paseo, "a", ["u-1"]),
  ]);
  assert.deepEqual(items().map((item) => item.id), ["u-2"]);
  assert.equal(await store.remove(paseo, "a", ["missing"]), 0);
});

test("orq_request_decision refuses new decisions above the limit and keeps the existing ones", async () => {
  const { paseo, items } = fakePaseo();
  const [requestDecision] = createAgentTools(new ItemStore());
  for (let i = 0; i < MAX_DECISIONS; i++) {
    const result = await runTool(requestDecision, decisionInput, paseo);
    assert.ok(!result.isError);
  }
  const refused = await runTool(requestDecision, decisionInput, paseo);
  assert.equal(refused.isError, true);
  assert.equal(items().length, MAX_DECISIONS);
});

test("orq_resolve removes an item and lists the open ones for an unknown id", async () => {
  const { paseo, items } = fakePaseo([update("u-1"), update("u-2")]);
  const [, , resolve] = createAgentTools(new ItemStore());
  assert.ok(!(await runTool(resolve, { id: "u-1" }, paseo)).isError);
  const missing = await runTool(resolve, { id: "nope" }, paseo);
  assert.equal(missing.isError, true);
  assert.match(missing.text ?? "", /u-2/);
  assert.deepEqual(items().map((item) => item.id), ["u-2"]);
});
