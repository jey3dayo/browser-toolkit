import { Result } from "@praha/byethrow";
import { safeParse } from "valibot";
import { runtimeHandlers } from "@/background/runtime_handlers";
import {
  dispatchNotionRuntimeRequest,
  isNotionRuntimeAction,
} from "@/background/runtime_notion_handlers";
import type { RuntimeSendResponse } from "@/background/runtime_types";
import { t } from "@/i18n";
import { NOTION_PROTOCOL_VERSION, NotionRequestSchema } from "@/schemas/notion";
import { isRecord } from "@/utils/guards";

const NOTION_SENDER_PAGES = ["popup.html", "options.html"];

function isAllowedNotionSender(sender: chrome.runtime.MessageSender): boolean {
  if (
    !sender.url ||
    typeof sender.id !== "string" ||
    sender.id !== chrome.runtime.id
  ) {
    return false;
  }
  try {
    const url = new URL(sender.url);
    return NOTION_SENDER_PAGES.some((page) => {
      const allowed = new URL(chrome.runtime.getURL(page));
      return (
        url.protocol === allowed.protocol &&
        url.host === allowed.host &&
        url.pathname === allowed.pathname &&
        !url.username &&
        !url.password
      );
    });
  } catch {
    return false;
  }
}

function hasAction(request: unknown): request is { action: string } {
  return isRecord(request) && typeof request.action === "string";
}

function isRuntimeAction(
  action: string
): action is keyof typeof runtimeHandlers {
  return Object.hasOwn(runtimeHandlers, action);
}

export function registerRuntimeMessageHandlers(): void {
  chrome.runtime.onMessage.addListener(
    (
      request: unknown,
      sender: chrome.runtime.MessageSender,
      sendResponse: RuntimeSendResponse
    ) => {
      if (!hasAction(request)) {
        sendResponse(Result.fail(t("background.runtime.unknownAction")));
        return false;
      }
      if (isNotionRuntimeAction(request.action)) {
        if (!isAllowedNotionSender(sender)) {
          sendResponse(Result.fail({ kind: "forbidden" }));
          return false;
        }
        if (
          (request.action === "notionMutateForm" ||
            request.action === "notionCreatePage") &&
          (!("version" in request) ||
            request.version !== NOTION_PROTOCOL_VERSION)
        ) {
          sendResponse(Result.fail({ kind: "stale-form" }));
          return false;
        }
        const parsed = safeParse(NotionRequestSchema, request);
        if (!parsed.success) {
          sendResponse(Result.fail({ kind: "invalid-request" }));
          return false;
        }
        return dispatchNotionRuntimeRequest(parsed.output, sendResponse);
      }
      if (!isRuntimeAction(request.action)) {
        sendResponse(Result.fail(t("background.runtime.unknownAction")));
        return false;
      }
      const handler = runtimeHandlers[request.action];
      return handler(request as never, sendResponse);
    }
  );
}
