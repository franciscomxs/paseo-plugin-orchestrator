import type { PluginHandlerContext } from "@getpaseo/plugin/server";
import { ITEMS_KEY, readItems, type Item } from "../shared/items";

export type Paseo = PluginHandlerContext["paseo"];
type Mutation<Result> = (items: Item[]) => { items: Item[] | null; result: Result };

/**
 * Reads and writes the panel items kept in an agent's metadata.
 *
 * Every change for one agent runs in order, re-reading the current list first, so the agent tools
 * and the panel never overwrite each other's items. `items: null` means "nothing to write".
 */
export class ItemStore {
  // ponytail: in-process queue per agent; enough because one daemon subprocess owns all writes.
  private readonly queues = new Map<string, Promise<unknown>>();

  mutate<Result>(paseo: Paseo, agentId: string, mutation: Mutation<Result>): Promise<Result> {
    const previous = this.queues.get(agentId) ?? Promise.resolve();
    const run = previous.then(() => apply(paseo, agentId, mutation));
    const tail = run.catch(() => undefined);
    this.queues.set(agentId, tail);
    void tail.then(() => {
      if (this.queues.get(agentId) === tail) this.queues.delete(agentId);
    });
    return run;
  }

  remove(paseo: Paseo, agentId: string, ids: readonly string[]): Promise<number> {
    const drop = new Set(ids);
    return this.mutate(paseo, agentId, (items) => {
      const kept = items.filter((item) => !drop.has(item.id));
      const removed = items.length - kept.length;
      return { items: removed > 0 ? kept : null, result: removed };
    });
  }
}

async function apply<Result>(paseo: Paseo, agentId: string, mutation: Mutation<Result>): Promise<Result> {
  const agent = paseo.agents.ref(agentId);
  await agent.refresh();
  const { items, result } = mutation(readItems(agent.metadata?.[ITEMS_KEY]));
  if (items) await agent.setMetadata({ [ITEMS_KEY]: items });
  return result;
}
