import { useCallback, useEffect, useRef, useState } from "react";
import { ConfirmDialog } from "@/components/shared/Dialog";
import { Textarea } from "@/components/shared/Textarea";
import { t } from "@/i18n";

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
        <Textarea
          aria-label={t("popup.summaryTarget.pageUrl")}
          className="confirm-dialog-url"
          readOnly
          rows={3}
          value={url ?? ""}
          variant="summary"
        />
      </ConfirmDialog>
    ),
    confirmPage,
  };
}
