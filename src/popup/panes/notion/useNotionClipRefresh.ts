import { Result } from "@praha/byethrow";
import { type Dispatch, type SetStateAction, useCallback } from "react";
import {
  readNotionClipSchema,
  updateNotionClipSchema,
} from "@/popup/panes/notion/notionClipInput";
import type { TokenGuard } from "@/popup/panes/notion/notionClipSave";
import {
  type ClipView,
  currentForm,
  type LocalClipState,
} from "@/popup/panes/notion/notionClipState";
import type { PopupRuntime } from "@/popup/runtime";
import type { NotionError } from "@/schemas/notion";

export function useNotionClipRefresh({
  guardToken,
  reload,
  runtime,
  view,
  setView,
  serial,
  busy,
}: {
  guardToken: TokenGuard;
  reload: () => Promise<LocalClipState>;
  runtime: PopupRuntime;
  view: ClipView;
  setView: Dispatch<SetStateAction<ClipView>>;
  serial: { current: number };
  busy: { current: boolean };
}) {
  return useCallback(async () => {
    if (
      busy.current ||
      view.screen !== "editing" ||
      view.error?.kind === "unknown-outcome"
    ) {
      return;
    }
    const { draft } = view;
    const request = serial.current;
    busy.current = true;
    setView({
      ...view,
      busy: { kind: "refresh", startedAt: performance.now() },
    });
    try {
      const stored = await reload();
      if (request !== serial.current) {
        return;
      }
      const selected = currentForm({ formId: draft.form.id, local: stored });
      if (!selected) {
        const error: NotionError = {
          kind: stored.status === "error" ? "storage" : "stale-form",
        };
        setView({ ...view, draft, error });
        return;
      }
      const schema = await readNotionClipSchema(runtime, selected, true);
      if (request !== serial.current) {
        return;
      }
      if (Result.isFailure(schema)) {
        setView({ ...view, draft, error: schema.error });
        if (schema.error.kind === "token-missing") {
          guardToken();
        }
        return;
      }
      setView({
        draft: updateNotionClipSchema(
          draft,
          selected,
          schema.value,
          view.initialInput.values
        ),
        initialInput: updateNotionClipSchema(
          { ...draft, input: view.initialInput },
          selected,
          schema.value,
          view.initialInput.values
        ).input,
        screen: "editing",
      });
    } finally {
      busy.current = false;
    }
  }, [busy, guardToken, reload, runtime, serial, setView, view]);
}
