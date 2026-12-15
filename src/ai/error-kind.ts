import type { Result } from "@praha/byethrow";

export const AI_TOKEN_MISSING = "token-missing";

export type AiErrorKind = typeof AI_TOKEN_MISSING;

export type AiResult<T> =
  | Result.Success<T>
  | (Result.Failure<string> & { errorKind?: AiErrorKind });

export function isAiTokenMissing(errorKind: unknown): boolean {
  return errorKind === AI_TOKEN_MISSING;
}
