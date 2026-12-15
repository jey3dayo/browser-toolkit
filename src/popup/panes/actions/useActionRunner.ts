import { Result } from "@praha/byethrow";
import { useState } from "react";
import type { AiErrorKind } from "@/ai/error-kind";
import type { ContextAction } from "@/context_actions";
import { t } from "@/i18n";
import type { PaneNavigator } from "@/popup/panes";
import type {
  PopupRuntime,
  RunContextActionRequest,
  SummaryTarget,
} from "@/popup/runtime";
import { createErrorReporter } from "@/popup/utils/error_reporter";
import { coerceSummarySourceLabel } from "@/popup/utils/summary_source_label";
import { useSummaryTargetRun } from "@/popup/utils/useSummaryTargetRun";
import type { ActionHistoryEntry } from "@/storage/types";
import type { Notifier } from "@/ui/toast";
import { copyReadyOutputText } from "../copyOutputText";
import type { OutputState } from "./types";
import { parseRunContextActionResponseToOutput } from "./types";

async function appendHistory(runtime: PopupRuntime, entry: ActionHistoryEntry) {
  const result = await runtime.storageLocalGet(["actionHistory"]);
  if (Result.isFailure(result)) {
    return result;
  }
  const existing = result.value.actionHistory ?? [];
  return runtime.storageLocalSet({
    actionHistory: [entry, ...existing].slice(0, 20),
  });
}

export function useActionRunner(params: {
  actionsById: Map<string, ContextAction>;
  runtime: PopupRuntime;
  notify: Notifier;
  navigate: PaneNavigator;
}): {
  output: OutputState;
  target: SummaryTarget | null;
  runAction: (actionId: string, trigger: HTMLElement) => Promise<void>;
  copyOutput: () => Promise<void>;
  outputTitle: string;
  outputValue: string;
  canCopyOutput: boolean;
  targetSourceLabel: string;
  confirmation: React.JSX.Element;
  busy: boolean;
  progressStartedAt: number | undefined;
  statusMessage: string;
} {
  const [output, setOutput] = useState<OutputState>({ status: "idle" });
  const [target, setTarget] = useState<SummaryTarget | null>(null);
  const { busy, confirmation, progressStartedAt, run, statusMessage } =
    useSummaryTargetRun(
      params,
      t("popup.summaryTarget.confirmPageDescription"),
      t("actions.output.running")
    );

  const outputTitle =
    output.status === "idle" ? t("actions.output.defaultTitle") : output.title;
  const outputText = output.status === "ready" ? output.text : "";
  const canCopyOutput = Boolean(outputText.trim());
  const targetSourceLabel = target
    ? coerceSummarySourceLabel(target.source)
    : "";
  const outputValue = (() => {
    switch (output.status) {
      case "ready":
        return output.text;
      case "error":
        return output.message;
      default:
        return "";
    }
  })();

  const baseReportError = createErrorReporter({
    navigate: params.navigate,
    notify: params.notify,
  });

  const reportError = (
    title: string,
    message: string,
    errorKind?: AiErrorKind
  ): void => {
    baseReportError(message, errorKind);
    setOutput({ message, status: "error", title });
  };

  const sendAction = async (
    action: ContextAction,
    { tabId, target: summaryTarget }: { tabId: number; target: SummaryTarget }
  ): Promise<void> => {
    setOutput({ status: "running", title: action.title });
    setTarget(null);

    const responseUnknown = await params.runtime.sendMessageToBackground<
      RunContextActionRequest,
      unknown
    >({
      action: "runContextAction",
      actionId: action.id,
      source: "popup",
      tabId,
      target: summaryTarget,
    });
    if (Result.isFailure(responseUnknown)) {
      reportError(action.title, responseUnknown.error);
      return;
    }

    const parsed = parseRunContextActionResponseToOutput({
      actionTitle: action.title,
      responseUnknown: responseUnknown.value,
    });
    if (Result.isFailure(parsed)) {
      reportError(action.title, parsed.error, parsed.errorKind);
      return;
    }

    setOutput(parsed.value);
    params.notify.success(t("actions.success.completed"));

    if (parsed.value.status === "ready") {
      setTarget(summaryTarget);
      const newEntry = {
        actionTitle: action.title,
        createdAt: Date.now(),
        id: crypto.randomUUID(),
        text: parsed.value.text,
      };
      const notifySaveFailure = () =>
        params.notify.error(t("history.errors.saveFailed"));
      appendHistory(params.runtime, newEntry)
        .then((result) => {
          if (Result.isFailure(result)) {
            notifySaveFailure();
          }
        })
        .catch(notifySaveFailure);
    }
  };

  const runAction = async (
    actionId: string,
    trigger: HTMLElement
  ): Promise<void> => {
    const action = params.actionsById.get(actionId);
    if (!action) {
      params.notify.error(t("actions.errors.notFound"));
      return;
    }
    await run({
      send: (resolved) => sendAction(action, resolved),
      trigger,
    });
  };

  const copyOutput = async (): Promise<void> => {
    if (output.status !== "ready") {
      return;
    }
    await copyReadyOutputText(output.text, {
      messages: {
        failed: "notifications.copyFailed",
        success: "notifications.copySuccess",
        unavailable: "clipboard.errors.unavailable",
      },
      notify: params.notify,
    });
  };

  return {
    busy,
    canCopyOutput,
    confirmation,
    copyOutput,
    output,
    outputTitle,
    outputValue,
    progressStartedAt,
    runAction,
    statusMessage,
    target,
    targetSourceLabel,
  };
}
