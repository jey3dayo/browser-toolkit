import { useCallback, useRef, useState } from "react";
import { ConfirmDialog } from "@/components/shared/Dialog";
import { t } from "@/i18n";

export function useNotionConfirmation() {
  const [pending, setPending] = useState<{
    proceed: () => void;
    description?: string;
  } | null>(null);
  const focusOnCancel = useRef<HTMLElement | null>(null);
  const confirm = useCallback(
    (
      proceed: () => void,
      description?: string,
      returnTo?: HTMLElement | null
    ) => {
      focusOnCancel.current = returnTo ?? null;
      setPending({ description, proceed });
    },
    []
  );
  const finalFocus = useCallback(
    () => (focusOnCancel.current?.isConnected ? focusOnCancel.current : true),
    []
  );

  const cancel = useCallback(() => setPending(null), []);
  const accept = useCallback(() => {
    focusOnCancel.current = null;
    setPending(null);
    pending?.proceed();
  }, [pending]);
  return {
    confirm,
    confirmation: (
      <ConfirmDialog
        cancelLabel={t("notionPane.keepEditing")}
        cancelVariant="outline"
        confirmLabel={t(
          pending?.description
            ? "settings.notion.changeDestination"
            : "notionPane.discard"
        )}
        finalFocus={finalFocus}
        description={pending?.description ?? t("notionPane.discardDescription")}
        onCancel={cancel}
        onConfirm={accept}
        open={Boolean(pending)}
        title={t(
          pending?.description
            ? "settings.notion.changeDestination"
            : "notionPane.discardTitle"
        )}
      />
    ),
  };
}
