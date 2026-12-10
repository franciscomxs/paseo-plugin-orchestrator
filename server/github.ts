import { execCommand } from "@getpaseo/plugin/server";
import type { CiState, PrRef, PrStatus } from "../shared/pull-requests";

/** What one GitHub check reports about a pull request. */
export interface PrSnapshot {
  title: string;
  url: string;
  branch: string;
  status: PrStatus;
  unresolvedComments: number;
  ci: CiState;
}

/** The subset of the GraphQL `PullRequest` this plugin reads. */
export interface RawPullRequest {
  title: string;
  url: string;
  headRefName: string;
  state: "OPEN" | "CLOSED" | "MERGED";
  isDraft: boolean;
  reviewDecision: "APPROVED" | "CHANGES_REQUESTED" | "REVIEW_REQUIRED" | null;
  reviewThreads: { nodes: { isResolved: boolean }[] };
  /** Each reviewer's latest approving or change-requesting review; used when `reviewDecision` is null (no required reviews). */
  latestOpinionatedReviews: { nodes: { state: string }[] };
  commits: { nodes: { commit: { statusCheckRollup: { state: string } | null } }[] };
}

const QUERY = `query($owner: String!, $name: String!, $number: Int!) {
  repository(owner: $owner, name: $name) {
    pullRequest(number: $number) {
      title url headRefName state isDraft reviewDecision
      reviewThreads(first: 100) { nodes { isResolved } }
      latestOpinionatedReviews(first: 50) { nodes { state } }
      commits(last: 1) { nodes { commit { statusCheckRollup { state } } } }
    }
  }
}`;

export type RunCommand = (command: string, args: string[]) => Promise<{ stdout: string }>;

const runGh: RunCommand = (command, args) => execCommand(command, args, { timeout: 30_000, maxBuffer: 1024 * 1024 });

/** Asks GitHub, through the `gh` CLI the user is logged in with, for one pull request. */
export async function fetchPullRequest(ref: PrRef, run: RunCommand = runGh): Promise<PrSnapshot> {
  const { stdout } = await run("gh", [
    "api",
    "graphql",
    "-f",
    `query=${QUERY}`,
    "-f",
    `owner=${ref.owner}`,
    "-f",
    `name=${ref.repo}`,
    "-F",
    `number=${ref.number}`,
  ]);
  const pr = (JSON.parse(stdout) as { data?: { repository?: { pullRequest?: RawPullRequest | null } | null } }).data?.repository
    ?.pullRequest;
  if (!pr) throw new Error("pull request not found");
  return toSnapshot(pr);
}

const FIND_QUERY = `query($owner: String!, $name: String!, $branch: String!) {
  repository(owner: $owner, name: $name) {
    pullRequests(headRefName: $branch, first: 1, orderBy: { field: CREATED_AT, direction: DESC }) { nodes { number } }
  }
}`;

/** The number of the newest pull request opened from `branch`, in any state, or null. */
export async function findPullRequest(repo: Pick<PrRef, "owner" | "repo">, branch: string, run: RunCommand = runGh): Promise<number | null> {
  const { stdout } = await run("gh", [
    "api",
    "graphql",
    "-f",
    `query=${FIND_QUERY}`,
    "-f",
    `owner=${repo.owner}`,
    "-f",
    `name=${repo.repo}`,
    "-f",
    `branch=${branch}`,
  ]);
  const parsed = JSON.parse(stdout) as { data?: { repository?: { pullRequests?: { nodes?: { number: number }[] } } | null } };
  return parsed.data?.repository?.pullRequests?.nodes?.[0]?.number ?? null;
}

/** Collapses GitHub's fields into the one status the panel shows, most urgent first. */
export function toSnapshot(pr: RawPullRequest): PrSnapshot {
  const unresolvedComments = pr.reviewThreads.nodes.filter((thread) => !thread.isResolved).length;
  return { title: pr.title, url: pr.url, branch: pr.headRefName, status: statusOf(pr, unresolvedComments), unresolvedComments, ci: ciOf(pr) };
}

function reviewDecisionOf(pr: RawPullRequest): RawPullRequest["reviewDecision"] {
  if (pr.reviewDecision) return pr.reviewDecision;
  const states = pr.latestOpinionatedReviews.nodes.map((review) => review.state);
  if (states.includes("CHANGES_REQUESTED")) return "CHANGES_REQUESTED";
  return states.includes("APPROVED") ? "APPROVED" : null;
}

function statusOf(pr: RawPullRequest, unresolvedComments: number): PrStatus {
  const decision = reviewDecisionOf(pr);
  if (pr.state === "MERGED") return "merged";
  if (pr.state === "CLOSED") return "closed";
  if (pr.isDraft) return "draft";
  if (decision === "CHANGES_REQUESTED") return "changes_requested";
  if (unresolvedComments > 0) return "comments";
  if (decision === "APPROVED") return "approved";
  return "open";
}

function ciOf(pr: RawPullRequest): CiState {
  const state = pr.commits.nodes[0]?.commit.statusCheckRollup?.state;
  if (state === "SUCCESS") return "passing";
  if (state === "FAILURE" || state === "ERROR") return "failing";
  if (state === "PENDING" || state === "EXPECTED") return "pending";
  return "none";
}
