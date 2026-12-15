import { useCallback } from "react";
import type { ClipView } from "@/popup/panes/notion/notionClipState";

export type RefreshFocus = "review" | "conflict";

export function useRefocusAfterRefresh({
  headingRef,
  refresh,
  requestHeadingFocus,
  shown,
  editorFocusPending,
}: {
  headingRef: React.RefObject<HTMLHeadingElement | null>;
  shown: ClipView;
  refresh: () => Promise<boolean>;
  requestHeadingFocus: (target?: RefreshFocus) => void;
  editorFocusPending: React.RefObject<boolean | RefreshFocus>;
}) {
  const leavesExisting = shown.screen === "editing" && Boolean(shown.existing);
  const reloadsConflict =
    shown.screen === "editing" &&
    !shown.existing &&
    shown.error?.kind === "conflict";
  return useCallback(async () => {
    const headingHidden =
      headingRef.current?.classList.contains("mbu-visually-hidden") ?? false;
    const focusTitle = leavesExisting && headingHidden;
    if (focusTitle) {
      editorFocusPending.current = true;
    }
    const refreshed = await refresh();
    if (!refreshed) {
      if (focusTitle) {
        editorFocusPending.current = false;
      } else if (reloadsConflict && document.activeElement === document.body) {
        requestHeadingFocus("conflict");
      }
    } else if (reloadsConflict) {
      requestHeadingFocus("review");
    } else if (leavesExisting && !focusTitle) {
      requestHeadingFocus();
    }
  }, [
    editorFocusPending,
    headingRef,
    leavesExisting,
    refresh,
    reloadsConflict,
    requestHeadingFocus,
  ]);
}
