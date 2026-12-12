import { Result } from "@praha/byethrow";
import React, { useState } from "react";
import { Button } from "@/components/shared/Button";
import type { ContextAction } from "@/context_actions";
import { t } from "@/i18n";
import type { PaneNavigator } from "@/popup/panes";
import type {
  PopupRuntime,
  RunContextActionRequest,
  SummaryTarget,
} from "@/popup/runtime";
import {
  ensureOpenAiTokenConfigured,
  type NotificationOptions,
} from "@/popup/token_guard";
import { createErrorReporter } from "@/popup/utils/error_reporter";
import { coerceSummarySourceLabel } from "@/popup/utils/summary_source_label";
import { useSummaryTargetRun } from "@/popup/utils/useSummaryTargetRun";
import type { Notifier } from "@/ui/toast";
import { debugLog } from "@/utils/debug_log";
import { copyReadyOutputText } from "../copyOutputText";
import type { OutputState } from "./types";
import { parseRunContextActionResponseToOutput } from "./types";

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
      params.runtime,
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

  const ensureTokenReady = async (): Promise<boolean> => {
    const tokenConfigured = await ensureOpenAiTokenConfigured({
      navigate: params.navigate,
      showNotification: (messageOrOptions, type) => {
        if (typeof messageOrOptions === "string") {
          const message: string = messageOrOptions;
          if (type === "error") {
            params.notify.error(message);
            return;
          }
          params.notify.info(message);
          return;
        }

        const options: NotificationOptions = messageOrOptions;
        if (type === "error") {
          params.notify.error({
            description: options.action
              ? React.createElement(
                  Button,
                  {
                    onClick: options.action.onClick,
                    type: "button",
                    variant: "toastActionLink",
                  },
                  options.action.label
                )
              : undefined,
            title: options.message,
          });
          return;
        }
        params.notify.info(options.message);
      },
      storageLocalGet: (keys) => params.runtime.storageLocalGet(keys),
    });

    return !Result.isFailure(tokenConfigured);
  };

  const baseReportError = createErrorReporter({
    navigate: params.navigate,
    notify: params.notify,
  });

  const reportError = (title: string, message: string): void => {
    baseReportError(message);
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
      reportError(action.title, parsed.error);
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
      params.runtime
        .storageLocalGet(["actionHistory"])
        .then((result) => {
          const existing = Result.isSuccess(result)
            ? (result.value.actionHistory ?? [])
            : [];
          const updated = [newEntry, ...existing].slice(0, 20);
          return params.runtime.storageLocalSet({ actionHistory: updated });
        })
        .catch(async (error) => {
          try {
            await debugLog(
              "useActionRunner.runAction",
              "Failed to save action history",
              { error },
              "error"
            );
          } catch {}
        });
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
      prepare: ensureTokenReady,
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
