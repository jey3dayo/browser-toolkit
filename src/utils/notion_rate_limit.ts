import type { NotionError } from "@/schemas/notion";

const ACCESS_BLOCKED = "public_api_request_blocked";
const WORKSPACE_LIMIT = "public_api_space_request_rate_limit";

type RateLimited = Pick<NotionError, "kind" | "rateLimitReason">;

export function isNotionAccessBlocked(reason: string | undefined): boolean {
  return reason === ACCESS_BLOCKED;
}

export function isNotionWorkspaceLimit(reason: string | undefined): boolean {
  return reason === WORKSPACE_LIMIT;
}

export function isNotionRateLimit({ kind }: RateLimited): boolean {
  return kind === "rate-limited" || kind === "overloaded";
}

export function canRetryNotionError({ rateLimitReason }: RateLimited): boolean {
  return !isNotionAccessBlocked(rateLimitReason);
}

export function recoversByWaiting(error: RateLimited): boolean {
  return isNotionRateLimit(error) && canRetryNotionError(error);
}
