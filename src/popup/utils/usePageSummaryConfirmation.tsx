import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { ConfirmDialog } from "@/components/shared/Dialog";
import { Textarea } from "@/components/shared/Textarea";
import { Hint } from "@/components/shared/Typography";
import { t } from "@/i18n";

function SummaryPageUrl({ url }: { url: string }): React.JSX.Element {
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const helpId = useId();
  const [overflow, setOverflow] = useState<"none" | "more" | "end">("none");
  const updateOverflow = useCallback(() => {
    const input = inputRef.current;
    if (!input || input.scrollHeight - input.clientHeight <= 1) {
      setOverflow("none");
      return;
    }
    const remaining = input.scrollHeight - input.clientHeight - input.scrollTop;
    setOverflow(remaining > 1 ? "more" : "end");
  }, []);

  useLayoutEffect(() => {
    updateOverflow();
    if (!inputRef.current || typeof ResizeObserver === "undefined") {
      return;
    }
    const observer = new ResizeObserver(updateOverflow);
    observer.observe(inputRef.current);
    return () => observer.disconnect();
  }, [updateOverflow, url]);

  return (
    <div>
      <div
        className="confirm-dialog-url-wrap"
        data-more={overflow === "more" || undefined}
      >
        <Textarea
          aria-describedby={overflow === "none" ? undefined : helpId}
          aria-label={t("popup.summaryTarget.pageUrl")}
          className="confirm-dialog-url"
          onScroll={updateOverflow}
          readOnly
          ref={inputRef}
          rows={3}
          value={url}
          variant="summary"
        />
      </div>
      {overflow !== "none" && (
        <Hint id={helpId}>{t("popup.summaryTarget.moreUrl")}</Hint>
      )}
    </div>
  );
}

export function usePageSummaryConfirmation(description: string) {
  const [url, setUrl] = useState<string | null>(null);
  const resolveRef = useRef<((confirmed: boolean) => void) | null>(null);
  const triggerRef = useRef<HTMLElement | null>(null);
  const mounted = useRef<boolean>(false);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      resolveRef.current?.(false);
      resolveRef.current = null;
    };
  }, []);

  const finish = useCallback((confirmed: boolean) => {
    const resolve = resolveRef.current;
    resolveRef.current = null;
    setUrl(null);
    resolve?.(confirmed);
  }, []);
  const cancel = useCallback(() => finish(false), [finish]);
  const accept = useCallback(() => finish(true), [finish]);
  const finalFocus = useCallback(
    () => (triggerRef.current?.isConnected ? triggerRef.current : true),
    []
  );

  const confirmPage = (
    targetUrl: string,
    trigger: HTMLElement
  ): Promise<boolean> => {
    if (!mounted.current || resolveRef.current) {
      return Promise.resolve(false);
    }
    return new Promise((resolve) => {
      triggerRef.current = trigger;
      resolveRef.current = resolve;
      setUrl(targetUrl);
    });
  };

  return {
    confirmation: (
      <ConfirmDialog
        cancelLabel={t("popup.summaryTarget.cancel")}
        cancelVariant="outline"
        confirmLabel={t("popup.summaryTarget.sendPage")}
        confirmVariant="primary"
        description={description}
        finalFocus={finalFocus}
        focusCancel
        onCancel={cancel}
        onConfirm={accept}
        open={url !== null}
        title={t("popup.summaryTarget.confirmPageTitle")}
      >
        <SummaryPageUrl url={url ?? ""} />
      </ConfirmDialog>
    ),
    confirmPage,
  };
}
