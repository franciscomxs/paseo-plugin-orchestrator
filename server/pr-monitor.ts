import type { TrackedPr } from "../shared/pull-requests";
import { fetchPullRequest, type PrSnapshot } from "./github";
import type { ListStore, Paseo } from "./list-store";

type Fetch = typeof fetchPullRequest;

/**
 * Keeps the status of tracked pull requests current by asking GitHub on a timer.
 *
 * It only knows agents it has seen (an orchestrator agent opening, or one of its PR tools
 * running), which covers every agent that can have tracked pull requests.
 */
export class PrMonitor {
  private readonly agents = new Set<string>();
  // ponytail: the timer needs a Paseo client and the server context exposes none, so it reuses the
  // one from the latest hook or tool call. Move to a process-wide client if the SDK adds one.
  private paseo: Paseo | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  /** The last refresh per agent; refreshes of one agent run one after another, so a late answer never overwrites a newer one. */
  private readonly refreshes = new Map<string, Promise<number>>();

  constructor(
    private readonly store: ListStore<TrackedPr>,
    private readonly fetch: Fetch = fetchPullRequest,
  ) {}

  watch(paseo: Paseo, agentId: string) {
    this.paseo = paseo;
    this.agents.add(agentId);
  }

  /** Checks every tracked pull request of one agent; returns how many were checked. */
  refresh(paseo: Paseo, agentId: string): Promise<number> {
    const previous = this.refreshes.get(agentId) ?? Promise.resolve(0);
    const run = previous.catch(() => 0).then(() => this.checkAll(paseo, agentId));
    this.refreshes.set(agentId, run);
    void run.catch(() => undefined).then(() => {
      if (this.refreshes.get(agentId) === run) this.refreshes.delete(agentId);
    });
    return run;
  }

  private async checkAll(paseo: Paseo, agentId: string): Promise<number> {
    const tracked = await this.store.list(paseo, agentId);
    const results = new Map(await Promise.all(tracked.map(async (pr) => [pr.id, await this.check(pr)] as const)));
    // Merge by id, so a PR tracked or untracked while GitHub answered is kept as it is now.
    await this.store.mutate(paseo, agentId, (current) => ({
      entries: current.map((pr) => {
        const result = results.get(pr.id);
        return result ? applyCheck(pr, result, new Date().toISOString()) : pr;
      }),
      result: null,
    }));
    return tracked.length;
  }

  /** Re-arms the timer; 0 minutes stops it. */
  schedule(minutes: number) {
    if (this.timer) clearInterval(this.timer);
    this.timer = minutes > 0 ? setInterval(() => void this.refreshAll(), minutes * 60_000) : null;
  }

  stop() {
    this.schedule(0);
  }

  private async refreshAll() {
    const paseo = this.paseo;
    if (!paseo) return;
    for (const agentId of this.agents) {
      try {
        await this.refresh(paseo, agentId);
      } catch (error) {
        console.error(`[orchestrator] pull request check failed for agent ${agentId}:`, error);
      }
    }
  }

  private async check(pr: TrackedPr): Promise<PrSnapshot | Error> {
    try {
      return await this.fetch(pr);
    } catch (error) {
      return error instanceof Error ? error : new Error(String(error));
    }
  }
}

/** A failed check keeps the last known status and records the error. */
export function applyCheck(pr: TrackedPr, result: PrSnapshot | Error, now: string): TrackedPr {
  if (result instanceof Error) return { ...pr, error: result.message.slice(0, 200) };
  const { error: _previous, ...rest } = pr;
  return { ...rest, ...result, checkedAt: now };
}
