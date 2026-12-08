import { Result } from "@praha/byethrow";
import { type GenericSchema, safeParse } from "valibot";
import {
  isAllowedExtensionPageOrSearchBlocklistSender,
  isAllowedExtensionPageSender,
} from "@/background/runtime_sender";
import { t } from "@/i18n";
import {
  ChatGptAuthStateRequestSchema,
  ChatGptSignInRequestSchema,
  ChatGptSignOutRequestSchema,
  ClearDebugLogsRequestSchema,
  DownloadDebugLogsRequestSchema,
  GetDebugLogStatsRequestSchema,
  GetDebugLogsRequestSchema,
  RunContextActionRequestSchema,
  SearchBlocklistMutateRequestSchema,
  SummarizeEventRequestSchema,
  TestAiTokenRequestSchema,
} from "@/schemas/runtime_requests";

type RuntimeGuard = {
  isAllowedSender: (sender: chrome.runtime.MessageSender) => boolean;
  schema: GenericSchema;
};

const extensionPageOnly = (schema: GenericSchema): RuntimeGuard => ({
  isAllowedSender: isAllowedExtensionPageSender,
  schema,
});

const RUNTIME_GUARDS = new Map<string, RuntimeGuard>([
  ["chatgptAuthState", extensionPageOnly(ChatGptAuthStateRequestSchema)],
  ["chatgptSignIn", extensionPageOnly(ChatGptSignInRequestSchema)],
  ["chatgptSignOut", extensionPageOnly(ChatGptSignOutRequestSchema)],
  ["clearDebugLogs", extensionPageOnly(ClearDebugLogsRequestSchema)],
  ["downloadDebugLogs", extensionPageOnly(DownloadDebugLogsRequestSchema)],
  ["getDebugLogStats", extensionPageOnly(GetDebugLogStatsRequestSchema)],
  ["getDebugLogs", extensionPageOnly(GetDebugLogsRequestSchema)],
  ["runContextAction", extensionPageOnly(RunContextActionRequestSchema)],
  [
    "searchBlocklistMutate",
    {
      isAllowedSender: isAllowedExtensionPageOrSearchBlocklistSender,
      schema: SearchBlocklistMutateRequestSchema,
    },
  ],
  ["summarizeEvent", extensionPageOnly(SummarizeEventRequestSchema)],
  ["testAiToken", extensionPageOnly(TestAiTokenRequestSchema)],
  ["testOpenAiToken", extensionPageOnly(TestAiTokenRequestSchema)],
]);

export function guardRuntimeRequest(
  request: { action: string },
  sender: chrome.runtime.MessageSender
): Result.Result<unknown, string> {
  const guard = RUNTIME_GUARDS.get(request.action);
  if (!guard) {
    return Result.succeed(request);
  }
  if (!guard.isAllowedSender(sender)) {
    return Result.fail(t("background.runtime.forbiddenSender"));
  }
  const parsed = safeParse(guard.schema, request);
  if (!parsed.success) {
    return Result.fail(t("background.runtime.invalidRequest"));
  }
  return Result.succeed(parsed.output);
}
