import { Result } from "@praha/byethrow";
import { t } from "@/i18n";
import type { PopupPaneBaseProps } from "@/popup/panes/types";
import type { TestAiTokenRequest, TestAiTokenResponse } from "@/popup/runtime";
import { type AiProvider, PROVIDER_CONFIGS } from "@/schemas/provider";
import { isTestAiTokenResponse } from "@/schemas/test-ai-token-response";

export async function testAiConnection(
  { runtime, notify }: PopupPaneBaseProps,
  provider: AiProvider,
  token?: string
): Promise<void> {
  const { label } = PROVIDER_CONFIGS[provider];
  const response = await runtime.sendMessageToBackground<
    TestAiTokenRequest,
    unknown
  >({
    action: "testAiToken",
    provider,
    ...(token ? { token } : {}),
  });
  let result: TestAiTokenResponse = Result.fail(
    t("settings.errors.invalidBackgroundResponse")
  );
  if (Result.isFailure(response)) {
    result = response;
  } else if (isTestAiTokenResponse(response.value)) {
    result = response.value;
  }
  if (Result.isFailure(result)) {
    notify.error({
      description: result.error,
      title: t("settings.errors.tokenTestFailed", { provider: label }),
    });
    return;
  }
  notify.success(t("settings.success.tokenOk", { provider: label }));
}
