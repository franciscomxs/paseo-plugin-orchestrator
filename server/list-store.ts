import type { PluginHandlerContext } from "@getpaseo/plugin/server";

export type Paseo = PluginHandlerContext["paseo"];
type Mutation<Entry, Result> = (entries: Entry[]) => { entries: Entry[] | null; result: Result };

/**
 * A list kept under one key of an agent's metadata.
 *
 * Every change for one agent runs in order, re-reading the current list first, so concurrent
 * writers (agent tools, the panel, the GitHub poller) never overwrite each other.
 * `entries: null` means "nothing to write".
 */
export class ListStore<Entry extends { id: string }> {
  // ponytail: in-process queue per agent; enough because one daemon subprocess owns all writes.
  private readonly queues = new Map<string, Promise<unknown>>();

  constructor(
    private readonly key: string,
    private readonly read: (value: unknown) => Entry[],
  ) {}

  mutate<Result>(paseo: Paseo, agentId: string, mutation: Mutation<Entry, Result>): Promise<Result> {
    const previous = this.queues.get(agentId) ?? Promise.resolve();
    const run = previous.then(() => this.apply(paseo, agentId, mutation));
    const tail = run.catch(() => undefined);
    this.queues.set(agentId, tail);
    void tail.then(() => {
      if (this.queues.get(agentId) === tail) this.queues.delete(agentId);
    });
    return run;
  }

  list(paseo: Paseo, agentId: string): Promise<Entry[]> {
    return this.mutate(paseo, agentId, (entries) => ({ entries: null, result: entries }));
  }

  remove(paseo: Paseo, agentId: string, ids: readonly string[]): Promise<number> {
    const drop = new Set(ids);
    return this.mutate(paseo, agentId, (entries) => {
      const kept = entries.filter((entry) => !drop.has(entry.id));
      const removed = entries.length - kept.length;
      return { entries: removed > 0 ? kept : null, result: removed };
    });
  }

  private async apply<Result>(paseo: Paseo, agentId: string, mutation: Mutation<Entry, Result>): Promise<Result> {
    const agent = paseo.agents.ref(agentId);
    await agent.refresh();
    const { entries, result } = mutation(this.read(agent.metadata?.[this.key]));
    if (entries) await agent.setMetadata({ [this.key]: entries });
    return result;
  }
}
