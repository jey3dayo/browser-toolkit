import { Result } from "@praha/byethrow";
import { useMemo, useState } from "react";
import type { AiErrorKind } from "@/ai/error-kind";
import type { SummarizeEventSuccessPayload } from "@/background/types";
import { t } from "@/i18n";
import type { PaneNavigator } from "@/popup/panes";
import type { PopupRuntime, SummaryTarget } from "@/popup/runtime";
import { sendBackgroundResponse } from "@/popup/utils/background_result";
import { createErrorReporter } from "@/popup/utils/error_reporter";
import { coerceSummarySourceLabel } from "@/popup/utils/summary_source_label";
import { useSummaryTargetRun } from "@/popup/utils/useSummaryTargetRun";
import {
  isLegacySummarizeEventFailure,
  isSummarizeEventResponse,
} from "@/schemas/context-action-response";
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
  runCalendar: (trigger: HTMLElement) => Promise<void>;
  busy: boolean;
  progressStartedAt: number | undefined;
  statusMessage: string;
  copyOutput: () => Promise<void>;
  openCalendar: () => void;
  downloadIcs: () => void;
} {
  const { runtime, notify, navigate, targets, hasGoogle, hasIcs } = params;
  const [output, setOutput] = useState<OutputState>({ status: "idle" });
  const { busy, confirmation, progressStartedAt, run, statusMessage } =
    useSummaryTargetRun(
      { navigate, notify, runtime },
      t("popup.summaryTarget.confirmCalendarPageDescription"),
      t("calendarPane.running")
    );

  const outputTitle =
    output.status === "idle"
      ? t("calendarPane.outputTitle")
      : t("calendarPane.eventOutputTitle");
  const outputText = output.status === "ready" ? output.text : "";
  const canCopyOutput = Boolean(outputText.trim());
  const calendarUrl =
    output.status === "ready" ? output.calendarUrl : undefined;
  const canOpenCalendar = hasGoogle && Boolean(calendarUrl);
  const calendarUrlMessage =
    !busy && hasGoogle && output.status === "ready" && !calendarUrl
      ? t("calendarPane.errors.googleCalendarUrlFailed")
      : "";
  const canDownloadIcs = output.status === "ready" && hasIcs;

  const outputValue = useMemo(() => {
    switch (output.status) {
      case "ready":
        return output.text;
      case "error":
        return output.message;
      default:
        return "";
    }
  }, [output]);

  const baseReportError = createErrorReporter({ navigate, notify });
  const reportError = (message: string, errorKind?: AiErrorKind): void => {
    baseReportError(message, errorKind);
    setOutput({ message, status: "error" });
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
  ): Promise<SummarizeEventSuccessPayload | null> => {
    const transport = await sendBackgroundResponse({
      message: { action: "summarizeEvent", target },
      runtime,
    });
    if (Result.isFailure(transport)) {
      reportError(transport.error);
      return null;
    }

    const response = transport.value;
    if (isLegacySummarizeEventFailure(response)) {
      reportError(response.error);
      return null;
    }
    if (!isSummarizeEventResponse(response)) {
      reportError(t("popup.actions.invalidBackgroundResponse"));
      return null;
    }
    if (Result.isFailure(response)) {
      reportError(response.error, response.errorKind);
      return null;
    }
    return response.value;
  };

  const sendCalendar = async ({
    target,
  }: {
    target: SummaryTarget;
  }): Promise<void> => {
    setOutput({ status: "running" });
    const payload = await requestEventSummary(target);
    if (!payload) {
      return;
    }

    setOutput({
      calendarUrl: payload.calendarUrl?.trim() || undefined,
      event: payload.event,
      sourceLabel: coerceSummarySourceLabel(target.source),
      status: "ready",
      text: payload.eventText,
    });
    notify.success(t("calendarPane.success.completed"));
  };

  const runCalendar = async (trigger: HTMLElement): Promise<void> => {
    if (ensureTargetsSelected()) {
      await run({ send: sendCalendar, trigger });
    }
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
    if (calendarUrl) {
      runtime.openUrl(calendarUrl);
    }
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
    busy,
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
    progressStartedAt,
    runCalendar,
    statusMessage: statusMessage || calendarUrlMessage,
  };
}
