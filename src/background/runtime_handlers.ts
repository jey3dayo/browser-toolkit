import { Result } from "@praha/byethrow";
import { executeContextAction } from "@/background/action_executor";
import { chatFollowUpWithAi, testAiToken } from "@/background/ai_requests";
import { extractCalendarArtifacts } from "@/background/calendar_extraction";
import { loadContextActions } from "@/background/context_menu_storage";
import { sendMessageToTab } from "@/background/messaging";
import { chatGptRuntimeHandlers } from "@/background/runtime_chatgpt_handlers";
import { debugRuntimeHandlers } from "@/background/runtime_debug_handlers";
import { searchBlocklistRuntimeHandlers } from "@/background/runtime_search_blocklist_handlers";
import { settingsTransferRuntimeHandlers } from "@/background/runtime_settings_transfer_handlers";
import type {
  ChatFollowUpRequest,
  DownloadImageRequest,
  OpenPopupPaneRequest,
  RuntimeSendResponse,
  SummarizeEventRequest,
  TestAiTokenRequest,
} from "@/background/runtime_types";
import type {
  BackgroundRequest,
  ContentScriptMessage,
  RunContextActionSuccessPayload,
  SummarizeEventResponse,
  SummaryTarget,
} from "@/background/types";
import { t } from "@/i18n";
import { validateTwimgMediaUrl } from "@/image-zoom/download-url";
import { coercePaneId, getPaneSurfacePage } from "@/popup/panes";
import { AI_TOKEN_PROVIDER_CHANGED } from "@/schemas/test-ai-token-response";
import { debugLog } from "@/utils/debug_log";
import { showErrorNotification } from "@/utils/notifications";

async function handleSummarizeEventInMessage(
  target: SummaryTarget,
  sendResponse: (response: SummarizeEventResponse) => void
): Promise<void> {
  const result = await extractCalendarArtifacts({
    target,
    targets: ["google"],
  });
  if (Result.isFailure(result)) {
    sendResponse(result);
    return;
  }

  const { event, eventText, calendarUrl, errors } = result.value;
  const calendarError = calendarUrl ? undefined : errors[0];
  sendResponse(
    Result.succeed({
      calendarError,
      calendarUrl,
      event,
      eventText,
    })
  );
}

function handleRunContextActionRequest(
  request: BackgroundRequest,
  sendResponse: RuntimeSendResponse
): boolean {
  (async () => {
    try {
      if (request.source !== "contextMenu" && !request.target) {
        sendResponse(Result.fail(t("popup.summaryTarget.activeTabMissing")));
        return;
      }
      const target =
        request.target ??
        (await sendMessageToTab<ContentScriptMessage, SummaryTarget>(
          request.tabId,
          { action: "getSummaryTargetText" }
        ));

      const actions = await loadContextActions();
      const action = actions.find((item) => item.id === request.actionId);
      if (!action) {
        sendResponse(Result.fail(t("background.runtime.actionMissing")));
        return;
      }

      const result = await executeContextAction({ action, target });
      if (Result.isFailure(result)) {
        if (action.kind === "event" && request.source === "contextMenu") {
          const tokenHint = t("background.runtime.tokenHint");
          await showErrorNotification({
            errorMessage: result.error,
            hint: tokenHint,
            title: t("background.runtime.actionFailedTitle", {
              title: action.title,
            }),
          });

          await sendMessageToTab(request.tabId, {
            action: "showActionOverlay",
            errorKind: result.errorKind,
            mode: "event",
            primary: result.error,
            secondary: tokenHint,
            source: target.source,
            status: "error",
            title: action.title,
          }).catch(() => {});
        }
        sendResponse(result);
        return;
      }

      const output = result.value;
      const payload: RunContextActionSuccessPayload =
        output.kind === "event"
          ? {
              eventText: output.text,
              resultType: "event",
              source: output.source,
            }
          : { resultType: "text", source: output.source, text: output.text };
      sendResponse(Result.succeed(payload));
    } catch (error) {
      await debugLog(
        "handleRunContextActionRequest",
        "Failed to run context action",
        { error, request },
        "error"
      );
      sendResponse(
        Result.fail(
          error instanceof Error
            ? error.message
            : t("background.runtime.actionFailed")
        )
      );
    }
  })();
  return true;
}

function handleTestAiTokenRequest(
  request: TestAiTokenRequest,
  sendResponse: RuntimeSendResponse
): boolean {
  (async () => {
    try {
      const provider =
        request.action === "testAiToken" ? request.provider : "openai";
      const result = await testAiToken(provider, request.token);
      if (Result.isFailure(result)) {
        const error =
          request.action === "testOpenAiToken" &&
          result.error === AI_TOKEN_PROVIDER_CHANGED
            ? t("settings.errors.providerChanged")
            : result.error;
        sendResponse(Result.fail(error));
        return;
      }
      sendResponse(Result.succeed({}));
    } catch (error) {
      await debugLog(
        "handleTestAiTokenRequest",
        "Failed to test AI token",
        {
          action: request.action,
          error,
          hasToken: typeof request.token === "string",
        },
        "error"
      );
      sendResponse(
        Result.fail(
          error instanceof Error
            ? error.message
            : t("background.runtime.tokenTestFailed")
        )
      );
    }
  })();
  return true;
}

function handleSummarizeEventRequest(
  request: SummarizeEventRequest,
  sendResponse: RuntimeSendResponse
): boolean {
  handleSummarizeEventInMessage(request.target, sendResponse).catch(
    async (error) => {
      await debugLog(
        "handleSummarizeEventRequest",
        "Failed to summarize event",
        { error, request },
        "error"
      );
      sendResponse({
        error:
          error instanceof Error
            ? error.message
            : t("background.runtime.eventSummaryFailed"),
        ok: false,
      });
    }
  );
  return true;
}

function handleOpenPopupPaneRequest(
  request: OpenPopupPaneRequest,
  sendResponse: RuntimeSendResponse
): boolean {
  const paneId = coercePaneId(request.paneId);
  chrome.tabs
    .create({
      url: chrome.runtime.getURL(`${getPaneSurfacePage(paneId)}#${paneId}`),
    })
    .then(() => {
      sendResponse({ ok: true });
    })
    .catch(() => {
      sendResponse({
        error: t("background.runtime.openSettingsFailed"),
        ok: false,
      });
    });
  return true;
}

function handleChatFollowUpRequest(
  request: ChatFollowUpRequest,
  sendResponse: RuntimeSendResponse
): boolean {
  (async () => {
    try {
      const result = await chatFollowUpWithAi(
        request.messages,
        request.context
      );
      if (Result.isFailure(result)) {
        sendResponse(Result.fail(result.error));
        return;
      }
      sendResponse(Result.succeed({ text: result.value }));
    } catch (error) {
      await debugLog(
        "handleChatFollowUpRequest",
        "Failed to chat follow up",
        { error, request },
        "error"
      );
      sendResponse(
        Result.fail(
          error instanceof Error
            ? error.message
            : t("background.runtime.chatFailed")
        )
      );
    }
  })();
  return true;
}

function handleDownloadImageRequest(
  request: DownloadImageRequest,
  sendResponse: RuntimeSendResponse
): boolean {
  (async () => {
    const validated = validateTwimgMediaUrl(request.url);
    if (Result.isFailure(validated)) {
      sendResponse(validated);
      return;
    }

    try {
      await chrome.downloads.download({
        filename: validated.value.filename,
        url: validated.value.originalUrl,
      });
      sendResponse(Result.succeed({}));
    } catch (error) {
      await debugLog(
        "handleDownloadImageRequest",
        "Failed to download image",
        { error, request },
        "error"
      );
      sendResponse(
        Result.fail(
          error instanceof Error
            ? error.message
            : t("imageZoom.errors.downloadFailed")
        )
      );
    }
  })();
  return true;
}

export const runtimeHandlers = {
  chatFollowUp: handleChatFollowUpRequest,
  downloadImage: handleDownloadImageRequest,
  openPopupPane: handleOpenPopupPaneRequest,
  runContextAction: handleRunContextActionRequest,
  summarizeEvent: handleSummarizeEventRequest,
  testAiToken: handleTestAiTokenRequest,
  testOpenAiToken: handleTestAiTokenRequest,
  ...chatGptRuntimeHandlers,
  ...searchBlocklistRuntimeHandlers,
  ...debugRuntimeHandlers,
  ...settingsTransferRuntimeHandlers,
} as const;
