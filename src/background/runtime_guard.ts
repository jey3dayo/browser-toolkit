import { Result } from "@praha/byethrow";
import { type GenericSchema, safeParse } from "valibot";
import {
  isAllowedExtensionPageOrSearchBlocklistSender,
  isAllowedExtensionPageSender,
} from "@/background/runtime_sender";
import { t } from "@/i18n";
import {
  ChatGptSignInRequestSchema,
  GetDebugLogsRequestSchema,
  SearchBlocklistMutateRequestSchema,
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
  ["chatgptSignIn", extensionPageOnly(ChatGptSignInRequestSchema)],
  ["getDebugLogs", extensionPageOnly(GetDebugLogsRequestSchema)],
  [
    "searchBlocklistMutate",
    {
      isAllowedSender: isAllowedExtensionPageOrSearchBlocklistSender,
      schema: SearchBlocklistMutateRequestSchema,
    },
  ],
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
