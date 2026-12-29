import { Result } from "@praha/byethrow";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, onTestFinished, vi } from "vite-plus/test";
import { DEFAULT_CONTEXT_ACTIONS } from "@/context_actions";
import { ActionsPane } from "@/popup/panes/ActionsPane";
import { SearchEnginesPane } from "@/popup/panes/SearchEnginesPane";
import { DEFAULT_SEARCH_ENGINES } from "@/search_engines";
import type { SyncStorageData } from "@/storage/types";
import {
  createNotifierStub,
  createPopupRuntimeStub,
  createSyncStorageStub,
} from "../helpers/popupSyncStorageStub";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

describe.each([
  {
    defaults: DEFAULT_CONTEXT_ACTIONS,
    item: `[data-action-id="${DEFAULT_CONTEXT_ACTIONS[0].id}"]`,
    key: "contextActions",
    Pane: ActionsPane,
    reset: "action-editor-reset",
  },
  {
    defaults: DEFAULT_SEARCH_ENGINES,
    item: `[data-testid="engine-enabled-${DEFAULT_SEARCH_ENGINES[0].id}"]`,
    key: "searchEngines",
    Pane: SearchEnginesPane,
    reset: "reset-search-engines",
  },
] as const)("$key", ({ Pane, reset, item, key, defaults }) => {
  async function mount(initial: Partial<SyncStorageData>, fail = false) {
    const storage = createSyncStorageStub(initial);
    const get = vi.fn(storage.get);
    if (fail) {
      get.mockResolvedValueOnce(Result.fail("read failed"));
    }
    const runtime = createPopupRuntimeStub({
      storageSyncGet: get,
      storageSyncSet: vi.fn(storage.set),
    });
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    await act(async () =>
      root.render(
        <Pane
          navigate={vi.fn()}
          notify={createNotifierStub()}
          runtime={runtime}
        />
      )
    );
    onTestFinished(async () => {
      await act(async () => root.unmount());
      container.remove();
    });
    return { container, runtime, storage };
  }

  it("読込失敗時は保存せず、再読み込み後に保存済みの一覧を編集できる", async () => {
    const initial = {
      contextActions: [{ ...DEFAULT_CONTEXT_ACTIONS[0], title: "保存済み" }],
      searchEngines: [{ ...DEFAULT_SEARCH_ENGINES[0], name: "保存済み" }],
    };
    const { container, storage, runtime } = await mount(initial, true);
    const selector = `[data-testid="${reset}"]`;
    expect(runtime.storageSyncSet).not.toHaveBeenCalled();
    expect(container.querySelector(selector)).toBeNull();
    expect(container.querySelector('[role="alert"]')).toBeTruthy();
    await act(async () => container.querySelector("button")?.click());
    expect(container.textContent).toContain("保存済み");
    expect(container.contains(document.activeElement)).toBe(true);
    await act(async () =>
      container.querySelector<HTMLButtonElement>(selector)?.click()
    );
    expect(storage.store[key]).toEqual(defaults);
  });

  it.each([true, false])(
    "未登録の場合だけ既定値を表示する（未登録=%s）",
    async (missing) => {
      const { container, runtime } = await mount(
        missing ? {} : { contextActions: [], searchEngines: [] }
      );
      expect(Boolean(container.querySelector(item))).toBe(missing);
      expect(runtime.storageSyncSet).not.toHaveBeenCalled();
    }
  );
});
