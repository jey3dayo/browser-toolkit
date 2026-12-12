import { useRef, useState } from "react";
import { t } from "@/i18n";
import type { PopupRuntime, SummaryTarget } from "@/popup/runtime";
import { runWithSummaryTarget } from "@/popup/utils/summary_target";
import { usePageSummaryConfirmation } from "@/popup/utils/usePageSummaryConfirmation";

const RECHECK_STATUS_DELAY_MS = 300;
const PROGRESS_DELAY_MS = 2000;

type RunStatus = "idle" | "checking" | "confirming" | "rechecking" | "sending";

export function useSummaryTargetRun(
  runtime: PopupRuntime,
  description: string,
  sendingLabel: string
) {
  const [status, setStatus] = useState<RunStatus>("idle");
  const [error, setError] = useState("");
  const [slowRecheck, setSlowRecheck] = useState(false);
  const [progressStartedAt, setProgressStartedAt] = useState<number>();
  const inFlight = useRef<boolean>(false);
  const { confirmation, confirmPage } = usePageSummaryConfirmation(description);
  const statusMessage = {
    checking: t("popup.summaryTarget.checking"),
    confirming: "",
    idle: error,
    rechecking: slowRecheck ? t("popup.summaryTarget.rechecking") : "",
    sending: sendingLabel,
  }[status];

  async function run(params: {
    trigger: HTMLElement;
    prepare: () => Promise<boolean>;
    send: (resolved: { tabId: number; target: SummaryTarget }) => Promise<void>;
  }): Promise<void> {
    if (inFlight.current) {
      return;
    }
    inFlight.current = true;
    setError("");
    setSlowRecheck(false);
    setStatus("checking");
    let recheckTimer: number | undefined;
    let progressTimer: number | undefined;
    let recheckStartedAt: number | undefined;
    const clearTimers = () => {
      window.clearTimeout(recheckTimer);
      window.clearTimeout(progressTimer);
    };
    const scheduleProgress = (startedAt = performance.now()) => {
      progressTimer = window.setTimeout(
        () => setProgressStartedAt(startedAt),
        PROGRESS_DELAY_MS
      );
    };
    try {
      scheduleProgress();
      if (!(await params.prepare())) {
        return;
      }
      await runWithSummaryTarget({
        confirmPage: (url) => {
          clearTimers();
          setProgressStartedAt(undefined);
          setStatus("confirming");
          return confirmPage(url, params.trigger);
        },
        onError: setError,
        onRecheck: () => {
          clearTimers();
          setProgressStartedAt(undefined);
          setStatus("rechecking");
          recheckStartedAt = performance.now();
          recheckTimer = window.setTimeout(
            () => setSlowRecheck(true),
            RECHECK_STATUS_DELAY_MS
          );
          scheduleProgress(recheckStartedAt);
        },
        runtime,
        send: (resolved) => {
          clearTimers();
          setProgressStartedAt(recheckStartedAt ?? performance.now());
          setStatus("sending");
          return params.send(resolved);
        },
      });
    } finally {
      clearTimers();
      setProgressStartedAt(undefined);
      inFlight.current = false;
      setStatus("idle");
    }
  }

  return {
    busy: status !== "idle",
    confirmation,
    progressStartedAt,
    run,
    statusMessage,
  };
}
