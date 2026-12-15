import { useCallback, useEffect, useRef, useState } from "react";
import {
  type ClipView,
  selectedForm,
} from "@/popup/panes/notion/notionClipState";
import type { NotionForm, NotionResolvedDestination } from "@/schemas/notion";
import { notionDestinationId } from "@/utils/notion_destination";

type Held = { height: number | undefined; view: ClipView | undefined };

export function useHeldCard(loading: boolean): {
  held: ClipView | undefined;
  hold: (view: ClipView) => void;
  ref: React.RefObject<HTMLDivElement | null>;
  style: React.CSSProperties | undefined;
} {
  const ref = useRef<HTMLDivElement | null>(null);
  const [held, setHeld] = useState<Held | undefined>(undefined);
  const hold = useCallback((view: ClipView) => {
    const height = ref.current?.getBoundingClientRect().height;
    setHeld((previous) =>
      view.screen === "editing" || !previous
        ? {
            height,
            view: view.screen === "editing" ? view : undefined,
          }
        : previous
    );
  }, []);
  useEffect(() => {
    if (!loading) {
      setHeld(undefined);
    }
  }, [loading]);
  return {
    held: loading ? held?.view : undefined,
    hold,
    ref,
    style: held?.height ? { minHeight: held.height } : undefined,
  };
}

export function shownSelection(
  held: ClipView | undefined,
  current: {
    destination: NotionResolvedDestination | undefined;
    form: NotionForm | undefined;
  },
  options: ReadonlyMap<string, NotionResolvedDestination> | undefined
): {
  destination: NotionResolvedDestination | undefined;
  form: NotionForm | undefined;
} {
  const form = held ? selectedForm(held) : undefined;
  if (!form) {
    return current;
  }
  return { destination: options?.get(notionDestinationId(form)), form };
}
