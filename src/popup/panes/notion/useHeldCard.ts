import { useCallback, useEffect, useRef, useState } from "react";
import type { ClipView } from "@/popup/panes/notion/notionClipState";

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
    setHeld({
      height: ref.current?.getBoundingClientRect().height,
      view: view.screen === "editing" ? view : undefined,
    });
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
