import { Result } from "@praha/byethrow";
import { t } from "@/i18n";
import type { PopupPaneBaseProps } from "@/popup/panes/types";
import type { TestAiTokenRequest, TestAiTokenResponse } from "@/popup/runtime";
import {
  type AiProvider,
  isApiKeyProvider,
  PROVIDER_CONFIGS,
} from "@/schemas/provider";
import {
  AI_TOKEN_PROVIDER_CHANGED,
  isTestAiTokenResponse,
} from "@/schemas/test-ai-token-response";

export async function requestAiConnection(
  runtime: PopupPaneBaseProps["runtime"],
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
  if (Result.isFailure(response)) {
    return response;
  }
  if (isTestAiTokenResponse(response.value)) {
    return response.value;
  }
  return Result.fail(t("settings.errors.invalidBackgroundResponse"));
}

export async function testAiConnection(
  { runtime, notify }: PopupPaneBaseProps,
  provider: AiProvider
): Promise<void> {
  const result = await requestAiConnection(runtime, provider);
  const { label } = PROVIDER_CONFIGS[provider];
  if (Result.isFailure(result)) {
    const mismatch = result.error === AI_TOKEN_PROVIDER_CHANGED;
    notify.error({
      description: mismatch
        ? t("settings.errors.providerChanged")
        : result.error,
      title: t("settings.errors.tokenTestFailed", { provider: label }),
    });
    return;
  }
  notify.success(t("settings.success.tokenOk", { provider: label }));
}
