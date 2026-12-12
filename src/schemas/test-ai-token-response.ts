import { object, string } from "valibot";
import type { TestAiTokenResponse } from "@/popup/runtime";
import { isResultType } from "@/schemas/result";

const TestAiTokenSuccessSchema = object({});
export const AI_TOKEN_PROVIDER_CHANGED = "ai-token-provider-changed";

export function isTestAiTokenResponse(
  value: unknown
): value is TestAiTokenResponse {
  return isResultType(value, TestAiTokenSuccessSchema, string());
}
