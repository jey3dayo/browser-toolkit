import { useCallback, useEffect, useRef, useState } from "react";

export function useHeldCardHeight(loading: boolean): {
  hold: () => void;
  ref: React.RefObject<HTMLDivElement | null>;
  style: React.CSSProperties | undefined;
} {
  const ref = useRef<HTMLDivElement | null>(null);
  const [height, setHeight] = useState<number | undefined>(undefined);
  const hold = useCallback(() => {
    setHeight(ref.current?.getBoundingClientRect().height);
  }, []);
  useEffect(() => {
    if (!loading) {
      setHeight(undefined);
    }
  }, [loading]);
  return {
    hold,
    ref,
    style: height ? { minHeight: height } : undefined,
  };
}
