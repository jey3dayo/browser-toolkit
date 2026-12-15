import { Result } from "@praha/byethrow";
import { t } from "@/i18n";
import {
  canUseChromeAction,
  clearActionBadgeForTab,
} from "@/popup/chrome-action-utils";
import type { createPopupRuntime } from "@/popup/runtime";
import type { CopyTitleLinkFailure } from "@/storage/types";
import { coerceLinkFormat, type LinkFormat } from "@/utils/link_format";

export function coerceCopyTitleLinkFailure(
  value: unknown
): Result.Result<CopyTitleLinkFailure, "invalid"> {
  if (typeof value !== "object" || value === null) {
    return Result.fail("invalid");
  }
  const v = value as Record<string, unknown>;
  if (typeof v.occurredAt !== "number") {
    return Result.fail("invalid");
  }
  if (typeof v.tabId !== "number") {
    return Result.fail("invalid");
  }
  if (typeof v.pageTitle !== "string") {
    return Result.fail("invalid");
  }
  if (typeof v.pageUrl !== "string") {
    return Result.fail("invalid");
  }
  if (typeof v.text !== "string") {
    return Result.fail("invalid");
  }
  if (typeof v.error !== "string") {
    return Result.fail("invalid");
  }
  const format = coerceLinkFormat(v.format);
  return Result.succeed({
    error: v.error as string,
    occurredAt: v.occurredAt as number,
    pageTitle: v.pageTitle as string,
    pageUrl: v.pageUrl as string,
    tabId: v.tabId as number,
    text: v.text as string,
    ...(format ? { format } : {}),
  });
}

export type LoadCopyTitleLinkFailureError =
  | "none"
  | "storage-error"
  | "invalid";

function resolveStoredCopyTitleLinkFailure(
  stored: unknown
): Result.Result<CopyTitleLinkFailure, LoadCopyTitleLinkFailureError> {
  if (typeof stored === "undefined") {
    return Result.fail("none" as const);
  }
  return Result.pipe(
    coerceCopyTitleLinkFailure(stored),
    Result.mapError(() => "invalid" as const)
  );
}

export async function loadCopyTitleLinkFailure(runtime: {
  storageLocalGet: ReturnType<typeof createPopupRuntime>["storageLocalGet"];
}): Promise<
  Result.Result<CopyTitleLinkFailure, LoadCopyTitleLinkFailureError>
> {
  const loaded = await runtime.storageLocalGet(["lastCopyTitleLinkFailure"]);
  if (Result.isFailure(loaded)) {
    return Result.fail("storage-error" as const);
  }

  return resolveStoredCopyTitleLinkFailure(
    loaded.value.lastCopyTitleLinkFailure
  );
}

export type CopyTitleLinkRecovery = {
  format: LinkFormat;
  link: { title: string; url: string };
  message: string;
};

export async function takeCopyTitleLinkRecovery(
  runtime: ReturnType<typeof createPopupRuntime>
): Promise<CopyTitleLinkRecovery | null> {
  const MAX_AGE_MS = 2 * 60 * 1000;

  const failureLoaded = await loadCopyTitleLinkFailure(runtime);
  if (Result.isFailure(failureLoaded)) {
    if (failureLoaded.error === "invalid") {
      await runtime.storageLocalRemove("lastCopyTitleLinkFailure");
    }
    return null;
  }

  const failure = failureLoaded.value;
  const actionAvailable = canUseChromeAction(runtime);

  const clearFailure = async (): Promise<void> => {
    await runtime.storageLocalRemove("lastCopyTitleLinkFailure");
    if (actionAvailable) {
      clearActionBadgeForTab(failure.tabId);
    }
  };
  if (Date.now() - failure.occurredAt > MAX_AGE_MS) {
    await clearFailure();
    return null;
  }

  const activeTab = await runtime.getActiveTab();
  if (Result.isFailure(activeTab)) {
    return null;
  }
  const tab = activeTab.value;
  if (tab?.id !== failure.tabId) {
    return null;
  }

  await clearFailure();
  if (tab.url !== failure.pageUrl || tab.pendingUrl) {
    return null;
  }

  return {
    format: failure.format ?? "text",
    link: {
      title: failure.pageTitle,
      url: failure.pageUrl,
    },
    message: [
      t("popup.copyTitleLinkRecovery.failed"),
      failure.pageTitle
        ? t("popup.copyTitleLinkRecovery.title", { title: failure.pageTitle })
        : null,
      failure.pageUrl
        ? t("popup.copyTitleLinkRecovery.url", { url: failure.pageUrl })
        : null,
      "",
      t("popup.copyTitleLinkRecovery.hint"),
    ]
      .filter(Boolean)
      .join("\n"),
  };
}
