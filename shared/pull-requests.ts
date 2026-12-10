import { z } from "zod";

/** Agent metadata key that holds the pull requests one orchestrator agent tracks. */
export const PRS_KEY = "orchestrator.pullRequests";

/** Pull requests one agent can track at a time. */
export const MAX_TRACKED_PRS = 20;

export const prStatuses = ["draft", "open", "comments", "changes_requested", "approved", "merged", "closed"] as const;
export const ciStates = ["passing", "failing", "pending", "none"] as const;

export type PrStatus = (typeof prStatuses)[number];
export type CiState = (typeof ciStates)[number];

export const trackedPrSchema = z.object({
  /** "owner/repo#123". */
  id: z.string(),
  owner: z.string(),
  repo: z.string(),
  number: z.number().int().positive(),
  url: z.string(),
  /** Workspace that implements it, when the orchestrator named one; otherwise matched by branch. */
  workspaceId: z.string().optional(),
  /** Head branch on GitHub, filled by the checks. */
  branch: z.string().optional(),
  title: z.string().optional(),
  status: z.enum(prStatuses).optional(),
  unresolvedComments: z.number().int().nonnegative().optional(),
  ci: z.enum(ciStates).optional(),
  /** Last successful check, ISO time. */
  checkedAt: z.string().optional(),
  /** Set when the last check failed; the previous status is kept. */
  error: z.string().optional(),
});

export type TrackedPr = z.output<typeof trackedPrSchema>;
export type PrRef = Pick<TrackedPr, "owner" | "repo" | "number">;

const NAME = "[A-Za-z0-9_.-]+";
const NUMBER = "[1-9]\\d{0,9}";
const URL_PATTERN = new RegExp(`^https://github\\.com/(${NAME})/(${NAME})/pull/(${NUMBER})(?:[/?#].*)?$`);
const SHORT_PATTERN = new RegExp(`^(${NAME})/(${NAME})#(${NUMBER})$`);
/** GitHub's GraphQL `Int` is 32-bit. */
const MAX_NUMBER = 2 ** 31 - 1;

/** Accepts "https://github.com/owner/repo/pull/123" or "owner/repo#123". */
export function parsePrRef(input: string): PrRef | null {
  const match = URL_PATTERN.exec(input.trim()) ?? SHORT_PATTERN.exec(input.trim());
  if (!match) return null;
  const [, owner, repo, number] = match;
  return owner && repo && number && Number(number) <= MAX_NUMBER ? { owner, repo, number: Number(number) } : null;
}

const REMOTE_PATTERN = new RegExp(`^(?:https://|ssh://git@|git@)github\\.com[/:](${NAME})/(${NAME}?)(?:\\.git)?/?$`);

/** The GitHub repository of a git remote URL (HTTPS or SSH), or null for any other host. */
export function parseRemote(url: string | null | undefined): Pick<PrRef, "owner" | "repo"> | null {
  const match = url ? REMOTE_PATTERN.exec(url.trim()) : null;
  const [, owner, repo] = match ?? [];
  return owner && repo ? { owner, repo } : null;
}

/**
 * Adds pull requests found on workspace branches: links the workspace to one already tracked,
 * or appends it while there is room.
 */
export function addDiscovered(current: readonly TrackedPr[], found: readonly TrackedPr[]): TrackedPr[] | null {
  let changed = false;
  const next = [...current];
  for (const pr of found) {
    const index = next.findIndex((entry) => entry.id === pr.id);
    const existing = next[index];
    if (existing) {
      if (!existing.workspaceId) {
        next[index] = { ...existing, workspaceId: pr.workspaceId };
        changed = true;
      }
    } else if (next.length < MAX_TRACKED_PRS) {
      next.push(pr);
      changed = true;
    }
  }
  return changed ? next : null;
}

/**
 * One list for a workspace from the lists of its agents: each pull request once, with the most
 * recently checked copy and any workspace link one of the copies has, in a stable order.
 */
export function mergePrs(lists: readonly (readonly TrackedPr[])[]): TrackedPr[] {
  const merged = new Map<string, TrackedPr>();
  for (const pr of lists.flat()) {
    const seen = merged.get(pr.id);
    // Newest successful check wins; on a tie, the copy without an error.
    const newer = !seen || (pr.checkedAt ?? "") > (seen.checkedAt ?? "") || (pr.checkedAt === seen.checkedAt && !pr.error) ? pr : seen;
    merged.set(pr.id, { ...newer, workspaceId: newer.workspaceId ?? seen?.workspaceId ?? pr.workspaceId });
  }
  // Sorted by repository, then number, so the order never depends on which agent was active last.
  return [...merged.values()].sort((a, b) => `${a.owner}/${a.repo}`.localeCompare(`${b.owner}/${b.repo}`) || a.number - b.number);
}

/** A failed check matters once the status shown is this old: a single failure stays quiet. */
export const STALE_AFTER_MS = 15 * 60_000;

/** True when the status shown may be out of date: the last check failed and no check succeeded recently. */
export function isStale(pr: Pick<TrackedPr, "error" | "checkedAt">, now = Date.now()): boolean {
  return !!pr.error && (!pr.checkedAt || now - Date.parse(pr.checkedAt) > STALE_AFTER_MS);
}

export const prId = ({ owner, repo, number }: PrRef) => `${owner}/${repo}#${number}`;
export const prUrl = ({ owner, repo, number }: PrRef) => `https://github.com/${owner}/${repo}/pull/${number}`;

/**
 * Links each pull request to the workspace that implements it: the one the orchestrator named, or
 * else the only child workspace on the PR's head branch. A branch shared by several workspaces links
 * none of them. Returns PR id → workspace id.
 */
export function linkWorkspaces(
  prs: readonly Pick<TrackedPr, "id" | "workspaceId" | "branch">[],
  children: readonly { id: string; branch: string | null }[],
  existing: ReadonlySet<string>,
): Map<string, string> {
  const links = new Map<string, string>();
  for (const pr of prs) {
    if (pr.workspaceId) {
      if (existing.has(pr.workspaceId)) links.set(pr.id, pr.workspaceId);
      continue;
    }
    const onBranch = pr.branch ? children.filter((child) => child.branch === pr.branch) : [];
    if (onBranch.length === 1 && onBranch[0]) links.set(pr.id, onBranch[0].id);
  }
  return links;
}

/** Tolerant read: drops malformed entries instead of failing the whole list. */
export function readPrs(value: unknown): TrackedPr[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry) => {
    const parsed = trackedPrSchema.safeParse(entry);
    return parsed.success ? [parsed.data] : [];
  });
}
