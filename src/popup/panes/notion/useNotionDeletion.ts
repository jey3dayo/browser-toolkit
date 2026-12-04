import { Result } from "@praha/byethrow";
import { useCallback, useRef, useState } from "react";
import { sendNotionRequest } from "@/popup/panes/notion/notionRuntime";
import type { NotionFormComparison } from "@/popup/panes/notion/useNotionFormComparisons";
import type { PopupRuntime } from "@/popup/runtime";
import type { NotionError, NotionForm } from "@/schemas/notion";

type NotionDeletionOptions = {
  comparisons: ReadonlyMap<string, NotionFormComparison>;
  forms: NotionForm[] | null;
  returnFocusTo: (formId: string | undefined) => void;
  runtime: PopupRuntime;
  setForms: (forms: NotionForm[]) => void;
};

function getDeletionAvailability(
  comparisons: ReadonlyMap<string, NotionFormComparison>,
  pending: NotionForm | null,
  forms: NotionForm[] | null
) {
  const comparison = comparisons.get(pending?.id ?? "");
  return {
    blocked:
      comparison?.blocked ?? !forms?.some((form) => form.id === pending?.id),
    comparison,
  };
}

export function useNotionDeletion({
  comparisons,
  forms,
  returnFocusTo,
  runtime,
  setForms,
}: NotionDeletionOptions) {
  const [pending, setPending] = useState<NotionForm | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<NotionError | null>(null);
  const inFlight = useRef(false);
  const { blocked, comparison } = getDeletionAvailability(
    comparisons,
    pending,
    forms
  );

  const cancel = useCallback(() => {
    returnFocusTo(pending?.id);
    setPending(null);
    setError(null);
  }, [pending?.id, returnFocusTo]);

  const discardPending = useCallback(() => setPending(null), []);

  const confirm = useCallback(async () => {
    const form = pending;
    if (!form || blocked || inFlight.current) {
      return;
    }
    inFlight.current = true;
    setDeleting(true);
    setError(null);
    const index =
      forms?.findIndex(({ id: formId }) => formId === form.id) ?? -1;
    const result = await sendNotionRequest(runtime, {
      action: "notionMutateForm",
      mutation: {
        formId: form.id,
        operation: "delete",
        revision: form.revision,
      },
    });
    inFlight.current = false;
    setDeleting(false);
    if (Result.isFailure(result)) {
      setError(result.error);
      return;
    }
    setForms(result.value);
    setPending(null);
    returnFocusTo(result.value[index]?.id);
  }, [blocked, forms, pending, returnFocusTo, runtime, setForms]);

  return {
    blocked,
    cancel,
    comparison,
    confirm,
    deleting,
    discardPending,
    error,
    pending,
    request: setPending,
  };
}
