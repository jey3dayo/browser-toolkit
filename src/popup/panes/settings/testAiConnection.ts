import { Result } from "@praha/byethrow";
import { t } from "@/i18n";
import type {
  PopupRuntime,
  TestAiTokenRequest,
  TestAiTokenResponse,
} from "@/popup/runtime";
import { type AiProvider, isApiKeyProvider } from "@/schemas/provider";
import { isTestAiTokenResponse } from "@/schemas/test-ai-token-response";

export async function requestAiConnection(
  runtime: PopupRuntime,
  provider: AiProvider,
  token?: string
): Promise<TestAiTokenResponse> {
  const response = await runtime.sendMessageToBackground<
    TestAiTokenRequest,
    unknown
  >({
    action: "testAiToken",
    provider,
    ...(token && isApiKeyProvider(provider) ? { token } : {}),
  });
  return Result.pipe(
    response,
    Result.andThen((value) =>
      isTestAiTokenResponse(value)
        ? value
        : Result.fail(t("settings.errors.invalidBackgroundResponse"))
    )
  );
}
