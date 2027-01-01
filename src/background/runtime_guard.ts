import { Result } from "@praha/byethrow";
import { type GenericSchema, safeParse } from "valibot";
import {
  isAllowedContentScriptSender,
  isAllowedExtensionPageOrSearchBlocklistSender,
  isAllowedExtensionPageSender,
} from "@/background/runtime_sender";
import { t } from "@/i18n";
import {
  ChatFollowUpRequestSchema,
  ChatGptAuthStateRequestSchema,
  ChatGptSignInRequestSchema,
  ChatGptSignOutRequestSchema,
  ClearDebugLogsRequestSchema,
  DownloadDebugLogsRequestSchema,
  DownloadImageRequestSchema,
  ExportSettingsRequestSchema,
  GetDebugLogStatsRequestSchema,
  GetDebugLogsRequestSchema,
  ImportSettingsRequestSchema,
  OpenPopupPaneRequestSchema,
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

const contentScriptOnly = (schema: GenericSchema): RuntimeGuard => ({
  isAllowedSender: isAllowedContentScriptSender,
  schema,
});

export const RUNTIME_GUARDS = new Map<string, RuntimeGuard>([
  ["chatFollowUp", contentScriptOnly(ChatFollowUpRequestSchema)],
  ["chatgptAuthState", extensionPageOnly(ChatGptAuthStateRequestSchema)],
  ["chatgptSignIn", extensionPageOnly(ChatGptSignInRequestSchema)],
  ["chatgptSignOut", extensionPageOnly(ChatGptSignOutRequestSchema)],
  ["clearDebugLogs", extensionPageOnly(ClearDebugLogsRequestSchema)],
  ["downloadDebugLogs", extensionPageOnly(DownloadDebugLogsRequestSchema)],
  ["downloadImage", contentScriptOnly(DownloadImageRequestSchema)],
  ["exportSettings", extensionPageOnly(ExportSettingsRequestSchema)],
  ["getDebugLogStats", extensionPageOnly(GetDebugLogStatsRequestSchema)],
  ["getDebugLogs", extensionPageOnly(GetDebugLogsRequestSchema)],
  ["importSettings", extensionPageOnly(ImportSettingsRequestSchema)],
  ["openPopupPane", contentScriptOnly(OpenPopupPaneRequestSchema)],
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
    return Result.fail(t("background.runtime.unknownAction"));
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
