import { addDiscovered, parseRemote, prId, prUrl, type TrackedPr } from "../shared/pull-requests";
import { fetchPullRequest, findPullRequest, type PrSnapshot } from "./github";
import type { ListStore, Paseo } from "./list-store";

/** The GitHub calls the monitor makes; tests pass fakes. */
export interface GitHub {
  fetch: typeof fetchPullRequest;
  find: (repo: Parameters<typeof findPullRequest>[0], branch: string) => Promise<number | null>;
}

/** GitHub's rate limits are per user and shared with every other `gh` call on the machine. */
const isRateLimit = (error: unknown) => error instanceof Error && /rate limit/i.test(error.message);
/** After hitting a rate limit, no call to GitHub for this long. */
const RATE_LIMIT_PAUSE_MS = 10 * 60_000;
/** A workspace whose branch had no pull request is looked up again only after this long. */
const LOOKUP_AGAIN_MS = 10 * 60_000;

const gh: GitHub = { fetch: (ref) => fetchPullRequest(ref), find: (repo, branch) => findPullRequest(repo, branch) };

/**
 * Keeps the status of tracked pull requests current by asking GitHub on a timer, and finds the pull
 * request of each workspace the agent created, by the workspace's branch.
 *
 * It only knows agents it has seen (an orchestrator agent opening, or one of its PR tools
 * running), which covers every agent that can have tracked pull requests.
 */
export class PrMonitor {
  /** Agent → the workspaces it created, as last reported by the panel. */
  private readonly agents = new Map<string, readonly string[]>();
  // ponytail: the timer needs a Paseo client and the server context exposes none, so it reuses the
  // one from the latest hook or tool call. Move to a process-wide client if the SDK adds one.
  private paseo: Paseo | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  /** The last refresh per agent; refreshes of one agent run one after another, so a late answer never overwrites a newer one. */
  private readonly refreshes = new Map<string, Promise<number>>();
  /** Workspace → when its branch last had no pull request. */
  private readonly emptyLookups = new Map<string, number>();
  private pausedUntil = 0;

  constructor(
    private readonly store: ListStore<TrackedPr>,
    private readonly github: GitHub = gh,
    /** A pull request checked more recently than this is not asked again; the panel and the timer both trigger checks. */
    private readonly recheckAfterMs = 2 * 60_000,
  ) {}

  watch(paseo: Paseo, agentId: string, workspaceIds?: readonly string[]) {
    this.paseo = paseo;
    if (workspaceIds || !this.agents.has(agentId)) this.agents.set(agentId, workspaceIds ?? []);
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
    if (Date.now() < this.pausedUntil) return 0;
    await this.discover(paseo, agentId);
    const tracked = await this.store.list(paseo, agentId);
    const due = tracked.filter((pr) => !pr.checkedAt || Date.now() - Date.parse(pr.checkedAt) >= this.recheckAfterMs);
    // One call at a time: parallel calls trip GitHub's secondary rate limits.
    const results = new Map<string, PrSnapshot | Error>();
    for (const pr of due) {
      if (Date.now() < this.pausedUntil) break;
      results.set(pr.id, await this.check(pr));
    }
    // Merge by id, so a PR tracked or untracked while GitHub answered is kept as it is now.
    await this.store.mutate(paseo, agentId, (current) => ({
      entries: current.map((pr) => {
        const result = results.get(pr.id);
        return result ? applyCheck(pr, result, new Date().toISOString()) : pr;
      }),
      result: null,
    }));
    return results.size;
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
    for (const agentId of this.agents.keys()) {
      try {
        await this.refresh(paseo, agentId);
      } catch (error) {
        console.error(`[orchestrator] pull request check failed for agent ${agentId}:`, error);
      }
    }
  }

  /** Tracks the pull request of each workspace not yet linked to one. */
  private async discover(paseo: Paseo, agentId: string) {
    const workspaceIds = this.agents.get(agentId) ?? [];
    if (workspaceIds.length === 0) return;
    const tracked = await this.store.list(paseo, agentId);
    const linked = new Set(tracked.flatMap((pr) => (pr.workspaceId ? [pr.workspaceId] : [])));
    const prs: TrackedPr[] = [];
    for (const id of workspaceIds) {
      if (linked.has(id) || Date.now() < this.pausedUntil) continue;
      if (Date.now() - (this.emptyLookups.get(id) ?? 0) < LOOKUP_AGAIN_MS) continue;
      const pr = await this.findFor(paseo, id);
      if (pr) prs.push(pr);
      else this.emptyLookups.set(id, Date.now());
    }
    if (prs.length > 0) await this.store.mutate(paseo, agentId, (current) => ({ entries: addDiscovered(current, prs), result: null }));
  }

  private async findFor(paseo: Paseo, workspaceId: string): Promise<TrackedPr | null> {
    try {
      const workspace = await paseo.workspaces.ref(workspaceId).refresh();
      if (!workspace || workspace.archivingAt) return null;
      const branch = workspace.gitRuntime?.currentBranch;
      const repo = parseRemote(workspace.gitRuntime?.remoteUrl);
      if (!branch || !repo) return null;
      const number = await this.github.find(repo, branch);
      if (!number) return null;
      const ref = { ...repo, number };
      return { id: prId(ref), url: prUrl(ref), ...ref, workspaceId };
    } catch (error) {
      this.noteRateLimit(error);
      console.error(`[orchestrator] pull request lookup failed for workspace ${workspaceId}:`, error);
      return null;
    }
  }

  private async check(pr: TrackedPr): Promise<PrSnapshot | Error> {
    try {
      return await this.github.fetch(pr);
    } catch (error) {
      this.noteRateLimit(error);
      return error instanceof Error ? error : new Error(String(error));
    }
  }

  private noteRateLimit(error: unknown) {
    if (!isRateLimit(error)) return;
    this.pausedUntil = Date.now() + RATE_LIMIT_PAUSE_MS;
    console.error("[orchestrator] GitHub rate limit reached; pausing pull request checks for 10 minutes.");
  }
}

/** A failed check keeps the last known status and records the error. */
export function applyCheck(pr: TrackedPr, result: PrSnapshot | Error, now: string): TrackedPr {
  if (result instanceof Error) return { ...pr, error: result.message.slice(0, 200) };
  const { error: _previous, ...rest } = pr;
  return { ...rest, ...result, checkedAt: now };
}
