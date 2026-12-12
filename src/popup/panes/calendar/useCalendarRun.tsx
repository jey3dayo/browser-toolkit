import { Result } from "@praha/byethrow";
import { useCallback, useMemo, useState } from "react";
import type { SummarizeEventSuccessPayload } from "@/background/types";
import { Button } from "@/components/shared/Button";
import { t } from "@/i18n";
import type { PaneNavigator } from "@/popup/panes";
import type { PopupRuntime, SummaryTarget } from "@/popup/runtime";
import {
  ensureOpenAiTokenConfigured,
  type NotificationOptions,
} from "@/popup/token_guard";
import { sendBackgroundResult } from "@/popup/utils/background_result";
import { coerceSummarySourceLabel } from "@/popup/utils/summary_source_label";
import { fetchSummaryTargetForActiveTab } from "@/popup/utils/summary_target";
import { usePageSummaryConfirmation } from "@/popup/utils/usePageSummaryConfirmation";
import type { CalendarRegistrationTarget } from "@/shared_types";
import type { Notifier } from "@/ui/toast";
import { buildIcs, sanitizeFileName } from "@/utils/ics";
import { copyReadyOutputText } from "../copyOutputText";
import type { OutputState } from "./types";

export function useCalendarRun(params: {
  runtime: PopupRuntime;
  notify: Notifier;
  navigate: PaneNavigator;
  targets: CalendarRegistrationTarget[];
  hasGoogle: boolean;
  hasIcs: boolean;
}): {
  output: OutputState;
  outputTitle: string;
  outputValue: string;
  canCopyOutput: boolean;
  canOpenCalendar: boolean;
  canDownloadIcs: boolean;
  confirmation: React.JSX.Element;
  runCalendar: () => Promise<void>;
  copyOutput: () => Promise<void>;
  openCalendar: () => void;
  downloadIcs: () => void;
} {
  const { runtime, notify, navigate, targets, hasGoogle, hasIcs } = params;
  const [output, setOutput] = useState<OutputState>({ status: "idle" });
  const { confirmPage, confirmation } = usePageSummaryConfirmation();

  const outputTitle =
    output.status === "ready" || output.status === "running"
      ? t("calendarPane.eventOutputTitle")
      : t("calendarPane.outputTitle");
  const outputText = output.status === "ready" ? output.text : "";
  const canCopyOutput = Boolean(outputText.trim());
  const canOpenCalendar =
    output.status === "ready" &&
    hasGoogle &&
    Boolean(output.calendarUrl?.trim());
  const canDownloadIcs = output.status === "ready" && hasIcs;

  const outputValue = useMemo(() => {
    switch (output.status) {
      case "ready":
        return output.text;
      case "running":
        return t("calendarPane.running");
      case "error":
        return output.message;
      default:
        return "";
    }
  }, [output]);

  const ensureTokenReady = async (): Promise<boolean> => {
    const tokenConfigured = await ensureOpenAiTokenConfigured({
      navigate,
      showNotification: (messageOrOptions, type) => {
        if (typeof messageOrOptions === "string") {
          const message: string = messageOrOptions;
          if (type === "error") {
            notify.error(message);
            return;
          }
          notify.info(message);
          return;
        }

        const options: NotificationOptions = messageOrOptions;
        if (type === "error") {
          notify.error({
            description: options.action ? (
              <Button
                onClick={options.action.onClick}
                type="button"
                variant="toastActionLink"
              >
                {options.action.label}
              </Button>
            ) : undefined,
            title: options.message,
          });
          return;
        }
        notify.info(options.message);
      },
      storageLocalGet: (keys) => runtime.storageLocalGet(keys),
    });

    return !Result.isFailure(tokenConfigured);
  };

  const handleOpenSettingsClick = useCallback(() => {
    navigate("pane-settings", { focus: "token" });
  }, [navigate]);

  const reportError = (message: string): void => {
    if (
      message.includes("Token") ||
      message.includes("トークン") ||
      message.includes("未設定") ||
      message.includes("API Key")
    ) {
      notify.error({
        description: (
          <Button
            onClick={handleOpenSettingsClick}
            type="button"
            variant="toastActionLink"
          >
            {t("calendarPane.openSettings")}
          </Button>
        ),
        title: message,
      });
    } else {
      notify.error(message);
    }
    setOutput({ status: "idle" });
  };

  const ensureTargetsSelected = (): boolean => {
    if (targets.length === 0) {
      notify.error(t("calendarPane.errors.targetRequired"));
      return false;
    }
    return true;
  };

  const requestEventSummary = async (
    target: SummaryTarget
  ): Promise<SummarizeEventSuccessPayload | null> =>
    await sendBackgroundResult({
      message: { action: "summarizeEvent", target },
      onError: reportError,
      runtime,
    });

  const runCalendar = async (): Promise<void> => {
    if (output.status === "running" || !ensureTargetsSelected()) {
      return;
    }

    setOutput({ status: "running" });
    const tokenReady = await ensureTokenReady();
    if (!tokenReady) {
      setOutput({ status: "idle" });
      return;
    }

    const resolved = await fetchSummaryTargetForActiveTab({
      confirmPage,
      onError: (message) => notify.error(message),
      runtime,
    });
    if (!resolved) {
      setOutput({ status: "idle" });
      return;
    }

    const { target } = resolved;
    const payload = await requestEventSummary(target);
    if (!payload) {
      return;
    }

    const calendarUrl = hasGoogle
      ? payload.calendarUrl?.trim() || undefined
      : undefined;
    if (hasGoogle && !calendarUrl) {
      notify.error(
        payload.calendarError ??
          t("calendarPane.errors.googleCalendarUrlFailed")
      );
    }

    setOutput({
      calendarUrl,
      event: payload.event,
      sourceLabel: coerceSummarySourceLabel(target.source),
      status: "ready",
      text: payload.eventText,
    });
    notify.success(t("calendarPane.success.completed"));
  };

  const copyOutput = async (): Promise<void> => {
    if (output.status !== "ready") {
      return;
    }
    await copyReadyOutputText(output.text, {
      messages: {
        failed: "calendarPane.errors.copyFailed",
        success: "calendarPane.success.copied",
        unavailable: "calendarPane.errors.clipboardUnavailable",
      },
      notify,
    });
  };

  const openCalendar = (): void => {
    if (output.status !== "ready") {
      return;
    }
    const calendarUrl = output.calendarUrl?.trim() ?? "";
    if (!calendarUrl) {
      notify.error(t("calendarPane.errors.calendarUrlMissing"));
      return;
    }
    runtime.openUrl(calendarUrl);
  };

  const downloadIcs = (): void => {
    if (output.status !== "ready") {
      return;
    }
    const { event } = output;
    const ics = buildIcs(event);
    if (!ics) {
      notify.error(t("calendarPane.errors.icsGenerationFailed"));
      return;
    }

    try {
      const blob = new Blob([ics], { type: "text/calendar;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `${sanitizeFileName(event.title || "event")}.ics`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      notify.success(t("calendarPane.success.downloaded"));
    } catch {
      notify.error(t("calendarPane.errors.icsDownloadFailed"));
    }
  };

  return {
    canCopyOutput,
    canDownloadIcs,
    canOpenCalendar,
    confirmation,
    copyOutput,
    downloadIcs,
    openCalendar,
    output,
    outputTitle,
    outputValue,
    runCalendar,
  };
}
