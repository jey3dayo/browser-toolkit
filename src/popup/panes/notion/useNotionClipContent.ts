import { useCallback, useEffect, useMemo, useState } from "react";
import { t } from "@/i18n";
import {
  IDLE_CONTENT_STATE,
  NO_CONTENT_PLAN,
  type NotionClipContent,
  type NotionClipContentView,
  planNotionClipContent,
  readNotionClipContent,
} from "@/popup/panes/notion/notionClipPlan";
import type { ClipView } from "@/popup/panes/notion/notionClipState";
import type { PopupRuntime } from "@/popup/runtime";
import type { NotionClipAction, NotionForm } from "@/schemas/notion";

export function useNotionClipContent(
  runtime: PopupRuntime,
  view: ClipView,
  serial: { current: number },
  busy: { current: boolean }
) {
  const [content, setContent] = useState<NotionClipContent>({
    action: "bookmark",
    initialAction: "bookmark",
    state: IDLE_CONTENT_STATE,
  });
  const editing = view.screen === "editing";
  const draft = view.screen === "editing" ? view.draft : undefined;
  const form = draft?.form;
  const images = draft?.images;
  const tab = draft?.tab;
  const pageUrl = draft?.input.url ?? "";
  const plan = useMemo(
    () =>
      form
        ? planNotionClipContent({
            action: content.action,
            form,
            images,
            pageUrl,
            state: content.state,
            truncationNote: t("notionPane.content.truncatedNote"),
          })
        : NO_CONTENT_PLAN,
    [content, form, images, pageUrl]
  );
  const reads = plan.needsBody && content.state.status === "idle";

  useEffect(() => {
    if (!(reads && tab)) {
      return;
    }
    const request = serial.current;
    setContent((current) => ({ ...current, state: { status: "loading" } }));
    readNotionClipContent(runtime, tab).then((state) => {
      if (request === serial.current) {
        setContent((current) =>
          current.state.status === "loading" ? { ...current, state } : current
        );
      }
    });
  }, [reads, runtime, serial, tab]);

  const reset = useCallback(
    ({ clipAction }: NotionForm) =>
      setContent({
        action: clipAction,
        initialAction: clipAction,
        state: IDLE_CONTENT_STATE,
      }),
    []
  );

  const changeAction = useCallback(
    (action: NotionClipAction) => {
      if (busy.current || !editing) {
        return;
      }
      setContent((current) => ({
        ...current,
        action,
        state:
          action === "webpage-content" && current.state.status === "failed"
            ? IDLE_CONTENT_STATE
            : current.state,
      }));
    },
    [busy, editing]
  );

  const retry = useCallback(() => {
    setContent((current) =>
      current.state.status === "failed"
        ? { ...current, state: IDLE_CONTENT_STATE }
        : current
    );
  }, []);

  const contentView: Omit<NotionClipContentView, "reselect"> = useMemo(
    () => ({
      action: content.action,
      changeAction,
      plan,
      retry,
      state: content.state,
      tab,
    }),
    [changeAction, content, plan, retry, tab]
  );

  return {
    actionChanged: content.action !== content.initialAction,
    plan,
    reset,
    view: contentView,
  };
}
