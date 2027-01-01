import { act, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  onTestFinished,
  vi,
} from "vite-plus/test";
import { useActionEditor } from "@/popup/panes/actions/useActionEditor";
import { useActions } from "@/popup/panes/actions/useActions";
import { useCalendarTargets } from "@/popup/panes/calendar/useCalendarTargets";
import { useSearchEnginesController } from "@/popup/panes/search-engines/useSearchEnginesController";
import { TablePane } from "@/popup/panes/TablePane";
import { useTemplatesState } from "@/popup/panes/templates/useTemplatesState";
import type { PopupPaneBaseProps } from "@/popup/panes/types";
import { useSearchGroupsState } from "@/popup/panes/useSearchGroupsState";
import { DEFAULT_SEARCH_ENGINES } from "@/search_engines";
import type { SyncStorageData } from "@/storage/types";
import { flush } from "../helpers/async";
import { inputValue } from "../helpers/forms";
import {
  createNotifierStub,
  createPopupRuntimeStub,
  createSyncStorageStub,
  type PopupSyncStorageStub,
} from "../helpers/popupSyncStorageStub";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const [builtinEngine, secondEngine] = DEFAULT_SEARCH_ENGINES;
const importedEngine = {
  enabled: true,
  id: "custom:imported",
  name: "取り込んだ検索",
  urlTemplate: "https://imported.example.com/?q={query}",
};
const localAction = {
  id: "custom:local",
  kind: "text" as const,
  prompt: "手元の指示",
  title: "手元",
};
const importedAction = {
  id: "custom:imported",
  kind: "text" as const,
  prompt: "取り込んだ指示",
  title: "取り込み",
};
const localTemplate = {
  content: "a",
  hidden: false,
  id: "template:a",
  title: "A",
};
const otherTemplate = {
  content: "b",
  hidden: false,
  id: "template:b",
  title: "B",
};
const importedTemplate = {
  content: "c",
  hidden: false,
  id: "template:c",
  title: "C",
};
const localGroup = {
  enabled: true,
  engineIds: [builtinEngine.id],
  id: "group:a",
  name: "A",
};
const otherGroup = { ...localGroup, id: "group:b", name: "B" };
const importedGroup = { ...localGroup, id: "group:c", name: "C" };

function createStorage(
  initial: Partial<SyncStorageData>
): PopupSyncStorageStub {
  const storage = createSyncStorageStub(initial);
  vi.stubGlobal("chrome", { storage: { onChanged: storage.onChanged } });
  return storage;
}

// 取り込みの通知が画面へ届く前に操作した状況を作る
function replaceSilently(
  storage: PopupSyncStorageStub,
  items: Partial<SyncStorageData>
): void {
  Object.assign(storage.store, items);
}

async function replaceWithEvent(
  storage: PopupSyncStorageStub,
  items: Partial<SyncStorageData>
): Promise<void> {
  await act(async () => {
    await storage.set(items);
    await flush(window);
  });
}

async function run(action: () => unknown): Promise<void> {
  await act(async () => {
    await action();
    await flush(window);
  });
}

async function render(element: ReactNode): Promise<HTMLElement> {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  await run(() => root.render(element));
  onTestFinished(async () => {
    await act(async () => root.unmount());
    container.remove();
  });
  return container;
}

async function mountHook<T>(
  useHook: (props: PopupPaneBaseProps) => T,
  storage: PopupSyncStorageStub,
  storageSyncSet = storage.set
) {
  const notify = createNotifierStub();
  const runtime = createPopupRuntimeStub({
    storageSyncGet: storage.get,
    storageSyncSet,
  });
  const output: { current: T | null } = { current: null };
  const Probe = (): null => {
    output.current = useHook({ notify, runtime });
    return null;
  };
  await render(<Probe />);
  const hook = (): T => {
    if (output.current === null) {
      throw new Error("hook is not mounted");
    }
    return output.current;
  };
  return { hook, notify };
}

const storedIds = (items: { id: string }[] | undefined): string[] =>
  (items ?? []).map((item) => item.id);

beforeEach(() => {
  vi.resetModules();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("検索エンジン一覧", () => {
  const initial = { searchEngines: [builtinEngine, secondEngine] };
  const imported = {
    searchEngines: [builtinEngine, secondEngine, importedEngine],
  };

  it("取り込み後の一覧を表示し、入力中の値は残す", async () => {
    const storage = createStorage(initial);
    const { hook } = await mountHook(useSearchEnginesController, storage);
    await run(() => hook().setNameInput("入力中"));

    await replaceWithEvent(storage, imported);

    expect(storedIds(hook().engines)).toContain(importedEngine.id);
    expect(hook().nameInput).toBe("入力中");
  });

  it.each([
    {
      name: "切り替え",
      operate: (hook: ReturnType<typeof useSearchEnginesController>) =>
        hook.toggleEngineEnabled(builtinEngine.id, false),
    },
    {
      name: "削除",
      operate: (hook: ReturnType<typeof useSearchEnginesController>) =>
        hook.removeEngine(secondEngine.id),
    },
    {
      name: "並び替え",
      operate: (hook: ReturnType<typeof useSearchEnginesController>) =>
        hook.handleReorder([secondEngine, builtinEngine]),
    },
  ])("$name しても取り込んだ項目を残す", async ({ operate }) => {
    const storage = createStorage(initial);
    const { hook } = await mountHook(useSearchEnginesController, storage);
    replaceSilently(storage, imported);

    await run(() => operate(hook()));

    expect(storedIds(storage.store.searchEngines)).toContain(importedEngine.id);
  });

  it("追加しても取り込んだ項目を残す", async () => {
    const storage = createStorage(initial);
    const { hook } = await mountHook(useSearchEnginesController, storage);
    await run(() => hook().setNameInput("追加"));
    await run(() => hook().setUrlInput("https://add.example.com/?q={query}"));
    replaceSilently(storage, imported);

    await run(() => hook().addEngine());

    expect(storage.store.searchEngines?.map((engine) => engine.name)).toEqual([
      builtinEngine.name,
      secondEngine.name,
      importedEngine.name,
      "追加",
    ]);
  });
});

describe("コンテキストアクション", () => {
  const useEditor = (props: PopupPaneBaseProps) => {
    const actions = useActions(props);
    const editor = useActionEditor({ ...actions, notify: props.notify });
    return { ...actions, ...editor };
  };
  const initial = { contextActions: [localAction] };
  const imported = { contextActions: [localAction, importedAction] };

  it("取り込み後の一覧を表示し、編集中の内容は残す", async () => {
    const storage = createStorage(initial);
    const { hook } = await mountHook(useEditor, storage);
    await run(() => hook().selectActionForEdit(localAction.id));
    await run(() => hook().setEditorTitle("編集中"));

    await replaceWithEvent(storage, imported);

    expect(storedIds(hook().actions)).toContain(importedAction.id);
    expect(hook().editorTitle).toBe("編集中");
  });

  it("保存しても取り込んだ項目を残す", async () => {
    const storage = createStorage(initial);
    const { hook } = await mountHook(useEditor, storage);
    await run(() => hook().selectActionForEdit(localAction.id));
    await run(() => hook().setEditorTitle("更新"));
    replaceSilently(storage, imported);

    await run(() => hook().saveEditor());

    expect(storage.store.contextActions?.map((action) => action.title)).toEqual(
      ["更新", importedAction.title]
    );
  });

  it("削除しても取り込んだ項目を残す", async () => {
    const storage = createStorage(initial);
    const { hook } = await mountHook(useEditor, storage);
    await run(() => hook().selectActionForEdit(localAction.id));
    replaceSilently(storage, imported);

    await run(() => hook().deleteEditor());

    expect(storedIds(storage.store.contextActions)).toEqual([
      importedAction.id,
    ]);
  });

  it("編集対象が取り込みで消えていた場合は保存せずに知らせる", async () => {
    const storage = createStorage(initial);
    const { hook, notify } = await mountHook(useEditor, storage);
    await run(() => hook().selectActionForEdit(localAction.id));
    await run(() => hook().setEditorTitle("更新"));
    replaceSilently(storage, { contextActions: [importedAction] });

    await run(() => hook().saveEditor());

    expect(storage.store.contextActions).toEqual([importedAction]);
    expect(notify.error).toHaveBeenCalled();
    expect(notify.success).not.toHaveBeenCalled();
    expect(hook().editorTitle).toBe("更新");
  });
});

describe("テンプレート", () => {
  const initial = { textTemplates: [localTemplate, otherTemplate] };
  const imported = {
    textTemplates: [localTemplate, otherTemplate, importedTemplate],
  };

  const renamed = { ...otherTemplate, content: "取り込んだ本文" };

  it("編集をキャンセルすると編集中に届いた一覧を表示する", async () => {
    const storage = createStorage(initial);
    const { hook } = await mountHook(useTemplatesState, storage);
    await run(() => hook().startEdit(localTemplate));
    await replaceWithEvent(storage, {
      textTemplates: [localTemplate, renamed],
    });

    await run(() => hook().cancelEdit());

    expect(hook().templates).toEqual([localTemplate, renamed]);
  });

  it("別の項目の編集へ切り替えると編集中に届いた内容を使う", async () => {
    const storage = createStorage(initial);
    const { hook } = await mountHook(useTemplatesState, storage);
    await run(() => hook().startEdit(localTemplate));
    await replaceWithEvent(storage, {
      textTemplates: [localTemplate, renamed],
    });

    await run(() => hook().startEdit(otherTemplate));

    expect(hook().contentInput).toBe(renamed.content);
  });

  it("編集対象が取り込みで消えていた場合は保存せずに知らせる", async () => {
    const storage = createStorage(initial);
    const { hook, notify } = await mountHook(useTemplatesState, storage);
    await run(() => hook().startEdit(localTemplate));
    replaceSilently(storage, { textTemplates: [importedTemplate] });

    await run(() => hook().saveEdit());

    expect(storage.store.textTemplates).toEqual([importedTemplate]);
    expect(notify.error).toHaveBeenCalled();
    expect(notify.success).not.toHaveBeenCalled();
    expect(hook().editingId).toBe(localTemplate.id);
  });

  it("保存後の読み取りでキーの順が変わっても一度で成功にする", async () => {
    const storage = createStorage(initial);
    const set = vi.fn(async (items: Partial<SyncStorageData>) =>
      storage.set({
        textTemplates: items.textTemplates?.map(
          ({ content, hidden, id, title }) => ({ content, hidden, id, title })
        ),
      })
    );
    const { hook, notify } = await mountHook(useTemplatesState, storage, set);

    await run(() => hook().resetToDefaults());

    expect(set).toHaveBeenCalledTimes(1);
    expect(notify.success).toHaveBeenCalled();
  });

  it("並び替えても取り込んだ項目を残す", async () => {
    const storage = createStorage(initial);
    const { hook } = await mountHook(useTemplatesState, storage);
    replaceSilently(storage, imported);

    await run(() => hook().handleReorder([otherTemplate, localTemplate]));

    expect(storedIds(storage.store.textTemplates)).toEqual([
      otherTemplate.id,
      localTemplate.id,
      importedTemplate.id,
    ]);
  });
});

describe("検索グループ", () => {
  const initial = {
    searchEngineGroups: [localGroup, otherGroup],
    searchEngines: [builtinEngine],
  };

  it("並び替えても取り込んだ項目を残す", async () => {
    const storage = createStorage(initial);
    const { hook } = await mountHook(useSearchGroupsState, storage);
    replaceSilently(storage, {
      searchEngineGroups: [localGroup, otherGroup, importedGroup],
    });

    await run(() => hook().handleReorder([otherGroup, localGroup]));

    expect(storedIds(storage.store.searchEngineGroups)).toEqual([
      otherGroup.id,
      localGroup.id,
      importedGroup.id,
    ]);
  });

  it("グループ名の編集中でも検索エンジンは読み直す", async () => {
    const storage = createStorage(initial);
    const { hook } = await mountHook(useSearchGroupsState, storage);
    await run(() => hook().startEditingGroupName(localGroup));

    await replaceWithEvent(storage, { searchEngines: [importedEngine] });

    expect(storedIds(hook().engines)).toEqual([importedEngine.id]);
    expect(hook().editingNameValue).toBe(localGroup.name);
  });

  const renamedGroup = { ...otherGroup, name: "取り込んだ名前" };

  it("名前の編集をキャンセルすると編集中に届いた一覧を表示する", async () => {
    const storage = createStorage(initial);
    const { hook } = await mountHook(useSearchGroupsState, storage);
    await run(() => hook().startEditingGroupName(localGroup));
    await replaceWithEvent(storage, {
      searchEngineGroups: [localGroup, renamedGroup],
    });

    await run(() => hook().cancelEditingGroupName());

    expect(hook().groups).toEqual([localGroup, renamedGroup]);
  });

  it("名前の編集対象が取り込みで消えていた場合は保存せずに知らせる", async () => {
    const storage = createStorage(initial);
    const { hook, notify } = await mountHook(useSearchGroupsState, storage);
    await run(() => hook().startEditingGroupName(localGroup));
    await run(() => hook().setEditingNameValue("更新"));
    replaceSilently(storage, { searchEngineGroups: [importedGroup] });

    await run(() => hook().saveGroupName(localGroup.id));

    expect(storage.store.searchEngineGroups).toEqual([importedGroup]);
    expect(notify.error).toHaveBeenCalled();
    expect(hook().editingNameGroupId).toBe(localGroup.id);
  });

  it("追加するグループは取り込み後の検索エンジンを参照する", async () => {
    const storage = createStorage(initial);
    const { hook } = await mountHook(useSearchGroupsState, storage);
    await run(() => hook().setNewGroupNameInput("追加"));
    replaceSilently(storage, { searchEngines: [importedEngine] });

    await run(() => hook().addNewGroup());

    expect(storage.store.searchEngineGroups?.at(-1)?.engineIds).toEqual([
      importedEngine.id,
    ]);
  });
});

describe("カレンダー登録先", () => {
  const useTargets = (props: PopupPaneBaseProps) => useCalendarTargets(props);

  it("取り込み後の登録先を表示する", async () => {
    const storage = createStorage({ calendarTargets: ["google"] });
    const { hook } = await mountHook(useTargets, storage);

    await replaceWithEvent(storage, { calendarTargets: ["ics"] });

    expect(hook().targets).toEqual(["ics"]);
  });

  it("切り替えは取り込んだ登録先へ反映する", async () => {
    const storage = createStorage({ calendarTargets: ["google"] });
    const { hook } = await mountHook(useTargets, storage);
    replaceSilently(storage, { calendarTargets: ["ics"] });

    await run(() => hook().toggleTarget("ics"));

    expect(storage.store.calendarTargets).toEqual(["ics"]);
  });

  it("保存をやり直しても切り替えの向きを変えない", async () => {
    const storage = createStorage({ calendarTargets: ["google"] });
    let overwritten = false;
    const { hook } = await mountHook(useTargets, storage, async (items) => {
      const result = await storage.set(items);
      if (!overwritten) {
        overwritten = true;
        replaceSilently(storage, { calendarTargets: ["google"] });
      }
      return result;
    });

    await run(() => hook().toggleTarget("ics"));

    expect(storage.store.calendarTargets).toEqual(["google", "ics"]);
  });
});

describe("テーブルとフォーカスのパターン", () => {
  const local = { enableRowFilter: false, pattern: "local.example.com/*" };
  const other = { enableRowFilter: false, pattern: "other.example.com/*" };
  const added = { enableRowFilter: false, pattern: "imported.example.com/*" };
  const initial = {
    domainPatternConfigs: [local, other],
    focusOverridePatterns: ["local.example.com/*"],
  };
  const imported = {
    domainPatternConfigs: [local, other, added],
    focusOverridePatterns: [
      "local.example.com/*",
      "imported-focus.example.com/*",
    ],
  };

  async function mountPane() {
    const storage = createStorage(initial);
    const runtime = createPopupRuntimeStub({
      storageSyncGet: storage.get,
      storageSyncSet: storage.set,
    });
    const container = await render(
      <TablePane notify={createNotifierStub()} runtime={runtime} />
    );
    const click = (selector: string) =>
      run(() => {
        const element = container.querySelector<HTMLElement>(selector);
        if (!element) {
          throw new Error(`Element not found: ${selector}`);
        }
        element.click();
      });
    const add = async (prefix: string, value: string) => {
      const input = container.querySelector<HTMLInputElement>(
        `[data-testid="${prefix}-input"]`
      );
      if (!input) {
        throw new Error(`Input not found: ${prefix}`);
      }
      await run(() => inputValue(window, input, value));
      await click(`[data-testid="${prefix}-add"]`);
    };
    return { add, click, container, storage };
  }

  const storedPatterns = (storage: PopupSyncStorageStub) =>
    storage.store.domainPatternConfigs?.map((config) => config.pattern);

  it("取り込み後のパターンを表示する", async () => {
    const { container, storage } = await mountPane();

    await replaceWithEvent(storage, imported);

    expect(container.textContent).toContain(added.pattern);
    expect(container.textContent).toContain("imported-focus.example.com/*");
  });

  it("行フィルターを切り替えても取り込んだパターンを残す", async () => {
    const { click, storage } = await mountPane();
    replaceSilently(storage, imported);

    await click(`[data-testid="row-filter-${local.pattern}"]`);

    expect(storage.store.domainPatternConfigs).toEqual([
      { ...local, enableRowFilter: true },
      other,
      added,
    ]);
  });

  it("パターンを削除しても取り込んだパターンを残す", async () => {
    const { click, storage } = await mountPane();
    replaceSilently(storage, imported);

    await click(`[data-pattern-remove="${other.pattern}"]`);

    expect(storedPatterns(storage)).toEqual([local.pattern, added.pattern]);
  });

  it("パターンを追加しても取り込んだパターンを残す", async () => {
    const { add, storage } = await mountPane();
    replaceSilently(storage, imported);

    await add("pattern", "new.example.com/*");

    expect(storedPatterns(storage)).toEqual([
      local.pattern,
      other.pattern,
      added.pattern,
      "new.example.com/*",
    ]);
  });

  it("フォーカス維持の追加は取り込んだパターンを残す", async () => {
    const { add, storage } = await mountPane();
    replaceSilently(storage, imported);

    await add("focus-pattern", "new.example.com/*");

    expect(storage.store.focusOverridePatterns).toEqual([
      ...imported.focusOverridePatterns,
      "new.example.com/*",
    ]);
  });

  it("フォーカス維持の削除は取り込んだパターンを残す", async () => {
    const { click, storage } = await mountPane();
    replaceSilently(storage, imported);

    await click('[data-focus-pattern-remove="local.example.com/*"]');

    expect(storage.store.focusOverridePatterns).toEqual([
      "imported-focus.example.com/*",
    ]);
  });
});
