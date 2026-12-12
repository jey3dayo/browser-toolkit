import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { SearchGroupsPane } from "@/popup/panes/SearchGroupsPane";
import { DEFAULT_SEARCH_ENGINE_GROUPS } from "@/search_engine_groups";
import { DEFAULT_SEARCH_ENGINES } from "@/search_engines";
import { flush } from "../helpers/async";
import {
  createNotifierStub,
  createPopupRuntimeStub,
  createSyncStorageStub,
} from "../helpers/popupSyncStorageStub";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const mountedRoots: Root[] = [];

async function renderSearchGroupsPane(
  searchEngines = [...DEFAULT_SEARCH_ENGINES]
): Promise<HTMLDivElement> {
  const storageStub = createSyncStorageStub({
    searchEngineGroups: [...DEFAULT_SEARCH_ENGINE_GROUPS],
    searchEngines,
  });
  const runtime = createPopupRuntimeStub({
    storageSyncGet: storageStub.get,
    storageSyncSet: storageStub.set,
  });
  const notify = createNotifierStub();

  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  mountedRoots.push(root);

  await act(async () => {
    root.render(createElement(SearchGroupsPane, { notify, runtime }));
    await flush(setTimeout);
  });

  return container;
}

describe("SearchGroupsPane", () => {
  afterEach(async () => {
    await act(async () => {
      for (const root of mountedRoots.splice(0)) {
        root.unmount();
      }
      await flush(setTimeout);
    });
    document.body.innerHTML = "";
  });

  it("説明文・操作ヒント・入力プレースホルダーを表示する", async () => {
    const container = await renderSearchGroupsPane();

    expect(container.textContent).toContain(
      "複数の検索エンジンをグループにまとめ、右クリックメニューから一度に検索できます。"
    );
    expect(container.textContent).toContain(
      "グループをクリックすると、含める検索エンジンを選べます。OFFにしたグループは表示されません。"
    );

    const input = container.querySelector<HTMLInputElement>(
      '[data-testid="new-group-name"]'
    );
    expect(input?.placeholder).toBe("新しいグループ名（例: 調べ物）");
  });

  it("所属先がすべて削除されたグループにはメニューの表示条件を案内する", async () => {
    const container = await renderSearchGroupsPane([]);

    expect(container.textContent).toContain(
      "右クリックメニューに表示するには、グループに有効な検索先が必要です。"
    );
  });

  it("無効な所属先と有効にする場所を展開前に示す", async () => {
    const [memberId] = DEFAULT_SEARCH_ENGINE_GROUPS[0].engineIds;
    const engines = DEFAULT_SEARCH_ENGINES.map((engine) => ({
      ...engine,
      enabled: engine.id !== memberId,
    }));
    const container = await renderSearchGroupsPane(engines);
    const member = engines.find((engine) => engine.id === memberId);

    expect(container.textContent).toContain(
      `${member?.name} は無効です。「検索エンジン」で有効にしてください。`
    );
  });

  it("展開時に含める検索エンジンの見出しを表示し、名前変更ボタンのラベルが区別される", async () => {
    const container = await renderSearchGroupsPane();
    const [firstGroup] = DEFAULT_SEARCH_ENGINE_GROUPS;

    const editButton = container.querySelector<HTMLButtonElement>(
      `[data-testid="edit-group-${firstGroup.id}"]`
    );
    expect(editButton?.getAttribute("aria-label")).toBe(
      `${firstGroup.name}の名前を変更`
    );
    expect(editButton?.getAttribute("title")).toBe(
      `${firstGroup.name}の名前を変更`
    );

    const expandButton = container.querySelector<HTMLButtonElement>(
      `[data-testid="expand-group-${firstGroup.id}"]`
    );
    expect(expandButton?.getAttribute("aria-expanded")).toBe("false");
    expect(expandButton?.getAttribute("title")).toBe(
      `${firstGroup.name}の検索エンジンを表示`
    );

    await act(async () => {
      expandButton?.click();
      await flush(setTimeout);
    });

    expect(expandButton?.getAttribute("aria-expanded")).toBe("true");
    expect(expandButton?.getAttribute("title")).toBe(
      `${firstGroup.name}の検索エンジンを隠す`
    );
    expect(container.textContent).toContain("このグループに含める検索エンジン");

    await act(async () => {
      editButton?.click();
      await flush(setTimeout);
    });

    const cancelButton = Array.from(container.querySelectorAll("button")).find(
      (button) => button.textContent === "キャンセル"
    );
    expect(cancelButton).toBeDefined();
  });
});
