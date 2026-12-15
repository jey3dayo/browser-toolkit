import React from "react";
import { type AiErrorKind, isAiTokenMissing } from "@/ai/error-kind";
import { Button } from "@/components/shared/Button";
import { t } from "@/i18n";
import type { PaneNavigator } from "@/popup/panes";
import type { Notifier } from "@/ui/toast";

export type ErrorReporterOptions = {
  notify: Notifier;
  navigate?: PaneNavigator;
};

function reportError(
  message: string,
  errorKind: AiErrorKind | undefined,
  options: ErrorReporterOptions
): void {
  const { notify, navigate } = options;

  if (isAiTokenMissing(errorKind) && navigate) {
    notify.error({
      description: React.createElement(
        Button,
        {
          onClick: () => {
            navigate("pane-settings", { focus: "token" });
          },
          type: "button",
          variant: "toastActionLink",
        },
        t("popup.tokenGuard.openSettings")
      ),
      title: message,
    });
  } else {
    notify.error(message);
  }
}

export function createErrorReporter(
  options: ErrorReporterOptions
): (message: string, errorKind?: AiErrorKind) => void {
  return (message, errorKind) => reportError(message, errorKind, options);
}
