import { useCallback, useEffect, useRef, useState } from "react";
import type { LocalClipState } from "@/popup/panes/notion/notionClipState";
import { loadNotionLocalState } from "@/popup/panes/notion/notionLocalState";
import type { PopupRuntime } from "@/popup/runtime";

export function useLocalClipState(runtime: PopupRuntime) {
  const [local, setLocal] = useState<LocalClipState>({ status: "loading" });
  const readCounter = useRef(0);
  const connectionRevision = useRef(0);
  const reload = useCallback(async (): Promise<LocalClipState> => {
    readCounter.current += 1;
    const id = readCounter.current;
    const revision = connectionRevision.current;
    const result = await loadNotionLocalState(runtime);
    const next: LocalClipState =
      result.status === "ready" && result.forms && result.token !== null
        ? {
            connectionRevision: revision,
            forms: result.forms,
            lastFormId: result.lastFormId,
            siteForms: result.siteForms,
            status: "ready",
            token: result.token,
          }
        : { status: "error" };
    if (id === readCounter.current) {
      setLocal(next);
    }
    return next;
  }, [runtime]);

  useEffect(() => {
    reload();
    const changes =
      runtime.isExtensionPage && typeof chrome !== "undefined"
        ? chrome.storage?.onChanged
        : undefined;
    const handleChange = (
      changed: Record<string, chrome.storage.StorageChange>,
      area: string
    ) => {
      if (area !== "local") {
        return;
      }
      if (Object.hasOwn(changed, "notionApiToken")) {
        connectionRevision.current += 1;
        setLocal({ status: "loading" });
        reload();
      } else if (Object.hasOwn(changed, "notionForms")) {
        reload();
      }
    };
    changes?.addListener(handleChange);
    return () => {
      readCounter.current += 1;
      changes?.removeListener?.(handleChange);
    };
  }, [reload, runtime.isExtensionPage]);

  const retryLocal = useCallback(() => {
    setLocal({ status: "loading" });
    reload();
  }, [reload]);
  return { connectionRevision, local, reload, retryLocal };
}
