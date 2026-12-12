import { Result } from "@praha/byethrow";
import {
  createElement,
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { Button } from "@/components/shared/Button";
import { t } from "@/i18n";
import type { PaneNavigator } from "@/popup/panes";
import { SummaryPageConfirmation } from "@/popup/panes/SummaryRunStatus";
import type { PopupRuntime, SummaryTarget } from "@/popup/runtime";
import { ensureOpenAiTokenConfigured } from "@/popup/token_guard";
import { runWithSummaryTarget } from "@/popup/utils/summary_target";
import type { Notifier } from "@/ui/toast";

const PROGRESS_DELAY_MS = 2000;

type RunStatus = "idle" | "checking" | "confirming" | "sending";
type ActiveRun = {
  controller: AbortController;
  decide?: (confirmed: boolean) => void;
};

export function useSummaryTargetRun(
  {
    runtime,
    navigate,
    notify,
  }: {
    runtime: PopupRuntime;
    navigate: PaneNavigator;
    notify: Notifier;
  },
  description: string,
  sendingLabel: string
) {
  const [status, setStatus] = useState<RunStatus>("idle");
  const [error, setError] = useState("");
  const [progressStartedAt, setProgressStartedAt] = useState<number>();
  const [confirmationUrl, setConfirmationUrl] = useState<string | null>(null);
  const inFlight = useRef<ActiveRun | null>(null);
  const triggerRef = useRef<HTMLElement | null>(null);
  const statusMessage = {
    checking: t("popup.summaryTarget.checking"),
    confirming: "",
    idle: error,
    sending: sendingLabel,
  }[status];

  useLayoutEffect(
    () => () => {
      inFlight.current?.controller.abort();
      inFlight.current?.decide?.(false);
      inFlight.current = null;
    },
    []
  );

  const onDecision = useCallback((confirmed: boolean) => {
    const activeRun = inFlight.current;
    const decide = activeRun?.decide;
    if (activeRun && decide) {
      activeRun.decide = undefined;
      setConfirmationUrl(null);
      decide(confirmed);
    }
  }, []);
  const finalFocus = useCallback(
    () => (triggerRef.current?.isConnected ? triggerRef.current : true),
    []
  );

  async function run(params: {
    trigger: HTMLElement;
    send: (resolved: { tabId: number; target: SummaryTarget }) => Promise<void>;
  }): Promise<void> {
    if (inFlight.current) {
      return;
    }
    const controller = new AbortController();
    const { signal } = controller;
    const activeRun: ActiveRun = { controller };
    inFlight.current = activeRun;
    setError("");
    setStatus("checking");
    let progressTimer: number | undefined;
    let startedAt = performance.now();
    const clearProgress = () => window.clearTimeout(progressTimer);
    const scheduleProgress = (since: number) => {
      progressTimer = window.setTimeout(
        () => setProgressStartedAt(since),
        PROGRESS_DELAY_MS
      );
    };
    signal.addEventListener("abort", clearProgress, { once: true });
    try {
      scheduleProgress(startedAt);
      const token = await ensureOpenAiTokenConfigured({
        navigate,
        showNotification: (notification, type) => {
          if (signal.aborted) {
            return;
          }
          const { message, action } =
            typeof notification === "string"
              ? { message: notification }
              : notification;
          if (type !== "error") {
            notify.info(message);
          } else if (action) {
            notify.error({
              description: createElement(
                Button,
                {
                  onClick: action.onClick,
                  type: "button",
                  variant: "toastActionLink",
                },
                action.label
              ),
              title: message,
            });
          } else {
            notify.error(message);
          }
        },
        storageLocalGet: runtime.storageLocalGet,
      });
      if (Result.isFailure(token) || signal.aborted) {
        return;
      }
      const result = await runWithSummaryTarget({
        confirmPage: async (url) => {
          clearProgress();
          setProgressStartedAt(undefined);
          setStatus("confirming");
          triggerRef.current = params.trigger;
          const confirmed = await new Promise<boolean>((resolve) => {
            activeRun.decide = resolve;
            setConfirmationUrl(url);
          });
          if (!confirmed || signal.aborted) {
            return Result.fail("cancelled");
          }
          startedAt = performance.now();
          setStatus("checking");
          scheduleProgress(startedAt);
          return Result.succeed();
        },
        runtime,
        send: (resolved) => {
          clearProgress();
          setProgressStartedAt(startedAt);
          setStatus("sending");
          return params.send(resolved);
        },
        signal,
      });
      if (
        Result.isFailure(result) &&
        result.error !== "cancelled" &&
        !signal.aborted
      ) {
        setError(t(`popup.summaryTarget.${result.error}`));
      }
    } finally {
      clearProgress();
      signal.removeEventListener("abort", clearProgress);
      if (inFlight.current === activeRun) {
        inFlight.current = null;
        setProgressStartedAt(undefined);
        setStatus("idle");
      }
    }
  }

  return {
    busy: status !== "idle",
    confirmation: createElement(SummaryPageConfirmation, {
      description,
      finalFocus,
      onDecision,
      url: confirmationUrl,
    }),
    progressStartedAt,
    run,
    statusMessage,
  };
}
