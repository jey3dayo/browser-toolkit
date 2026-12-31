import { Result } from "@praha/byethrow";
import { vi } from "vite-plus/test";

export type PopupChromeStub = {
  runtime: {
    lastError: { message: string } | null;
    getURL: ReturnType<typeof vi.fn>;
    sendMessage: ReturnType<typeof vi.fn>;
  };
  storage: {
    sync: {
      get: ReturnType<typeof vi.fn>;
      set: ReturnType<typeof vi.fn>;
    };
    local: {
      get: ReturnType<typeof vi.fn>;
      set: ReturnType<typeof vi.fn>;
      remove: ReturnType<typeof vi.fn>;
    };
    session: {
      get: ReturnType<typeof vi.fn>;
      remove: ReturnType<typeof vi.fn>;
    };
  };
  tabs: {
    get: ReturnType<typeof vi.fn>;
    getCurrent: ReturnType<typeof vi.fn>;
    query: ReturnType<typeof vi.fn>;
    sendMessage: ReturnType<typeof vi.fn>;
    create: ReturnType<typeof vi.fn>;
    reload: ReturnType<typeof vi.fn>;
  };
  scripting: {
    executeScript: ReturnType<typeof vi.fn>;
  };
};

export function createPopupChromeStub(): PopupChromeStub {
  const runtime = {
    getURL: vi.fn((path: string) => `chrome-extension://test/${path}`),
    lastError: null as { message: string } | null,
    sendMessage: vi.fn(
      (_message: unknown, callback?: (resp: unknown) => void) => {
        runtime.lastError = null;
        callback?.({ ok: true });
      }
    ),
  };

  const clearError = (): void => {
    runtime.lastError = null;
  };

  return {
    runtime,
    scripting: {
      executeScript: vi.fn(async () => [
        {
          result: {
            hasFocus: true,
            hidden: false,
            markerPresent: false,
            visibilityState: "visible",
          },
        },
      ]),
    },
    storage: {
      local: {
        get: vi.fn((_keys: unknown, callback?: (items: unknown) => void) => {
          clearError();
          callback?.({});
        }),
        remove: vi.fn((_keys: unknown, callback?: () => void) => {
          clearError();
          callback?.();
        }),
        set: vi.fn((_items: unknown, callback?: () => void) => {
          clearError();
          callback?.();
        }),
      },
      session: {
        get: vi.fn((_key: string) => Promise.resolve({})),
        remove: vi.fn((_key: string) => Promise.resolve()),
      },
      sync: {
        get: vi.fn((_keys: unknown, callback?: (items: unknown) => void) => {
          clearError();
          callback?.({});
        }),
        set: vi.fn((_items: unknown, callback?: () => void) => {
          clearError();
          callback?.();
        }),
      },
    },
    tabs: {
      create: vi.fn((_createProperties: unknown, callback?: () => void) => {
        clearError();
        callback?.();
      }),
      get: vi.fn((tabId: number) =>
        Promise.reject(new Error(`No tab with id: ${tabId}`))
      ),
      getCurrent: vi.fn(async () => undefined),
      query: vi.fn(
        (_queryInfo: unknown, callback?: (tabs: unknown[]) => void) => {
          clearError();
          callback?.([]);
        }
      ),
      reload: vi.fn(
        (_tabId: number, _reloadProperties: unknown, callback?: () => void) => {
          clearError();
          callback?.();
        }
      ),
      sendMessage: vi.fn((...args: unknown[]) => {
        clearError();
        const callback = args.find((item) => typeof item === "function");
        if (!callback) {
          return;
        }
        const [, message] = args;
        if (!(typeof message === "object" && message && "action" in message)) {
          callback({ ok: true });
          return;
        }
        if (message.action === "getSummaryDocumentId") {
          callback(
            Result.succeed({
              documentId: "stub-document",
              url: "https://example.com/",
            })
          );
          return;
        }
        if (message.action === "getSummaryTargetText") {
          const target = {
            source: "selection",
            text: "stub selection",
            title: "stub title",
            url: "https://example.com/",
          };
          callback(
            "includeDocumentId" in message && message.includeDocumentId
              ? Result.succeed({ documentId: "stub-document", target })
              : target
          );
          return;
        }
        callback({ ok: true });
      }),
    },
  };
}
