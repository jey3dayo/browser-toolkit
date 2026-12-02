import { Result } from "@praha/byethrow";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  loadNotionLocalState,
  type NotionLocalState,
} from "@/popup/panes/notion/notionLocalState";
import { sendNotionRequest } from "@/popup/panes/notion/notionRuntime";
import type { NotionResponse, PopupRuntime } from "@/popup/runtime";
import type { NotionForm } from "@/schemas/notion";

type ConnectionState =
  | { status: "idle" | "testing" }
  | { status: "done"; result: NotionResponse<"notionTestConnection"> };
type TokenWriteStatus = "saved" | "deleted" | "failed" | null;

export function useNotionSettings(runtime: PopupRuntime) {
  const [local, setLocal] = useState<NotionLocalState>({ status: "loading" });
  const [draft, setDraft] = useState<string | null>(null);
  const [writing, setWriting] = useState(false);
  const [tokenWriteStatus, setTokenWriteStatus] =
    useState<TokenWriteStatus>(null);
  const [connection, setConnection] = useState<ConnectionState>({
    status: "idle",
  });
  const readId = useRef(0);
  const testId = useRef(0);
  const tokenWritePending = useRef<boolean>(false);

  const reload = useCallback(async () => {
    readId.current += 1;
    const id = readId.current;
    const result = await loadNotionLocalState(runtime);
    if (id === readId.current) {
      setLocal(result);
    }
    return result;
  }, [runtime]);

  const invalidateTest = useCallback(() => {
    testId.current += 1;
    setConnection({ status: "idle" });
  }, []);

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
        invalidateTest();
      }
      if (
        Object.hasOwn(changed, "notionForms") ||
        Object.hasOwn(changed, "notionApiToken")
      ) {
        reload();
      }
    };
    changes?.addListener(handleChange);
    return () => {
      readId.current += 1;
      testId.current += 1;
      changes?.removeListener?.(handleChange);
    };
  }, [invalidateTest, reload, runtime.isExtensionPage]);

  const savedToken = local.status === "ready" ? local.token : null;
  const token = draft ?? savedToken ?? "";
  const tokenDirty = token.trim() !== (savedToken ?? "");
  const forms = local.status === "ready" ? local.forms : null;

  function changeToken(value: string): void {
    invalidateTest();
    setTokenWriteStatus(null);
    setDraft(value);
  }

  async function writeToken(value: string | null): Promise<void> {
    if (tokenWritePending.current || local.status !== "ready") {
      return;
    }
    tokenWritePending.current = true;
    setWriting(true);
    invalidateTest();
    setTokenWriteStatus(null);
    try {
      const result =
        value === null
          ? await runtime.storageLocalRemove("notionApiToken")
          : await runtime.storageLocalSet({ notionApiToken: value });
      if (Result.isFailure(result)) {
        setTokenWriteStatus("failed");
        return;
      }
      setDraft(null);
      setTokenWriteStatus(value === null ? "deleted" : "saved");
      await reload();
    } catch {
      setTokenWriteStatus("failed");
    } finally {
      tokenWritePending.current = false;
      setWriting(false);
    }
  }

  async function testConnection(): Promise<void> {
    if (
      !savedToken ||
      tokenDirty ||
      tokenWritePending.current ||
      connection.status === "testing"
    ) {
      return;
    }
    testId.current += 1;
    const id = testId.current;
    setTokenWriteStatus(null);
    setConnection({ status: "testing" });
    const result = await sendNotionRequest(runtime, {
      action: "notionTestConnection",
    });
    if (id === testId.current) {
      setConnection({ result, status: "done" });
    }
  }

  function showForms(value: NotionForm[]): void {
    readId.current += 1;
    setLocal((state) =>
      state.status === "ready" ? { ...state, forms: value } : state
    );
  }

  function setForms(value: NotionForm[]): void {
    showForms(value);
    reload();
  }

  return {
    changeToken,
    clearToken: () => writeToken(null),
    connection,
    forms,
    local,
    reload,
    savedToken,
    saveToken: () =>
      token.trim() ? writeToken(token.trim()) : Promise.resolve(),
    setForms,
    showForms,
    testConnection,
    token,
    tokenDirty,
    tokenWriteStatus,
    writing,
  };
}
