import type { JSDOM } from "jsdom";
import { act } from "react";
import type { Root } from "react-dom/client";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vite-plus/test";
import type { PopupPaneBaseProps } from "@/popup/panes/types";
import { useSearchGroupsState } from "@/popup/panes/useSearchGroupsState";
import { createPopupStorage } from "@/popup/runtime_storage";
import {
  DEFAULT_SEARCH_ENGINE_GROUPS,
  normalizeSearchEngineGroups,
} from "@/search_engine_groups";
import {
  BUILTIN_SEARCH_ENGINE_IDS,
  DEFAULT_SEARCH_ENGINES,
} from "@/search_engines";
import { flush } from "../helpers/async";
import { createPopupDom } from "../helpers/popupDom";
import { createPopupStateHookMount } from "../helpers/popupStateHook";
import {
  type createNotifierStub,
  createSyncStorageStub,
  type PopupSyncStorageStub,
} from "../helpers/popupSyncStorageStub";
import { installSettingsStorage } from "../helpers/settingsStorage";

(
  globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

type SearchGroupsProbe = ReturnType<typeof useSearchGroupsState>;

const Probe = (props: {
  output: { current: SearchGroupsProbe | null };
  notify: ReturnType<typeof createNotifierStub>;
  runtime: PopupPaneBaseProps["runtime"];
}): null => {
  props.output.current = useSearchGroupsState({
    notify: props.notify,
    runtime: props.runtime,
  });
  return null;
};

const mountHook = createPopupStateHookMount(Probe);

async function unmountHook(params: { dom: JSDOM; root: Root }): Promise<void> {
  await act(async () => {
    await params.root.unmount();
    await flush(params.dom.window);
  });
}

function createDefaultStorageStub(): PopupSyncStorageStub {
  return createSyncStorageStub({
    searchEngineGroups: [...DEFAULT_SEARCH_ENGINE_GROUPS],
    searchEngines: [...DEFAULT_SEARCH_ENGINES],
  });
}

describe("popup search groups state across two instances (onChanged rehydration)", () => {
  let dom: JSDOM;

  beforeEach(() => {
    vi.resetModules();
    dom = createPopupDom("chrome-extension://test/popup.html#pane-actions");
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    dom.window.close();
  });

  it("keeps the last deletion across sync and reopening until reset", async () => {
    const [group] = DEFAULT_SEARCH_ENGINE_GROUPS;
    const storageStub = createSyncStorageStub({ searchEngineGroups: [group] });
    vi.stubGlobal("chrome", { storage: { onChanged: storageStub.onChanged } });
    const first = await mountHook({ dom, storageStub });
    const second = await mountHook({ dom, storageStub });

    await act(async () => first.output.current?.removeGroup(group.id));
    expect(first.output.current?.groups).toEqual([]);
    expect(second.output.current?.groups).toEqual([]);
    await unmountHook({ dom, root: first.root });
    await unmountHook({ dom, root: second.root });

    const { output, root } = await mountHook({ dom, storageStub });
    expect(output.current?.groups).toEqual([]);
    await act(async () => output.current?.setNewGroupNameInput("追加"));
    await act(async () => output.current?.addNewGroup());
    expect(storageStub.store.searchEngineGroups).toEqual([
      expect.objectContaining({ name: "追加" }),
    ]);
    await act(async () => output.current?.resetToDefaults());
    expect(storageStub.store.searchEngineGroups).toEqual(
      DEFAULT_SEARCH_ENGINE_GROUPS
    );
    await unmountHook({ dom, root });
  });

  it("uses default groups for a missing key but respects empty engines", async () => {
    const storageStub = createSyncStorageStub({ searchEngines: [] });
    const { output, root } = await mountHook({ dom, storageStub });
    expect(output.current?.groups).toEqual(DEFAULT_SEARCH_ENGINE_GROUPS);
    expect(output.current?.engines).toEqual([]);
    await unmountHook({ dom, root });
  });

  it("propagates one instance's save into the other without silent revert", async () => {
    const storageStub = createDefaultStorageStub();
    vi.stubGlobal("chrome", { storage: { onChanged: storageStub.onChanged } });

    const first = await mountHook({ dom, storageStub });
    const second = await mountHook({ dom, storageStub });

    const [shopping, deep, trend] = DEFAULT_SEARCH_ENGINE_GROUPS;
    await act(async () => {
      await first.output.current?.toggleGroupEnabled(shopping.id, false);
      await flush(dom.window);
    });

    expect(second.output.current?.groups).toEqual([
      { ...shopping, enabled: false },
      deep,
      trend,
    ]);

    await act(async () => {
      second.output.current?.startEditingGroupName(trend);
      second.output.current?.setEditingNameValue("お買物改");
      await flush(dom.window);
    });
    await act(async () => {
      await second.output.current?.saveGroupName(trend.id);
      await flush(dom.window);
    });

    const expected = [
      { ...shopping, enabled: false },
      deep,
      { ...trend, name: "お買物改" },
    ];
    expect(
      normalizeSearchEngineGroups(storageStub.store.searchEngineGroups)
    ).toEqual(expected);
    expect(first.output.current?.groups).toEqual(expected);
    expect(second.output.current?.groups).toEqual(expected);

    await unmountHook({ dom, root: first.root });
    await unmountHook({ dom, root: second.root });
  });

  it("keeps both mutations when two instances mutate concurrently", async () => {
    const storageStub = createSyncStorageStub({
      searchEngineGroups: [...DEFAULT_SEARCH_ENGINE_GROUPS],
      searchEngines: [...DEFAULT_SEARCH_ENGINES],
    });
    vi.stubGlobal("chrome", { storage: { onChanged: storageStub.onChanged } });

    const first = await mountHook({ dom, storageStub });
    const second = await mountHook({ dom, storageStub });

    await act(async () => {
      second.output.current?.startEditingGroupName(
        DEFAULT_SEARCH_ENGINE_GROUPS[1]
      );
      second.output.current?.setEditingNameValue("お買物改");
      await flush(dom.window);
    });

    const [shopping, deep, trend] = DEFAULT_SEARCH_ENGINE_GROUPS;
    await act(async () => {
      const toggle = first.output.current?.toggleGroupEnabled(
        shopping.id,
        false
      );
      const save = second.output.current?.saveGroupName(deep.id);
      await Promise.all([
        toggle ?? Promise.resolve(),
        save ?? Promise.resolve(),
      ]);
      await flush(dom.window);
    });

    const expected = [
      { ...shopping, enabled: false },
      { ...deep, name: "お買物改" },
      trend,
    ];
    expect(
      normalizeSearchEngineGroups(storageStub.store.searchEngineGroups)
    ).toEqual(expected);
    expect(first.output.current?.groups).toEqual(expected);

    await unmountHook({ dom, root: first.root });
    await unmountHook({ dom, root: second.root });
  });

  it("keeps a concurrent group toggle when another instance reorders", async () => {
    const storageStub = createDefaultStorageStub();
    vi.stubGlobal("chrome", { storage: { onChanged: storageStub.onChanged } });

    const first = await mountHook({ dom, storageStub });
    const second = await mountHook({ dom, storageStub });

    const [shopping, deep, trend] = DEFAULT_SEARCH_ENGINE_GROUPS;
    const staleForDrag = [...DEFAULT_SEARCH_ENGINE_GROUPS];
    await act(async () => {
      const toggle = first.output.current?.toggleGroupEnabled(
        shopping.id,
        false
      );
      const reorder = second.output.current?.handleReorder([
        staleForDrag[1],
        staleForDrag[0],
        staleForDrag[2],
      ]);
      await Promise.all([
        toggle ?? Promise.resolve(),
        reorder ?? Promise.resolve(),
      ]);
      await flush(dom.window);
    });

    const expected = [
      { ...deep },
      { ...shopping, enabled: false },
      { ...trend },
    ];
    expect(
      normalizeSearchEngineGroups(storageStub.store.searchEngineGroups)
    ).toEqual(expected);
    expect(first.output.current?.groups).toEqual(expected);
    expect(second.output.current?.groups).toEqual(expected);

    await unmountHook({ dom, root: first.root });
    await unmountHook({ dom, root: second.root });
  });

  it("rebases a save onto the latest storage after events skipped during editing", async () => {
    const storageStub = createDefaultStorageStub();
    vi.stubGlobal("chrome", { storage: { onChanged: storageStub.onChanged } });

    const first = await mountHook({ dom, storageStub });
    const second = await mountHook({ dom, storageStub });

    const [shopping, deep, trend] = DEFAULT_SEARCH_ENGINE_GROUPS;
    await act(async () => {
      second.output.current?.startEditingGroupName(trend);
      second.output.current?.setEditingNameValue("お買物改");
      await flush(dom.window);
    });

    await act(async () => {
      await first.output.current?.toggleGroupEnabled(shopping.id, false);
      await flush(dom.window);
    });

    await act(async () => {
      await second.output.current?.saveGroupName(trend.id);
      await flush(dom.window);
    });

    const expected = [
      { ...shopping, enabled: false },
      deep,
      { ...trend, name: "お買物改" },
    ];
    expect(storageStub.store.searchEngineGroups).toEqual(expected);

    await unmountHook({ dom, root: first.root });
    await unmountHook({ dom, root: second.root });
  });

  it("does not replace the list while a group name is being edited", async () => {
    const storageStub = createDefaultStorageStub();
    vi.stubGlobal("chrome", { storage: { onChanged: storageStub.onChanged } });

    const { output, root } = await mountHook({ dom, storageStub });

    await act(async () => {
      output.current?.startEditingGroupName(DEFAULT_SEARCH_ENGINE_GROUPS[0]);
      output.current?.setEditingNameValue("editing");
      await flush(dom.window);
    });

    const foreignGroups = [
      {
        enabled: true,
        engineIds: [BUILTIN_SEARCH_ENGINE_IDS.GOOGLE],
        id: "group:foreign",
        name: "外部",
      },
    ];
    await act(async () => {
      await storageStub.set({ searchEngineGroups: foreignGroups });
      await flush(dom.window);
    });

    expect(output.current?.groups).toEqual(DEFAULT_SEARCH_ENGINE_GROUPS);

    await act(async () => {
      output.current?.cancelEditingGroupName();
      await storageStub.set({
        searchEngineGroups: [
          {
            enabled: true,
            engineIds: [BUILTIN_SEARCH_ENGINE_IDS.GOOGLE],
            id: "group:later",
            name: "後発",
          },
        ],
      });
      await flush(dom.window);
    });

    expect(output.current?.groups).toEqual([
      {
        enabled: true,
        engineIds: [BUILTIN_SEARCH_ENGINE_IDS.GOOGLE],
        id: "group:later",
        name: "後発",
      },
    ]);

    await unmountHook({ dom, root });
  });
});

describe("popup groups state with a fallback copy in local storage", () => {
  let dom: JSDOM;

  beforeEach(() => {
    vi.resetModules();
    dom = createPopupDom("chrome-extension://test/popup.html#pane-actions");
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    dom.window.close();
  });

  async function mountWithFallback() {
    const [first, second] = DEFAULT_SEARCH_ENGINE_GROUPS;
    const synced = [{ ...first, name: "synced" }];
    const fallback = [{ ...second, name: "fallback" }];
    const defaults = DEFAULT_SEARCH_ENGINE_GROUPS;

    const storage = installSettingsStorage();
    Object.assign(chrome.storage.onChanged, { removeListener: vi.fn() });
    storage.seed("sync", { searchEngineGroups: synced });
    storage.seed("local", {
      __storage_fallback_keys__: ["searchEngineGroups"],
      searchEngineGroups: fallback,
    });
    const { output, root } = await mountHook({
      dom,
      storageStub: {
        ...createSyncStorageStub({}),
        get: createPopupStorage(true).storageSyncGet,
      },
    });
    const [listener] = vi.mocked(chrome.storage.onChanged.addListener).mock
      .calls[0] ?? [undefined];
    const emit = async (
      changes: Record<string, chrome.storage.StorageChange>,
      area: "local" | "sync"
    ): Promise<void> => {
      await act(async () => {
        listener?.(changes, area);
        await flush(dom.window);
      });
    };
    const removeFallback = async (): Promise<void> => {
      storage.areas.local.clear();
      await emit({ searchEngineGroups: { oldValue: fallback } }, "local");
    };
    return {
      defaults,
      emit,
      fallback,
      output,
      removeFallback,
      root,
      storage,
      synced,
    };
  }

  it("keeps the fallback value when a sync change arrives", async () => {
    const { emit, fallback, output, root, synced } = await mountWithFallback();

    await emit({ searchEngineGroups: { newValue: synced } }, "sync");

    expect(output.current?.groups).toEqual(fallback);
    await unmountHook({ dom, root });
  });

  it("shows the sync value after the fallback copy is removed", async () => {
    const { output, removeFallback, root, synced } = await mountWithFallback();

    await removeFallback();

    expect(output.current?.groups).toEqual(synced);
    await unmountHook({ dom, root });
  });

  it("shows the defaults when no sync value remains", async () => {
    const { defaults, output, removeFallback, root, storage } =
      await mountWithFallback();
    storage.areas.sync.clear();

    await removeFallback();

    expect(output.current?.groups).toEqual(defaults);
    await unmountHook({ dom, root });
  });

  it("keeps the current value when it cannot be read again", async () => {
    const { fallback, output, removeFallback, root, storage } =
      await mountWithFallback();
    storage.control.shouldFail = ({ area, op }) =>
      area === "sync" && op === "get";

    await removeFallback();

    expect(output.current?.groups).toEqual(fallback);
    await unmountHook({ dom, root });
  });
});
