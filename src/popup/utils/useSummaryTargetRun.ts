import { useRef, useState } from "react";
import { t } from "@/i18n";
import type { PopupRuntime, SummaryTarget } from "@/popup/runtime";
import { fetchSummaryTargetForActiveTab } from "@/popup/utils/summary_target";
import { usePageSummaryConfirmation } from "@/popup/utils/usePageSummaryConfirmation";

const RECHECK_STATUS_DELAY_MS = 300;

type RunStatus = "idle" | "checking" | "confirming" | "rechecking" | "sending";

export function useSummaryTargetRun(
  runtime: PopupRuntime,
  description: string,
  sendingLabel: string
) {
  const [status, setStatus] = useState<RunStatus>("idle");
  const [error, setError] = useState("");
  const [slowRecheck, setSlowRecheck] = useState(false);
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
    try {
      if (!(await params.prepare())) {
        return;
      }
      const target = await fetchSummaryTargetForActiveTab({
        confirmPage: async (url) => {
          setStatus("confirming");
          const confirmed = await confirmPage(url, params.trigger);
          if (confirmed) {
            setStatus("rechecking");
            recheckTimer = window.setTimeout(
              () => setSlowRecheck(true),
              RECHECK_STATUS_DELAY_MS
            );
          }
          return confirmed;
        },
        onError: setError,
        runtime,
      });
      window.clearTimeout(recheckTimer);
      if (target) {
        setStatus("sending");
        await params.send(target);
      }
    } finally {
      window.clearTimeout(recheckTimer);
      inFlight.current = false;
      setStatus("idle");
    }
  }

  return { busy: status !== "idle", confirmation, run, statusMessage };
}
