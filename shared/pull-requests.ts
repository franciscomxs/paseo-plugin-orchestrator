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
