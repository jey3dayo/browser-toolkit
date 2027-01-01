import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vite-plus/test";
import {
  CONTEXT_MENU_ACTION_PREFIX,
  CONTEXT_MENU_BATCH_SEARCH_PARENT_ID,
  CONTEXT_MENU_BATCH_SEARCH_PREFIX,
  CONTEXT_MENU_BUILTIN_SEPARATOR_ID,
  CONTEXT_MENU_CALENDAR_ID,
  CONTEXT_MENU_CUSTOM_SEPARATOR_ID,
  CONTEXT_MENU_GEMINI_RESEARCH_ID,
  CONTEXT_MENU_QR_CODE_ID,
  CONTEXT_MENU_ROOT_ID,
  CONTEXT_MENU_SEARCH_PARENT_ID,
  CONTEXT_MENU_SEARCH_PREFIX,
  CONTEXT_MENU_SEARCH_SEPARATOR_ID,
  CONTEXT_MENU_SETTINGS_ID,
  CONTEXT_MENU_TEMPLATE_PREFIX,
  CONTEXT_MENU_TEMPLATE_ROOT_ID,
  CONTEXT_MENU_TEMPLATE_SEPARATOR_ID,
} from "@/background/context_menu_ids";
import { DEFAULT_SEARCH_ENGINE_GROUPS } from "@/search_engine_groups";
import { createChromeStub } from "../helpers/chromeStub";

type MenuItem = {
  id: string;
  parentId?: string;
  contexts?: readonly string[];
  title?: string;
  type?: string;
};

type SearchEngine = {
  enabled: boolean;
  id: string;
  name: string;
  urlTemplate: string;
};

const REORDERABLE_ACTIONS = {
  a: { id: "action:a", kind: "text", prompt: "A", title: "Action A" },
  b: { id: "action:b", kind: "text", prompt: "B", title: "Action B" },
  c: { id: "action:c", kind: "text", prompt: "C", title: "Action C" },
};

function createState() {
  const menus = new Map<string, MenuItem>();
  const syncValues: Record<string, unknown> = {};
  const chrome = Object.assign(createChromeStub(), {
    i18n: { getMessage: vi.fn((key: string) => key) },
  });

  function finish(callback?: () => void, message?: string): void {
    chrome.runtime.lastError = message ? { message } : null;
    callback?.();
    chrome.runtime.lastError = null;
  }

  function removeTree(id: string): void {
    for (const child of [...menus.values()]) {
      if (child.parentId === id) {
        removeTree(child.id);
      }
    }
    menus.delete(id);
  }

  chrome.contextMenus.create = vi.fn(
    (
      properties: chrome.contextMenus.CreateProperties,
      callback?: () => void
    ) => {
      if (typeof properties.id !== "string") {
        finish(callback, "Menu item ID is required");
        return;
      }
      if (menus.has(properties.id)) {
        finish(
          callback,
          `Cannot create item with duplicate id ${properties.id}`
        );
        return;
      }
      if (
        properties.parentId !== undefined &&
        !menus.has(String(properties.parentId))
      ) {
        finish(callback, "Parent item not found");
        return;
      }
      menus.set(properties.id, {
        contexts: properties.contexts,
        id: properties.id,
        parentId:
          properties.parentId === undefined
            ? undefined
            : String(properties.parentId),
        title: properties.title,
        type: properties.type,
      });
      finish(callback);
    }
  );
  chrome.contextMenus.update = vi.fn(
    (
      id: string | number,
      properties: Omit<chrome.contextMenus.CreateProperties, "id">,
      callback?: () => void
    ) => {
      const key = String(id);
      const existing = menus.get(key);
      if (!existing) {
        finish(callback, `Cannot find menu item ${key}`);
        return;
      }
      menus.set(key, {
        ...existing,
        contexts: properties.contexts ?? existing.contexts,
        parentId:
          properties.parentId === undefined
            ? existing.parentId
            : String(properties.parentId),
        title: properties.title ?? existing.title,
        type: properties.type ?? existing.type,
      });
      finish(callback);
    }
  );
  chrome.contextMenus.remove = vi.fn(
    (id: string | number, callback?: () => void) => {
      const key = String(id);
      if (!menus.has(key)) {
        finish(callback, `Cannot find menu item ${key}`);
        return;
      }
      removeTree(key);
      finish(callback);
    }
  );
  chrome.contextMenus.removeAll = vi.fn((callback?: () => void) => {
    menus.clear();
    finish(callback);
  });

  chrome.storage.sync.get = vi.fn(
    (keys: unknown, callback?: (items: unknown) => void) => {
      const result: Record<string, unknown> = {};
      for (const key of Array.isArray(keys) ? keys : [keys]) {
        if (typeof key === "string" && key in syncValues) {
          result[key] = syncValues[key];
        }
      }
      callback?.(result);
    }
  );
  chrome.storage.sync.set = vi.fn((items: unknown, callback?: () => void) => {
    if (typeof items === "object" && items !== null) {
      Object.assign(syncValues, items);
    }
    callback?.();
  });

  return { chrome, menus, syncValues };
}

function menuIds(
  state: ReturnType<typeof createState>,
  parentId: string
): string[] {
  return [...state.menus.values()]
    .filter((item) => item.parentId === parentId)
    .map((item) => item.id);
}

function clearMenuCalls(state: ReturnType<typeof createState>): void {
  state.chrome.contextMenus.create.mockClear();
  state.chrome.contextMenus.remove.mockClear();
  state.chrome.contextMenus.removeAll.mockClear();
  state.chrome.contextMenus.update.mockClear();
}

function clearStorageCalls(state: ReturnType<typeof createState>): void {
  state.chrome.storage.session.get.mockClear();
  state.chrome.storage.session.remove.mockClear();
  state.chrome.storage.session.set.mockClear();
  state.chrome.storage.sync.get.mockClear();
  state.chrome.storage.sync.set.mockClear();
}

async function importBackgroundAndAwaitRecovery(): Promise<void> {
  const registry = await import("@/background/context_menu_registry");
  const recoverySpy = vi.spyOn(registry, "scheduleContextMenuRecovery");
  await import("@/background.ts");
  expect(recoverySpy).toHaveBeenCalledTimes(1);
  await recoverySpy.mock.results[0]?.value;
}

function setCustomSettings(
  state: ReturnType<typeof createState>
): SearchEngine[] {
  const engines: SearchEngine[] = [
    {
      enabled: true,
      id: "engine:alpha",
      name: "Alpha",
      urlTemplate: "https://alpha.example/search?q={query}",
    },
    {
      enabled: true,
      id: "engine:beta",
      name: "Beta",
      urlTemplate: "https://beta.example/search?q={query}",
    },
  ];
  Object.assign(state.syncValues, {
    contextActions: [
      { id: "action:primary", kind: "text", prompt: "First", title: "Primary" },
      {
        id: "action:secondary",
        kind: "text",
        prompt: "Second",
        title: "Secondary",
      },
    ],
    searchEngineGroups: [
      {
        enabled: true,
        engineIds: ["engine:alpha"],
        id: "group:custom",
        name: "Custom batch",
      },
    ],
    searchEngines: engines,
    textTemplates: [
      {
        content: "Template content",
        hidden: false,
        id: "template:custom",
        title: "Custom template",
      },
    ],
  });
  return engines;
}

describe("context menu registry reconciliation", () => {
  let state: ReturnType<typeof createState>;

  beforeEach(() => {
    vi.resetModules();
    state = createState();
    vi.stubGlobal("chrome", state.chrome);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("hides a group with only disabled members until a member is enabled", async () => {
    const engines = setCustomSettings(state);
    const { refreshContextMenus } = await import(
      "@/background/context_menu_registry"
    );
    state.syncValues.searchEngines = engines.map((engine) => ({
      ...engine,
      enabled: engine.id !== "engine:alpha",
    }));

    await refreshContextMenus();
    expect(state.menus.has(CONTEXT_MENU_SEARCH_PARENT_ID)).toBe(true);
    expect(state.menus.has(CONTEXT_MENU_BATCH_SEARCH_PARENT_ID)).toBe(false);

    state.syncValues.searchEngines = engines;
    await refreshContextMenus();
    expect(menuIds(state, CONTEXT_MENU_BATCH_SEARCH_PARENT_ID)).toEqual([
      `${CONTEXT_MENU_BATCH_SEARCH_PREFIX}group:custom`,
    ]);
  });

  it("does not save defaults when sync storage cannot be read", async () => {
    const storage = await import("@/background/context_menu_storage");
    state.chrome.storage.sync.get.mockImplementationOnce((_keys, callback) => {
      state.chrome.runtime.lastError = { message: "read failed" };
      callback?.({});
      state.chrome.runtime.lastError = null;
    });

    await storage.ensureSearchEngineGroupsInitialized();
    expect(state.chrome.storage.sync.set).not.toHaveBeenCalled();
  });

  it("keeps saved empty lists when rebuilding the menus", async () => {
    const registry = await import("@/background/context_menu_registry");
    await registry.refreshContextMenus();
    const empty = {
      contextActions: [],
      searchEngineGroups: [],
      searchEngines: [],
    };
    Object.assign(state.syncValues, empty);

    await expect(registry.refreshContextMenus()).resolves.toBe(true);

    expect(state.syncValues).toMatchObject(empty);
    expect(
      state.menus.has(`${CONTEXT_MENU_ACTION_PREFIX}builtin:summarize`)
    ).toBe(false);
    expect(menuIds(state, CONTEXT_MENU_SEARCH_PARENT_ID)).toEqual([]);
    expect(menuIds(state, CONTEXT_MENU_BATCH_SEARCH_PARENT_ID)).toEqual([]);
  });

  it("cold-starts with defaults, then reuses the session snapshot after restart", async () => {
    const registry = await import("@/background/context_menu_registry");
    await expect(registry.refreshContextMenus()).resolves.toBe(true);

    const roots = menuIds(state, CONTEXT_MENU_ROOT_ID);
    expect(roots.slice(0, 3)).toEqual([
      CONTEXT_MENU_SEARCH_PARENT_ID,
      CONTEXT_MENU_BATCH_SEARCH_PARENT_ID,
      CONTEXT_MENU_SEARCH_SEPARATOR_ID,
    ]);
    expect(roots.slice(3)).toEqual([
      "mbu-copy-title-link",
      CONTEXT_MENU_QR_CODE_ID,
      CONTEXT_MENU_BUILTIN_SEPARATOR_ID,
      `${CONTEXT_MENU_ACTION_PREFIX}builtin:summarize`,
      CONTEXT_MENU_GEMINI_RESEARCH_ID,
      `${CONTEXT_MENU_ACTION_PREFIX}builtin:translate-ja`,
      `${CONTEXT_MENU_ACTION_PREFIX}builtin:code-review`,
      CONTEXT_MENU_CUSTOM_SEPARATOR_ID,
      CONTEXT_MENU_CALENDAR_ID,
      CONTEXT_MENU_TEMPLATE_ROOT_ID,
      CONTEXT_MENU_TEMPLATE_SEPARATOR_ID,
      CONTEXT_MENU_SETTINGS_ID,
    ]);
    expect(roots.at(-1)).toBe(CONTEXT_MENU_SETTINGS_ID);
    expect(menuIds(state, CONTEXT_MENU_BATCH_SEARCH_PARENT_ID)).toEqual(
      DEFAULT_SEARCH_ENGINE_GROUPS.filter((group) => group.enabled).map(
        (group) => `${CONTEXT_MENU_BATCH_SEARCH_PREFIX}${group.id}`
      )
    );
    expect(state.syncValues.searchEngineGroups).toEqual(
      DEFAULT_SEARCH_ENGINE_GROUPS
    );
    expect(state.chrome.contextMenus.removeAll).toHaveBeenCalledTimes(1);

    vi.resetModules();
    clearMenuCalls(state);
    state.chrome.storage.session.get.mockClear();
    state.chrome.storage.session.remove.mockClear();
    state.chrome.storage.session.set.mockClear();
    const restartedRegistry = await import(
      "@/background/context_menu_registry"
    );
    await expect(restartedRegistry.refreshContextMenus()).resolves.toBe(true);

    expect(state.chrome.storage.session.get).toHaveBeenCalledTimes(1);
    expect(state.chrome.storage.session.remove).not.toHaveBeenCalled();
    expect(state.chrome.storage.session.set).not.toHaveBeenCalled();
    expect(state.chrome.contextMenus.create).not.toHaveBeenCalled();
    expect(state.chrome.contextMenus.update).not.toHaveBeenCalled();
    expect(state.chrome.contextMenus.remove).not.toHaveBeenCalled();
    expect(state.chrome.contextMenus.removeAll).not.toHaveBeenCalled();
  });

  it("places Gemini at the head of the AI group when summarize is absent", async () => {
    setCustomSettings(state);
    const registry = await import("@/background/context_menu_registry");
    await expect(registry.refreshContextMenus()).resolves.toBe(true);

    const roots = menuIds(state, CONTEXT_MENU_ROOT_ID);
    const start = roots.indexOf(CONTEXT_MENU_BUILTIN_SEPARATOR_ID);
    expect(roots.slice(start, start + 5)).toEqual([
      CONTEXT_MENU_BUILTIN_SEPARATOR_ID,
      CONTEXT_MENU_GEMINI_RESEARCH_ID,
      `${CONTEXT_MENU_ACTION_PREFIX}action:primary`,
      `${CONTEXT_MENU_ACTION_PREFIX}action:secondary`,
      CONTEXT_MENU_CUSTOM_SEPARATOR_ID,
    ]);
  });

  it("skips configuration reads and menu writes on a warm background import", async () => {
    setCustomSettings(state);
    const registry = await import("@/background/context_menu_registry");
    await expect(registry.refreshContextMenus()).resolves.toBe(true);

    vi.resetModules();
    clearMenuCalls(state);
    clearStorageCalls(state);
    await importBackgroundAndAwaitRecovery();

    expect(state.chrome.storage.session.get).toHaveBeenCalledTimes(1);
    const menuConfigKeys = [
      "contextActions",
      "searchEngines",
      "searchEngineGroups",
      "textTemplates",
    ];
    const syncReadKeys = state.chrome.storage.sync.get.mock.calls.flatMap(
      ([keys]) => (Array.isArray(keys) ? keys : [keys]).map(String)
    );
    expect(syncReadKeys.some((key) => menuConfigKeys.includes(key))).toBe(
      false
    );
    expect(state.chrome.storage.session.remove).not.toHaveBeenCalled();
    expect(state.chrome.storage.session.set).not.toHaveBeenCalled();
    expect(state.chrome.contextMenus.create).not.toHaveBeenCalled();
    expect(state.chrome.contextMenus.update).not.toHaveBeenCalled();
    expect(state.chrome.contextMenus.remove).not.toHaveBeenCalled();
    expect(state.chrome.contextMenus.removeAll).not.toHaveBeenCalled();
  });

  it.each([
    ["退避されたキー", ["textTemplates"], "退避した文面"],
    ["退避していないキー", [], "sync の文面"],
  ])(
    "refreshes menus from a local change of %s only when it is marked",
    async (_name, marker, expected) => {
      const template = (title: string) => ({
        content: title,
        hidden: false,
        id: "template:wiring",
        title,
      });
      state.syncValues.textTemplates = [template("sync の文面")];
      await importBackgroundAndAwaitRecovery();
      const localValues: Record<string, unknown> = {
        __storage_fallback_keys__: marker,
        textTemplates: [template("退避した文面")],
      };
      state.chrome.storage.local.get = vi.fn(
        (keys: string[], callback: (items: unknown) => void) => {
          callback(
            Object.fromEntries(
              keys
                .filter((key) => key in localValues)
                .map((key) => [key, localValues[key]])
            )
          );
        }
      );
      const registry = await import("@/background/context_menu_registry");
      const refresh = vi.spyOn(registry, "scheduleRefreshContextMenus");

      for (const [listener] of state.chrome.storage.onChanged.addListener.mock
        .calls) {
        listener({ textTemplates: { newValue: [] } }, "local");
      }
      await new Promise((resolve) => setTimeout(resolve, 0));
      await refresh.mock.results[0]?.value;

      expect(refresh).toHaveBeenCalledTimes(marker.length);
      expect([...state.menus.values()].map(({ title }) => title)).toContain(
        expected
      );
    }
  );

  it.each(["missing", "empty"] as const)(
    "recovers a partial menu after background import with a %s snapshot",
    async (snapshotState) => {
      const engines = setCustomSettings(state);
      const registry = await import("@/background/context_menu_registry");
      await expect(registry.refreshContextMenus()).resolves.toBe(true);
      const rootsBefore = menuIds(state, CONTEXT_MENU_ROOT_ID);
      const templateChildrenBefore = menuIds(
        state,
        CONTEXT_MENU_TEMPLATE_ROOT_ID
      );

      state.syncValues.contextActions = [
        {
          id: "action:primary",
          kind: "text",
          prompt: "First",
          title: "Primary",
        },
        {
          id: "action:secondary",
          kind: "text",
          prompt: "Second",
          title: "Secondary",
        },
        { id: "action:new", kind: "text", prompt: "New", title: "New action" },
      ];
      state.syncValues.searchEngines = [
        { ...engines[0], name: "Alpha recovered" },
        engines[1],
      ];
      clearMenuCalls(state);
      state.chrome.contextMenus.create.mockImplementationOnce(
        (
          _properties: chrome.contextMenus.CreateProperties,
          callback?: () => void
        ) => {
          state.chrome.runtime.lastError = {
            message: "simulated Service Worker interruption",
          };
          callback?.();
          state.chrome.runtime.lastError = null;
        }
      );
      await expect(registry.refreshContextMenus()).resolves.toBe(false);

      expect(state.chrome.contextMenus.update).toHaveBeenCalledWith(
        `${CONTEXT_MENU_SEARCH_PREFIX}engine:alpha`,
        expect.objectContaining({ title: "Alpha recovered" }),
        expect.any(Function)
      );
      expect(state.chrome.contextMenus.create).toHaveBeenCalledTimes(1);
      expect(state.menus.has(CONTEXT_MENU_TEMPLATE_ROOT_ID)).toBe(false);
      expect(state.chrome.storage.session.remove).toHaveBeenCalledWith(
        "contextMenuRegistrySnapshot"
      );

      if (snapshotState === "empty") {
        await state.chrome.storage.session.set({
          contextMenuRegistrySnapshot: [],
        });
      }

      vi.resetModules();
      clearMenuCalls(state);
      clearStorageCalls(state);
      const newActionId = `${CONTEXT_MENU_ACTION_PREFIX}action:new`;
      const expectedRoots = rootsBefore.flatMap((id) =>
        id === CONTEXT_MENU_CUSTOM_SEPARATOR_ID ? [newActionId, id] : [id]
      );
      await import("@/background.ts");
      await vi.waitFor(() => {
        expect(menuIds(state, CONTEXT_MENU_ROOT_ID)).toEqual(expectedRoots);
        expect(menuIds(state, CONTEXT_MENU_TEMPLATE_ROOT_ID)).toEqual(
          templateChildrenBefore
        );
      });
      expect(
        state.menus.get(`${CONTEXT_MENU_TEMPLATE_PREFIX}template:custom`)
      ).toMatchObject({ title: "Custom template" });
      expect(state.chrome.storage.sync.get).toHaveBeenCalled();
      expect(state.chrome.contextMenus.removeAll).toHaveBeenCalledTimes(1);
      expect(state.chrome.contextMenus.create).toHaveBeenCalledWith(
        expect.objectContaining({ id: newActionId }),
        expect.any(Function)
      );
    }
  );

  it("reorders context actions without removeAll and rebuilds template children", async () => {
    setCustomSettings(state);
    state.syncValues.contextActions = [
      REORDERABLE_ACTIONS.a,
      REORDERABLE_ACTIONS.b,
      REORDERABLE_ACTIONS.c,
    ];
    const { refreshContextMenus } = await import(
      "@/background/context_menu_registry"
    );
    await expect(refreshContextMenus()).resolves.toBe(true);
    const rootsBefore = menuIds(state, CONTEXT_MENU_ROOT_ID);
    const templateChildrenBefore = menuIds(
      state,
      CONTEXT_MENU_TEMPLATE_ROOT_ID
    );

    state.syncValues.contextActions = [
      REORDERABLE_ACTIONS.b,
      REORDERABLE_ACTIONS.a,
      REORDERABLE_ACTIONS.c,
    ];
    clearMenuCalls(state);
    await expect(refreshContextMenus()).resolves.toBe(true);

    const actionA = `${CONTEXT_MENU_ACTION_PREFIX}action:a`;
    const actionB = `${CONTEXT_MENU_ACTION_PREFIX}action:b`;
    const actionAIndex = rootsBefore.indexOf(actionA);
    expect(menuIds(state, CONTEXT_MENU_ROOT_ID)).toEqual([
      ...rootsBefore.slice(0, actionAIndex),
      actionB,
      actionA,
      ...rootsBefore.slice(actionAIndex + 2),
    ]);
    expect(menuIds(state, CONTEXT_MENU_TEMPLATE_ROOT_ID)).toEqual(
      templateChildrenBefore
    );
    expect(state.chrome.contextMenus.create).toHaveBeenCalledWith(
      expect.objectContaining({
        id: templateChildrenBefore[0],
        parentId: CONTEXT_MENU_TEMPLATE_ROOT_ID,
      }),
      expect.any(Function)
    );
    expect(state.chrome.contextMenus.removeAll).not.toHaveBeenCalled();
  });

  it("updates, inserts, skips target-only changes, and removes deleted items", async () => {
    const initialEngines = setCustomSettings(state);
    const { refreshContextMenus } = await import(
      "@/background/context_menu_registry"
    );
    await refreshContextMenus();
    const originalRoots = menuIds(state, CONTEXT_MENU_ROOT_ID);
    const renamedEngines = [
      {
        ...initialEngines[0],
        name: "Alpha renamed",
        urlTemplate: "https://new.example/?q={query}",
      },
      initialEngines[1],
      {
        enabled: true,
        id: "engine:gamma",
        name: "Gamma",
        urlTemplate: "https://gamma.example/?q={query}",
      },
    ];
    Object.assign(state.syncValues, {
      contextActions: [
        {
          id: "action:primary",
          kind: "text",
          prompt: "Changed target",
          title: "Primary renamed",
        },
        {
          id: "action:secondary",
          kind: "text",
          prompt: "Second",
          title: "Secondary",
        },
        {
          id: "action:new",
          kind: "text",
          prompt: "New",
          title: "New action",
        },
      ],
      searchEngineGroups: [
        {
          enabled: true,
          engineIds: ["engine:beta"],
          id: "group:custom",
          name: "Batch renamed",
        },
      ],
      searchEngines: renamedEngines,
      textTemplates: [
        {
          content: "Template content",
          hidden: false,
          id: "template:custom",
          title: "Template renamed",
        },
      ],
    });
    clearMenuCalls(state);
    await expect(refreshContextMenus()).resolves.toBe(true);

    expect(state.chrome.contextMenus.removeAll).not.toHaveBeenCalled();
    expect(state.chrome.contextMenus.create).toHaveBeenCalledWith(
      expect.objectContaining({
        id: `${CONTEXT_MENU_ACTION_PREFIX}action:new`,
      }),
      expect.any(Function)
    );
    expect(state.chrome.contextMenus.update).toHaveBeenCalledWith(
      `${CONTEXT_MENU_SEARCH_PREFIX}engine:alpha`,
      expect.objectContaining({ title: "Alpha renamed" }),
      expect.any(Function)
    );
    expect(state.chrome.contextMenus.update).toHaveBeenCalledWith(
      `${CONTEXT_MENU_ACTION_PREFIX}action:primary`,
      expect.objectContaining({ title: "Primary renamed" }),
      expect.any(Function)
    );
    expect(state.chrome.contextMenus.update).toHaveBeenCalledWith(
      `${CONTEXT_MENU_BATCH_SEARCH_PREFIX}group:custom`,
      expect.objectContaining({ title: "Batch renamed" }),
      expect.any(Function)
    );
    expect(state.menus.get("mbu-template:template:custom")?.title).toBe(
      "Template renamed"
    );
    expect(
      state.chrome.contextMenus.update.mock.calls.every(
        ([, properties]) => !Object.hasOwn(properties, "parentId")
      )
    ).toBe(true);
    const newActionId = `${CONTEXT_MENU_ACTION_PREFIX}action:new`;
    const rootsAfterInsert = menuIds(state, CONTEXT_MENU_ROOT_ID);
    expect(rootsAfterInsert).toEqual(
      originalRoots.flatMap((id) =>
        id === CONTEXT_MENU_CUSTOM_SEPARATOR_ID ? [newActionId, id] : [id]
      )
    );
    expect(rootsAfterInsert.indexOf(newActionId)).toBe(
      rootsAfterInsert.indexOf(CONTEXT_MENU_CUSTOM_SEPARATOR_ID) - 1
    );
    expect(menuIds(state, CONTEXT_MENU_SEARCH_PARENT_ID)).toEqual([
      `${CONTEXT_MENU_SEARCH_PREFIX}engine:alpha`,
      `${CONTEXT_MENU_SEARCH_PREFIX}engine:beta`,
      `${CONTEXT_MENU_SEARCH_PREFIX}engine:gamma`,
    ]);

    Object.assign(state.syncValues, {
      contextActions: [
        {
          id: "action:primary",
          kind: "text",
          prompt: "Target only",
          title: "Primary renamed",
        },
        {
          id: "action:secondary",
          kind: "text",
          prompt: "Second",
          title: "Secondary",
        },
        {
          id: "action:new",
          kind: "text",
          prompt: "New",
          title: "New action",
        },
      ],
      searchEngineGroups: [
        {
          enabled: true,
          engineIds: ["engine:alpha"],
          id: "group:custom",
          name: "Batch renamed",
        },
      ],
      searchEngines: renamedEngines.map((engine) =>
        engine.id === "engine:alpha"
          ? { ...engine, urlTemplate: "https://target-only.example/?q={query}" }
          : engine
      ),
    });
    clearMenuCalls(state);
    state.chrome.storage.session.remove.mockClear();
    state.chrome.storage.session.set.mockClear();
    await expect(refreshContextMenus()).resolves.toBe(true);
    expect(state.chrome.contextMenus.create).not.toHaveBeenCalled();
    expect(state.chrome.contextMenus.update).not.toHaveBeenCalled();
    expect(state.chrome.contextMenus.remove).not.toHaveBeenCalled();
    expect(state.chrome.contextMenus.removeAll).not.toHaveBeenCalled();
    expect(state.chrome.storage.session.remove).not.toHaveBeenCalled();
    expect(state.chrome.storage.session.set).not.toHaveBeenCalled();

    Object.assign(state.syncValues, {
      contextActions: [
        {
          id: "action:secondary",
          kind: "text",
          prompt: "Second",
          title: "Secondary",
        },
        {
          id: "action:new",
          kind: "text",
          prompt: "New",
          title: "New action",
        },
      ],
      searchEngineGroups: [
        {
          enabled: false,
          engineIds: ["engine:alpha"],
          id: "group:custom",
          name: "Batch renamed",
        },
      ],
      searchEngines: [renamedEngines[0], renamedEngines[2]],
    });
    clearMenuCalls(state);
    await expect(refreshContextMenus()).resolves.toBe(true);

    expect(state.chrome.contextMenus.removeAll).not.toHaveBeenCalled();
    expect(state.chrome.contextMenus.remove).toHaveBeenCalledWith(
      `${CONTEXT_MENU_SEARCH_PREFIX}engine:beta`,
      expect.any(Function)
    );
    expect(state.chrome.contextMenus.remove).toHaveBeenCalledWith(
      CONTEXT_MENU_BATCH_SEARCH_PARENT_ID,
      expect.any(Function)
    );
    expect(menuIds(state, CONTEXT_MENU_SEARCH_PARENT_ID)).toEqual([
      `${CONTEXT_MENU_SEARCH_PREFIX}engine:alpha`,
      `${CONTEXT_MENU_SEARCH_PREFIX}engine:gamma`,
    ]);
    expect(menuIds(state, CONTEXT_MENU_ROOT_ID)).toEqual(
      originalRoots
        .filter(
          (id) =>
            id !== CONTEXT_MENU_BATCH_SEARCH_PARENT_ID &&
            id !== `${CONTEXT_MENU_ACTION_PREFIX}action:primary`
        )
        .flatMap((id) =>
          id === CONTEXT_MENU_CUSTOM_SEPARATOR_ID ? [newActionId, id] : [id]
        )
    );
  });

  it.each(["missing update", "missing remove"] as const)(
    "recovers from a %s error through the refresh queue",
    async (failure) => {
      const initialEngines = setCustomSettings(state);
      const { scheduleRefreshContextMenus } = await import(
        "@/background/context_menu_registry"
      );
      await scheduleRefreshContextMenus();
      state.menus.delete(`${CONTEXT_MENU_SEARCH_PREFIX}engine:alpha`);
      state.syncValues.searchEngines =
        failure === "missing update"
          ? [
              { ...initialEngines[0], name: "Alpha recovered" },
              initialEngines[1],
            ]
          : [initialEngines[1]];
      clearMenuCalls(state);
      await scheduleRefreshContextMenus();

      expect(state.chrome.contextMenus.removeAll).toHaveBeenCalledTimes(1);
      expect(state.menus.has(`${CONTEXT_MENU_SEARCH_PREFIX}engine:alpha`)).toBe(
        failure === "missing update"
      );
      if (failure === "missing update") {
        expect(
          state.menus.get(`${CONTEXT_MENU_SEARCH_PREFIX}engine:alpha`)?.title
        ).toBe("Alpha recovered");
      }
    }
  );

  it("removes the retired Notion clip menu from a menu registered before its removal", async () => {
    const snapshotKey = "contextMenuRegistrySnapshot";
    const registry = await import("@/background/context_menu_registry");
    await registry.refreshContextMenus();
    const currentRoots = menuIds(state, CONTEXT_MENU_ROOT_ID);
    const legacyItems = [
      {
        contexts: ["page", "selection", "editable", "link"],
        id: "mbu-notion-clip",
        parentId: CONTEXT_MENU_ROOT_ID,
        title: "Notion に保存",
      },
      {
        contexts: ["page", "selection", "editable", "link"],
        id: "mbu-separator:notion",
        parentId: CONTEXT_MENU_ROOT_ID,
        type: "separator",
      },
    ];
    for (const item of legacyItems) {
      state.chrome.contextMenus.create(item);
    }
    const stored = await state.chrome.storage.session.get(snapshotKey);
    const [rootItem, ...childItems] = stored[snapshotKey];
    await state.chrome.storage.session.set({
      [snapshotKey]: [rootItem, ...legacyItems, ...childItems],
    });
    expect(menuIds(state, CONTEXT_MENU_ROOT_ID)).toEqual([
      ...currentRoots,
      ...legacyItems.map((item) => item.id),
    ]);

    vi.resetModules();
    clearMenuCalls(state);
    const updated = await import("@/background/context_menu_registry");
    await expect(updated.refreshContextMenus()).resolves.toBe(true);

    expect(menuIds(state, CONTEXT_MENU_ROOT_ID)).toEqual(currentRoots);
    expect(state.chrome.contextMenus.remove).toHaveBeenCalledWith(
      "mbu-notion-clip",
      expect.any(Function)
    );
    expect(state.chrome.contextMenus.remove).toHaveBeenCalledWith(
      "mbu-separator:notion",
      expect.any(Function)
    );
    expect(state.chrome.contextMenus.removeAll).not.toHaveBeenCalled();
  });

  it("rejects duplicate desired IDs before session or Chrome menu writes", async () => {
    setCustomSettings(state);
    state.syncValues.contextActions = [
      { id: "action:duplicate", kind: "text", prompt: "First", title: "First" },
      {
        id: "action:duplicate",
        kind: "text",
        prompt: "Second",
        title: "Second",
      },
    ];
    const { refreshContextMenus } = await import(
      "@/background/context_menu_registry"
    );

    await expect(refreshContextMenus()).resolves.toBe(false);
    expect(state.chrome.storage.session.get).not.toHaveBeenCalled();
    expect(state.chrome.storage.session.remove).not.toHaveBeenCalled();
    expect(state.chrome.storage.session.set).not.toHaveBeenCalled();
    expect(state.chrome.contextMenus.create).not.toHaveBeenCalled();
    expect(state.chrome.contextMenus.removeAll).not.toHaveBeenCalled();
  });
});
