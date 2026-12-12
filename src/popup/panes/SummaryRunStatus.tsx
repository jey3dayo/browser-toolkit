import { useCallback, useId, useLayoutEffect, useRef, useState } from "react";
import { ConfirmDialog } from "@/components/shared/Dialog";
import { ProgressStatus } from "@/components/shared/ProgressStatus";
import { Textarea } from "@/components/shared/Textarea";
import { Hint } from "@/components/shared/Typography";
import { t } from "@/i18n";

export function SummaryRunStatus({
  message,
  progressStartedAt,
}: {
  message: string;
  progressStartedAt: number | undefined;
}): React.JSX.Element {
  return (
    <div className="mbu-overlay-status summary-run-status" role="status">
      {progressStartedAt === undefined ? (
        message
      ) : (
        <ProgressStatus
          key={progressStartedAt}
          label={message}
          startedAt={progressStartedAt}
        />
      )}
    </div>
  );
}

function SummaryPageUrl({ url }: { url: string }): React.JSX.Element {
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const helpId = useId();
  const [overflow, setOverflow] = useState(false);
  useLayoutEffect(() => {
    const input = inputRef.current;
    if (!input) {
      return;
    }
    const updateOverflow = () =>
      setOverflow(input.scrollHeight > input.clientHeight);
    updateOverflow();
    if (typeof ResizeObserver === "undefined") {
      return;
    }
    const observer = new ResizeObserver(updateOverflow);
    observer.observe(input);
    return () => observer.disconnect();
  }, [url]);

  return (
    <div>
      <Textarea
        aria-describedby={overflow ? helpId : undefined}
        aria-label={t("popup.summaryTarget.pageUrl")}
        className="confirm-dialog-url"
        readOnly
        ref={inputRef}
        rows={3}
        value={url}
        variant="summary"
      />
      {overflow && <Hint id={helpId}>{t("popup.summaryTarget.moreUrl")}</Hint>}
    </div>
  );
}

export function SummaryPageConfirmation({
  description,
  finalFocus,
  onDecision,
  url,
}: {
  description: string;
  finalFocus: () => HTMLElement | true;
  onDecision: (confirmed: boolean) => void;
  url: string | null;
}): React.JSX.Element {
  const cancel = useCallback(() => onDecision(false), [onDecision]);
  const confirm = useCallback(() => onDecision(true), [onDecision]);
  return (
    <ConfirmDialog
      cancelLabel={t("popup.summaryTarget.cancel")}
      cancelVariant="outline"
      confirmLabel={t("popup.summaryTarget.sendPage")}
      confirmVariant="primary"
      description={description}
      finalFocus={finalFocus}
      focusCancel
      onCancel={cancel}
      onConfirm={confirm}
      open={url !== null}
      title={t("popup.summaryTarget.confirmPageTitle")}
    >
      <SummaryPageUrl url={url ?? ""} />
    </ConfirmDialog>
  );
}
