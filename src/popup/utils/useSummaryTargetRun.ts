import { useRef, useState } from "react";
import { t } from "@/i18n";
import type { PopupRuntime, SummaryTarget } from "@/popup/runtime";
import { fetchSummaryTargetForActiveTab } from "@/popup/utils/summary_target";
import { usePageSummaryConfirmation } from "@/popup/utils/usePageSummaryConfirmation";

type RunStatus = "idle" | "checking" | "sending";

export function useSummaryTargetRun(
  runtime: PopupRuntime,
  description: string,
  sendingLabel: string
) {
  const [status, setStatus] = useState<RunStatus>("idle");
  const [error, setError] = useState("");
  const inFlight = useRef<boolean>(false);
  const { confirmation, confirmPage } = usePageSummaryConfirmation(description);
  const statusMessage = {
    checking: t("popup.summaryTarget.checking"),
    idle: error,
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
    setStatus("checking");
    try {
      if (!(await params.prepare())) {
        return;
      }
      const target = await fetchSummaryTargetForActiveTab({
        confirmPage: (url) => confirmPage(url, params.trigger),
        onError: setError,
        runtime,
      });
      if (target) {
        setStatus("sending");
        await params.send(target);
      }
    } finally {
      inFlight.current = false;
      setStatus("idle");
    }
  }

  return { busy: status !== "idle", confirmation, run, statusMessage };
}
