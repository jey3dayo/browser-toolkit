import { Result } from "@praha/byethrow";
import { useCallback, useMemo, useRef, useState } from "react";
import { sendNotionRequest } from "@/popup/panes/notion/notionRuntime";
import type { PopupRuntime } from "@/popup/runtime";
import type { NotionError, NotionForm } from "@/schemas/notion";

type NotionFormOrderOptions = {
  forms: NotionForm[] | null;
  reload: () => Promise<unknown>;
  runtime: PopupRuntime;
  setForms: (forms: NotionForm[]) => void;
  showForms: (forms: NotionForm[]) => void;
};

function contentKey(forms: NotionForm[] | null): string {
  return JSON.stringify(
    forms &&
      [...forms].sort((first, second) => first.id.localeCompare(second.id))
  );
}

export function useFormsIgnoringOrder(
  forms: NotionForm[] | null
): NotionForm[] | null {
  const key = useMemo(() => contentKey(forms), [forms]);
  const [held, setHeld] = useState({ forms, key });
  if (held.key !== key) {
    setHeld({ forms, key });
    return forms;
  }
  return held.forms;
}

export function useNotionFormOrder({
  forms,
  reload,
  runtime,
  setForms,
  showForms,
}: NotionFormOrderOptions) {
  const [error, setError] = useState<NotionError | null>(null);
  const latestRequest = useRef(0);
  const storedOrder = useRef<NotionForm[] | null>(null);

  const reorder = useCallback(
    async (next: NotionForm[]) => {
      if (!forms) {
        return;
      }
      latestRequest.current += 1;
      const request = latestRequest.current;
      storedOrder.current ??= forms;
      setError(null);
      showForms(next);
      const result = await sendNotionRequest(runtime, {
        action: "notionMutateForm",
        mutation: { formIds: next.map(({ id }) => id), operation: "reorder" },
      });
      if (Result.isSuccess(result)) {
        storedOrder.current = result.value;
      }
      if (request !== latestRequest.current) {
        return;
      }
      const stored = storedOrder.current;
      storedOrder.current = null;
      if (Result.isSuccess(result)) {
        setForms(stored);
        return;
      }
      showForms(stored);
      setError(result.error);
    },
    [forms, runtime, setForms, showForms]
  );

  const reloadForms = useCallback(() => {
    setError(null);
    reload();
  }, [reload]);

  return { error, reloadForms, reorder };
}
