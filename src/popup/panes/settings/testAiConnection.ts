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

type ConnectionResultHandlers = {
  isCurrent: () => boolean;
  onMismatch: () => void;
  onSuccess: () => void;
};

export async function testAiConnection(
  { runtime, notify }: PopupPaneBaseProps,
  provider: AiProvider,
  token?: string,
  handlers?: ConnectionResultHandlers
): Promise<void> {
  const { label } = PROVIDER_CONFIGS[provider];
  const response = await runtime.sendMessageToBackground<
    TestAiTokenRequest,
    unknown
  >({
    action: "testAiToken",
    provider,
    ...(token && isApiKeyProvider(provider) ? { token } : {}),
  });
  if (handlers && !handlers.isCurrent()) {
    return;
  }
  let result: TestAiTokenResponse = Result.fail(
    t("settings.errors.invalidBackgroundResponse")
  );
  if (Result.isFailure(response)) {
    result = response;
  } else if (isTestAiTokenResponse(response.value)) {
    result = response.value;
  }
  if (Result.isFailure(result)) {
    const mismatch = result.error === AI_TOKEN_PROVIDER_CHANGED;
    if (mismatch && handlers) {
      handlers.onMismatch();
      return;
    }
    notify.error({
      description: mismatch
        ? t("settings.errors.providerChanged")
        : result.error,
      title: t("settings.errors.tokenTestFailed", { provider: label }),
    });
    return;
  }
  handlers?.onSuccess();
  notify.success(t("settings.success.tokenOk", { provider: label }));
}
