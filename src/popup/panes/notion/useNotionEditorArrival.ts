import { useEffect, useRef } from "react";
import type { NotionEditSection } from "@/popup/panes";
import type { SchemaLookup } from "@/popup/panes/notion/useNotionFormSchema";

export function useNotionEditorArrival(
  section: NotionEditSection | undefined,
  schemaStatus: SchemaLookup["status"],
  resolvingDestination: boolean
) {
  const settled = schemaStatus !== "loading" && !resolvingDestination;
  const headingRef = useRef<HTMLHeadingElement | null>(null);
  const contentRef = useRef<HTMLElement | null>(null);
  const following = useRef<boolean>(false);

  useEffect(() => {
    const content = section === "content" ? contentRef.current : null;
    following.current = Boolean(content);
    if (content) {
      content.focus({ preventScroll: true });
    } else {
      headingRef.current?.focus();
    }
  }, [section]);

  useEffect(() => {
    const content = contentRef.current;
    if (
      !(following.current && content) ||
      content.ownerDocument.activeElement !== content
    ) {
      following.current = false;
      return;
    }
    content.scrollIntoView({ block: "start" });
    following.current = !settled;
  }, [settled]);

  return { contentRef, headingRef };
}
