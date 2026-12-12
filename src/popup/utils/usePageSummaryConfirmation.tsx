import { useCallback, useEffect, useRef, useState } from "react";
import { ConfirmDialog } from "@/components/shared/Dialog";
import { t } from "@/i18n";

export function usePageSummaryConfirmation() {
  const [url, setUrl] = useState<string | null>(null);
  const resolveRef = useRef<((confirmed: boolean) => void) | null>(null);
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

  const confirmPage = (targetUrl: string): Promise<boolean> => {
    if (!mounted.current || resolveRef.current) {
      return Promise.resolve(false);
    }
    return new Promise((resolve) => {
      resolveRef.current = resolve;
      setUrl(targetUrl);
    });
  };

  return {
    confirmation: (
      <ConfirmDialog
        cancelLabel={t("popup.summaryTarget.cancel")}
        confirmLabel={t("popup.summaryTarget.sendPage")}
        description={t("popup.summaryTarget.confirmPageDescription", {
          url: url ?? "",
        })}
        onCancel={cancel}
        onConfirm={accept}
        open={url !== null}
        title={t("popup.summaryTarget.confirmPageTitle")}
      />
    ),
    confirmPage,
  };
}
