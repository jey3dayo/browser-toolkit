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
import { fetchSummaryTargetForActiveTab } from "@/popup/utils/summary_target";
import { usePageSummaryConfirmation } from "@/popup/utils/usePageSummaryConfirmation";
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
  runAction: (actionId: string) => Promise<void>;
  copyOutput: () => Promise<void>;
  outputTitle: string;
  outputValue: string;
  canCopyOutput: boolean;
  targetSourceLabel: string;
  confirmation: React.JSX.Element;
} {
  const [output, setOutput] = useState<OutputState>({ status: "idle" });
  const [target, setTarget] = useState<SummaryTarget | null>(null);
  const { confirmPage, confirmation } = usePageSummaryConfirmation();

  const outputTitle =
    output.status === "ready" || output.status === "running"
      ? output.title
      : t("actions.output.defaultTitle");
  const outputText = output.status === "ready" ? output.text : "";
  const canCopyOutput = Boolean(outputText.trim());
  const targetSourceLabel = target
    ? coerceSummarySourceLabel(target.source)
    : "";
  const outputValue = (() => {
    switch (output.status) {
      case "ready":
        return output.text;
      case "running":
        return t("actions.output.running");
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

  const reportError = (message: string): void => {
    baseReportError(message);
    setOutput({ status: "idle" });
  };

  const runAction = async (actionId: string): Promise<void> => {
    if (output.status === "running") {
      return;
    }
    const action = params.actionsById.get(actionId);
    if (!action) {
      params.notify.error(t("actions.errors.notFound"));
      setOutput({ status: "idle" });
      return;
    }

    setOutput({ status: "running", title: action.title });
    const tokenReady = await ensureTokenReady();
    if (!tokenReady) {
      setOutput({ status: "idle" });
      return;
    }

    setTarget(null);

    const resolved = await fetchSummaryTargetForActiveTab({
      confirmPage,
      onError: baseReportError,
      runtime: params.runtime,
    });
    if (!resolved) {
      setOutput({ status: "idle" });
      return;
    }
    const { tabId, target: summaryTarget } = resolved;
    setTarget(summaryTarget);

    const responseUnknown = await params.runtime.sendMessageToBackground<
      RunContextActionRequest,
      unknown
    >({
      action: "runContextAction",
      actionId,
      source: "popup",
      tabId,
      target: summaryTarget,
    });
    if (Result.isFailure(responseUnknown)) {
      reportError(responseUnknown.error);
      return;
    }

    const parsed = parseRunContextActionResponseToOutput({
      actionTitle: action.title,
      responseUnknown: responseUnknown.value,
    });
    if (Result.isFailure(parsed)) {
      reportError(parsed.error);
      return;
    }

    setOutput(parsed.value);
    params.notify.success(t("actions.success.completed"));

    if (parsed.value.status === "ready") {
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
    canCopyOutput,
    confirmation,
    copyOutput,
    output,
    outputTitle,
    outputValue,
    runAction,
    target,
    targetSourceLabel,
  };
}
