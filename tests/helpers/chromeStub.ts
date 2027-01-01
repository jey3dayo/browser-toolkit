import { vi } from "vite-plus/test";

export type ChromeStub = {
  action: {
    openPopup: ReturnType<typeof vi.fn>;
  };
  commands: {
    onCommand: { addListener: ReturnType<typeof vi.fn> };
  };
  notifications: {
    create: ReturnType<typeof vi.fn>;
  };
  downloads: {
    download: ReturnType<typeof vi.fn>;
  };
  runtime: {
    lastError: { message: string } | null;
    onInstalled: { addListener: ReturnType<typeof vi.fn> };
    onStartup: { addListener: ReturnType<typeof vi.fn> };
    onMessage: { addListener: ReturnType<typeof vi.fn> };
    sendMessage: ReturnType<typeof vi.fn>;
  };
  storage: {
    local: {
      get: ReturnType<typeof vi.fn>;
      set: ReturnType<typeof vi.fn>;
      remove: ReturnType<typeof vi.fn>;
    };
    session: {
      get: ReturnType<typeof vi.fn>;
      set: ReturnType<typeof vi.fn>;
      remove: ReturnType<typeof vi.fn>;
    };
    sync: {
      get: ReturnType<typeof vi.fn>;
      set: ReturnType<typeof vi.fn>;
      remove: ReturnType<typeof vi.fn>;
    };
    onChanged: { addListener: ReturnType<typeof vi.fn> };
  };
  contextMenus: {
    removeAll: ReturnType<typeof vi.fn>;
    remove: ReturnType<typeof vi.fn>;
    create: ReturnType<typeof vi.fn>;
    update: ReturnType<typeof vi.fn>;
    onClicked: { addListener: ReturnType<typeof vi.fn> };
  };
  tabs: {
    query: ReturnType<typeof vi.fn>;
    sendMessage: ReturnType<typeof vi.fn>;
    reload: ReturnType<typeof vi.fn>;
    onUpdated: { addListener: ReturnType<typeof vi.fn> };
    onRemoved: { addListener: ReturnType<typeof vi.fn> };
  };
  scripting: {
    getRegisteredContentScripts: ReturnType<typeof vi.fn>;
    registerContentScripts: ReturnType<typeof vi.fn>;
    unregisterContentScripts: ReturnType<typeof vi.fn>;
    executeScript: ReturnType<typeof vi.fn>;
  };
};

type Options = {
  listeners?: Array<(...args: unknown[]) => unknown>;
  runtimeSendMessageResponse?: unknown;
  tabsSendMessageResponse?: unknown;
};

export function createChromeStub(options: Options = {}): ChromeStub {
  const runtimeSendMessageResponse = options.runtimeSendMessageResponse ?? {
    ok: true,
  };
  const tabsSendMessageResponse = options.tabsSendMessageResponse ?? {
    ok: true,
  };
  const sessionValues = new Map<string, unknown>();

  const runtime = {
    lastError: null as { message: string } | null,
    onInstalled: { addListener: vi.fn() },
    onMessage: {
      addListener: vi.fn((listener: (...args: unknown[]) => unknown) => {
        options.listeners?.push(listener);
      }),
    },
    onStartup: { addListener: vi.fn() },
    sendMessage: vi.fn(
      (_message: unknown, callback?: (resp: unknown) => void) => {
        runtime.lastError = null;
        callback?.(runtimeSendMessageResponse);
      }
    ),
  };

  const clearError = (): void => {
    runtime.lastError = null;
  };

  return {
    action: {
      openPopup: vi.fn(() => Promise.resolve()),
    },
    commands: {
      onCommand: { addListener: vi.fn() },
    },
    contextMenus: {
      create: vi.fn((_createProperties: unknown, callback?: () => void) => {
        clearError();
        callback?.();
      }),
      onClicked: {
        addListener: vi.fn(),
      },
      remove: vi.fn((_id: string | number, callback?: () => void) => {
        clearError();
        callback?.();
      }),
      removeAll: vi.fn((callback?: () => void) => {
        clearError();
        callback?.();
      }),
      update: vi.fn(
        (
          _id: string | number,
          _updateProperties: unknown,
          callback?: () => void
        ) => {
          clearError();
          callback?.();
        }
      ),
    },
    downloads: {
      download: vi.fn(async () => 1),
    },
    notifications: {
      create: vi.fn(() => Promise.resolve("notification")),
    },
    runtime,
    scripting: {
      executeScript: vi.fn(async () => []),
      getRegisteredContentScripts: vi.fn(async () => []),
      registerContentScripts: vi.fn(() => Promise.resolve()),
      unregisterContentScripts: vi.fn(() => Promise.resolve()),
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
      onChanged: {
        addListener: vi.fn(),
      },
      session: {
        get: vi.fn((key: string) =>
          Promise.resolve(
            sessionValues.has(key) ? { [key]: sessionValues.get(key) } : {}
          )
        ),
        remove: vi.fn((key: string) => {
          sessionValues.delete(key);
          return Promise.resolve();
        }),
        set: vi.fn((items: Record<string, unknown>) => {
          for (const [key, value] of Object.entries(items)) {
            sessionValues.set(key, value);
          }
          return Promise.resolve();
        }),
      },
      sync: {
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
    },
    tabs: {
      onRemoved: { addListener: vi.fn() },
      onUpdated: { addListener: vi.fn() },
      query: vi.fn(() => Promise.resolve([])),
      reload: vi.fn(
        (_tabId: number, _reloadProperties: unknown, callback?: () => void) => {
          clearError();
          callback?.();
        }
      ),
      sendMessage: vi.fn((...args: unknown[]) => {
        clearError();
        const last = args.at(-1);
        if (typeof last === "function") {
          (last as (resp: unknown) => void)(tabsSendMessageResponse);
        }
      }),
    },
  };
}
