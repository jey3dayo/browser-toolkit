import { Result } from "@praha/byethrow";
import { act, type ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { NotionFormEditor } from "@/popup/panes/notion/NotionFormEditor";
import type {
  NotionDatabaseSchema,
  NotionForm,
  NotionRequest,
} from "@/schemas/notion";
import { flush } from "../helpers/async";
import { inputValue, selectBaseUiOption } from "../helpers/forms";
import {
  acceptDestinationChange,
  chooseMenuItem,
  click,
  DATABASE,
  deferred,
  dom,
  editorRuntime,
  FORM,
  menuItems,
  noop,
  openRow,
  PAGE,
  registerNotionPaneFixture,
  renderFormEditor,
  renderOptions,
  root,
  SOURCE_A,
  SOURCE_B,
  schema,
  searchResult,
  selectedClipAction,
  testRuntime,
} from "./notion_pane_fixture";

type SortableItem = { id: string };

const sortable = vi.hoisted(() => ({
  lists: new Map<
    string,
    {
      items: SortableItem[];
      reorder: (items: SortableItem[], activeId?: string) => undefined;
    }
  >(),
}));

vi.mock("@/components/SortableList", async () => {
  const { createElement } = await import("react");
  return {
    SortableList: ({
      children,
      items,
      leadingItems = [],
      onReorder,
    }: {
      children: (item: SortableItem) => ReactNode;
      items: SortableItem[];
      leadingItems?: { content: ReactNode; id: string }[];
      onReorder: (items: SortableItem[], activeId?: string) => undefined;
    }) => {
      for (const { id } of items) {
        sortable.lists.set(id, { items, reorder: onReorder });
      }
      return createElement(
        "ul",
        null,
        ...leadingItems.map(({ content, id }) =>
          createElement("li", { key: id }, content)
        ),
        ...items.map((item) =>
          createElement("li", { key: item.id }, children(item))
        )
      );
    },
  };
});

registerNotionPaneFixture();

type Properties = NotionDatabaseSchema["properties"];

const sourceUrl = { id: "src", name: "元記事", type: "url" } as const;
const referenceUrl = { id: "ref", name: "参照", type: "url" } as const;
const status = {
  id: "status",
  name: "状態",
  options: [{ id: "inbox", name: "Inbox" }],
  type: "status",
} as const;
const tags = {
  id: "tags",
  name: "タグ",
  options: [{ id: "tech", name: "技術" }],
  type: "multi_select",
} as const;
const memo = { id: "memo", name: "メモ", type: "rich_text" } as const;
const category = {
  id: "cat",
  name: "カテゴリ",
  options: [{ id: "news", name: "ニュース" }],
  type: "select",
} as const;
const pinned = { id: "pin", name: "ピン留め", type: "checkbox" } as const;

const labeledControl = (label: string): HTMLElement => {
  const control = [...dom.window.document.querySelectorAll("label")].find(
    (item) => item.textContent?.trim() === label
  )?.control;
  if (!(control instanceof dom.window.HTMLElement)) {
    throw new Error(`Control not found: ${label}`);
  }
  return control;
};
const switchOf = (label: string): HTMLElement => {
  const control = labeledControl(label);
  const found =
    control.getAttribute("role") === "switch"
      ? control
      : (
          control.closest("label") ?? control.parentElement
        )?.querySelector<HTMLElement>('[role="switch"]');
  if (!found) {
    throw new Error(`Switch not found: ${label}`);
  }
  return found;
};
const DESTINATION_WARNING = /保存先を変更すると[^\n]*/u;
const bodyText = () => dom.window.document.body.textContent ?? "";
const coverRowText = () =>
  [...dom.window.document.querySelectorAll(".notion-row")]
    .find(
      (row) => row.querySelector(".notion-row-name")?.textContent === "表紙"
    )
    ?.textContent?.replace("表紙", "") ?? "";
const rowNames = () =>
  [...dom.window.document.querySelectorAll(".notion-row-name")].map(
    (element) => element.textContent
  );
const recommendedRowNames = () =>
  rowNames().filter((name) => name === "状態" || name === "タグ");
const rowBadges = (name: string) =>
  [...dom.window.document.querySelectorAll(".notion-row")]
    .find((row) => row.querySelector(".notion-row-name")?.textContent === name)
    ?.querySelector(".notion-row-badges")?.textContent ?? "";
const hasUnsetChip = (name: string) =>
  Boolean(
    [...dom.window.document.querySelectorAll(".notion-row")]
      .find(
        (row) => row.querySelector(".notion-row-name")?.textContent === name
      )
      ?.querySelector(".notion-row-chip--unset")
  );
const rowSummary = (name: string) =>
  [...dom.window.document.querySelectorAll(".notion-row")]
    .find((row) => row.querySelector(".notion-row-name")?.textContent === name)
    ?.querySelector(".notion-row-summary")?.textContent;

async function chooseDestination(label: string) {
  await click("保存先を変更");
  await act(async () => {
    [...dom.window.document.querySelectorAll<HTMLElement>('[role="option"]')]
      .find((option) => option.textContent?.includes(label))
      ?.click();
    await flush(dom.window);
  });
}

async function moveRowAbove(id: string, target: string) {
  const list = sortable.lists.get(id);
  const moved = list?.items.find((item) => item.id === id);
  if (!(list && moved)) {
    throw new Error(`Row not found: ${id}`);
  }
  const ordered = list.items.filter((item) => item.id !== id);
  ordered.splice(
    ordered.findIndex((item) => item.id === target),
    0,
    moved
  );
  await act(async () => {
    list.reorder(ordered, id);
    await flush(dom.window);
  });
}

async function acceptDestinationWarning() {
  await act(async () => {
    [...dom.window.document.querySelectorAll("button")]
      .filter((button) =>
        button.closest('[role="alertdialog"], [role="dialog"]')
      )
      .find((button) => button.textContent?.trim() === "保存先を変更")
      ?.click();
    await flush(dom.window);
  });
}

const destinationWarning = () =>
  bodyText().match(DESTINATION_WARNING)?.[0] ?? "";

function savedForms(requests: ReturnType<typeof testRuntime>["requests"]) {
  return requests.mock.calls.flatMap(([request]) =>
    request.action === "notionMutateForm" &&
    request.mutation.operation !== "delete"
      ? [request.mutation.form]
      : []
  );
}

type SchemaFor = (dataSourceId: string) => Properties | Promise<Properties>;

async function openNewForm(
  properties: Properties = [],
  schemaFor: SchemaFor = () => properties
) {
  const { requests, runtime } = testRuntime({
    forms: [],
    respond: async (request: NotionRequest) => {
      switch (request.action) {
        case "notionListDatabases":
          return searchResult([
            {
              databaseId: DATABASE,
              dataSourceId: SOURCE_A,
              label: "記事一覧",
            },
            {
              databaseId: DATABASE,
              dataSourceId: SOURCE_B,
              label: "研究資料",
            },
          ]);
        case "notionGetDatabaseSchema":
          return Result.succeed(
            schema(request.dataSourceId, await schemaFor(request.dataSourceId))
          );
        case "notionMutateForm": {
          if (request.mutation.operation !== "create") {
            return Result.fail({ kind: "invalid-request" });
          }
          const saved = { ...request.mutation.form, revision: 1 };
          await runtime.storageLocalSet({ notionForms: [saved] });
          return Result.succeed([saved]);
        }
        default:
          return Result.succeed(PAGE);
      }
    },
  });
  await renderOptions(runtime);
  await click("最初のフォームを作成");
  await click("既存 DB を接続");
  await act(async () => {
    dom.window.document.querySelector<HTMLElement>('[role="option"]')?.click();
    await flush(dom.window);
  });
  return requests;
}

async function renderSaved(
  form: NotionForm,
  properties: Properties,
  onDirtyChange: (dirty: boolean) => void = noop
) {
  const { requests, runtime } = editorRuntime(form, properties);
  await renderFormEditor(runtime, form, onDirtyChange);
  return requests;
}

const LEGACY_FORM: NotionForm = {
  ...FORM,
  clipAction: "bookmark",
  defaults: [],
  defaultUrl: undefined,
  detectExistingPages: false,
  urlPropertyId: sourceUrl.id,
};

describe("new Notion form defaults", () => {
  it("starts on Save Webpage with the body, the main image and detection on", async () => {
    const requests = await openNewForm([sourceUrl]);
    expect(selectedClipAction()).toBe("Web ページ");
    expect(switchOf("本文を保存").getAttribute("aria-checked")).toBe("true");
    expect(labeledControl("本文の先頭に置く画像").textContent).toContain(
      "メイン画像"
    );
    expect(switchOf("既存ページを検出").getAttribute("aria-checked")).toBe(
      "true"
    );
    expect(coverRowText()).toContain("メイン画像");
    await click("フォームを保存");
    expect(savedForms(requests)[0]).toMatchObject({
      clipAction: "webpage-content",
      content: { imageSource: "main-image", pageContent: true },
      coverSource: "main-image",
      detectExistingPages: true,
      urlPropertyId: sourceUrl.id,
    });
  });

  it("saves no cover when the user turns the cover off", async () => {
    const requests = await openNewForm([sourceUrl]);
    await openRow("表紙");
    await chooseFromSelect("「表紙」の値の取得元", "なし");
    expect(coverRowText()).not.toContain("メイン画像");
    await click("フォームを保存");
    expect(savedForms(requests)[0]).not.toHaveProperty("coverSource");
  });

  it("keeps the main image cover when the destination is switched without touching it", async () => {
    await openNewForm([sourceUrl]);
    await chooseDestination("研究資料");
    expect(destinationWarning()).not.toContain("表紙");
    await acceptDestinationWarning();
    expect(bodyText()).toContain("研究資料");
    expect(coverRowText()).toContain("メイン画像");
  });

  it("keeps the cover off when the destination is switched after the user turned it off", async () => {
    await openNewForm([sourceUrl]);
    await openRow("表紙");
    await chooseFromSelect("「表紙」の値の取得元", "なし");
    await chooseDestination("研究資料");
    expect(destinationWarning()).not.toContain("表紙");
    await acceptDestinationWarning();
    expect(coverRowText()).not.toContain("メイン画像");
  });

  it("keeps detection off when the database has no URL column", async () => {
    const requests = await openNewForm([status]);
    expect(switchOf("既存ページを検出").getAttribute("aria-checked")).toBe(
      "false"
    );
    await click("フォームを保存");
    expect(savedForms(requests)[0]).toMatchObject({
      detectExistingPages: false,
    });
  });

  it("lists the status and tag columns as unselected without saving them as assignments", async () => {
    const requests = await openNewForm([sourceUrl, status, pinned, tags]);
    expect(rowNames()).toContain("状態");
    expect(rowNames()).toContain("タグ");
    expect(rowNames()).not.toContain("ピン留め");
    expect(rowSummary("状態")).toContain("未選択");
    expect(rowSummary("タグ")).toContain("未選択");
    await click("フォームを保存");
    const [form] = savedForms(requests);
    expect(form).not.toHaveProperty("fieldSources");
    expect(form).not.toHaveProperty("fieldSettings");
    expect(form.defaults).toEqual([]);
  });

  it("saves only the recommended row the user changed", async () => {
    const requests = await openNewForm([sourceUrl, status, tags]);
    await click("「状態」の設定");
    await chooseMenuItem("必須");
    await click("フォームを保存");
    const [form] = savedForms(requests);
    expect(form.fieldSources).toEqual([
      { propertyId: "status", source: "none", type: "status" },
    ]);
    expect(form.fieldSettings).toEqual([
      { propertyId: "status", required: true },
    ]);
  });

  it("drops a removed recommended row from the rows and offers it again to add", async () => {
    const requests = await openNewForm([sourceUrl, status, tags]);
    await click("「状態」の設定");
    await chooseMenuItem("フィールドを外す");
    expect(rowNames()).not.toContain("状態");
    expect(rowNames()).toContain("タグ");
    await click("フィールドを追加");
    await chooseMenuItem("状態");
    expect(rowNames()).toContain("状態");
    await click("「状態」の設定");
    await chooseMenuItem("フィールドを外す");
    await click("フォームを保存");
    expect(savedForms(requests)[0]).not.toHaveProperty("fieldSources");
  });

  it("shows the recommended rows again when the original destination is chosen back before the other one's columns arrive", async () => {
    const pendingColumns = deferred<Properties>();
    await openNewForm([sourceUrl, status, tags], (dataSourceId) =>
      dataSourceId === SOURCE_B
        ? pendingColumns.promise
        : [sourceUrl, status, tags]
    );
    await chooseDestination("研究資料");
    await acceptDestinationWarning();
    await chooseDestination("記事一覧");
    await acceptDestinationWarning();
    expect(rowNames()).toContain("状態");
    expect(rowNames()).toContain("タグ");
    pendingColumns.complete([]);
  });

  it("keeps detection on after the destination is switched to another database with a URL column", async () => {
    const requests = await openNewForm([sourceUrl]);
    await chooseDestination("研究資料");
    await acceptDestinationWarning();
    expect(switchOf("既存ページを検出").getAttribute("aria-checked")).toBe(
      "true"
    );
    await click("フォームを保存");
    expect(savedForms(requests)[0]).toMatchObject({
      dataSourceId: SOURCE_B,
      detectExistingPages: true,
      urlPropertyId: sourceUrl.id,
    });
  });

  it("keeps detection off after the destination is switched when the user turned it off", async () => {
    const requests = await openNewForm([sourceUrl]);
    await act(async () => {
      switchOf("既存ページを検出").click();
      await flush(dom.window);
    });
    await chooseDestination("研究資料");
    await acceptDestinationWarning();
    expect(switchOf("既存ページを検出").getAttribute("aria-checked")).toBe(
      "false"
    );
    await click("フォームを保存");
    expect(savedForms(requests)[0]).toMatchObject({
      dataSourceId: SOURCE_B,
      detectExistingPages: false,
    });
  });

  it("saves only the added column when another value is edited on a form with unselected recommended rows", async () => {
    const requests = await openNewForm([sourceUrl, status, tags, memo]);
    await click("フィールドを追加");
    await chooseMenuItem("メモ");
    const source = dom.window.document.querySelector<HTMLElement>(
      '[aria-label="「メモ」の値の取得元"]'
    );
    if (!source) {
      throw new Error("Source select not found: メモ");
    }
    await act(async () => {
      await selectBaseUiOption(dom.window, source, "固定値");
    });
    const field = [...dom.window.document.querySelectorAll(".notion-row")]
      .find(
        (row) => row.querySelector(".notion-row-name")?.textContent === "メモ"
      )
      ?.querySelector("textarea");
    if (!field) {
      throw new Error("Fixed value field not found: メモ");
    }
    await act(async () => {
      inputValue(dom.window, field, "固定の本文");
      await flush(dom.window);
    });
    await click("フォームを保存");
    const [form] = savedForms(requests);
    expect(form.fieldSources?.map(({ propertyId }) => propertyId)).toEqual([
      "memo",
    ]);
  });

  it("saves a recommended row chosen at save as an at-save source with no value", async () => {
    const requests = await openNewForm([sourceUrl, status, tags]);
    await click("「状態」の値の編集");
    await chooseFromSelect("「状態」の値の取得元", "保存時に選択する");
    expect(rowSummary("状態")).toContain("保存時に選択");
    await click("フォームを保存");
    const [form] = savedForms(requests);
    expect(form.fieldSources).toEqual([
      { propertyId: "status", source: "at-save", type: "status" },
    ]);
    expect(form.defaults).toEqual([]);
  });

  it("does not offer choosing at save for a recommended row that is hidden", async () => {
    await openNewForm([sourceUrl, status, tags]);
    await click("「状態」の設定");
    await chooseMenuItem("クリップ画面で非表示");
    await click("「状態」の値の編集");
    const source = dom.window.document.querySelector<HTMLElement>(
      '[aria-label="「状態」の値の取得元"]'
    );
    if (!source) {
      throw new Error("Source select not found: 状態");
    }
    await act(async () => {
      source.click();
      await flush(dom.window);
    });
    const atSave = [
      ...dom.window.document.querySelectorAll<HTMLElement>('[role="option"]'),
    ].find((option) => option.textContent?.includes("保存時に選択する"));
    expect(atSave?.getAttribute("aria-disabled")).toBe("true");
  });

  it("keeps a row chosen at save when its column comes back with another type that can be chosen at save", async () => {
    let columns: Properties = [sourceUrl, status];
    const requests = await openNewForm([], () => columns);
    await click("「状態」の値の編集");
    await chooseFromSelect("「状態」の値の取得元", "保存時に選択する");
    columns = [sourceUrl, { ...tags, id: "status", name: "状態" }];
    await refreshColumns();
    await click("フォームを保存");
    expect(savedForms(requests)[0].fieldSources).toEqual([
      { propertyId: "status", source: "at-save", type: "multi_select" },
    ]);
  });

  it("turns a row chosen at save into an unselected row when its column comes back with a type that cannot be chosen at save", async () => {
    let columns: Properties = [sourceUrl, status];
    const requests = await openNewForm([], () => columns);
    await click("「状態」の値の編集");
    await chooseFromSelect("「状態」の値の取得元", "保存時に選択する");
    columns = [sourceUrl, { ...memo, id: "status", name: "状態" }];
    await refreshColumns();
    await click("フォームを保存");
    expect(savedForms(requests)[0].fieldSources).toEqual([
      { propertyId: "status", source: "none", type: "rich_text" },
    ]);
  });

  it("lists a removed recommended row again after the destination is switched and chosen back", async () => {
    await openNewForm([sourceUrl, status, tags]);
    await click("「状態」の設定");
    await chooseMenuItem("フィールドを外す");
    expect(rowNames()).not.toContain("状態");
    await chooseDestination("研究資料");
    await acceptDestinationWarning();
    await chooseDestination("記事一覧");
    await acceptDestinationWarning();
    expect(rowNames()).toContain("状態");
    expect(rowNames()).toContain("タグ");
  });

  describe("replacing a recommended row with another column", () => {
    async function replaceStatusWithCategory() {
      const requests = await openNewForm([sourceUrl, status, tags, category]);
      await click("「状態」の設定");
      await chooseMenuItem("別のフィールドに差し替え");
      await chooseMenuItem("カテゴリ");
      return requests;
    }

    it("does not bring the replaced row back as a recommended row", async () => {
      await replaceStatusWithCategory();
      expect(rowNames()).toContain("カテゴリ");
      expect(rowNames()).not.toContain("状態");
      expect(rowNames()).toContain("タグ");
    });

    it("starts the replacement as an unselected source and saves it as such", async () => {
      const requests = await replaceStatusWithCategory();
      expect(rowSummary("カテゴリ")).toContain("未選択");
      expect(hasUnsetChip("カテゴリ")).toBe(false);
      await click("フォームを保存");
      expect(savedForms(requests)[0].fieldSources).toEqual([
        { propertyId: "cat", source: "none", type: "select" },
      ]);
    });
  });

  it("saves only the dragged row when two adjacent recommended rows are swapped", async () => {
    const requests = await openNewForm([sourceUrl, status, tags]);
    expect(recommendedRowNames()).toEqual(["状態", "タグ"]);
    await moveRowAbove("tags", "status");
    expect(recommendedRowNames()).toEqual(["タグ", "状態"]);
    await click("フォームを保存");
    const [form] = savedForms(requests);
    expect(form.fieldSources).toEqual([
      { propertyId: "tags", source: "none", type: "multi_select" },
    ]);
    expect(form.fieldSettings).toEqual([{ propertyId: "tags" }]);
  });

  it("names only the dragged recommended row in the destination warning", async () => {
    await openNewForm([sourceUrl, status, tags]);
    await moveRowAbove("tags", "status");
    await chooseDestination("研究資料");
    expect(destinationWarning()).toContain("タグ");
    expect(destinationWarning()).not.toContain("状態");
  });

  async function chooseFromSelect(label: string, option: string) {
    const trigger = dom.window.document.querySelector<HTMLElement>(
      `[aria-label="${label}"]`
    );
    if (!trigger) {
      throw new Error(`Select not found: ${label}`);
    }
    await act(async () => {
      await selectBaseUiOption(dom.window, trigger, option);
    });
  }

  async function refreshColumns() {
    await click("保存先を変更");
    await click("再取得");
    await click("編集に戻る");
  }

  async function openSettings(name: string) {
    await click(`「${name}」の設定`);
    if (menuItems().length === 0) {
      await click(`「${name}」の設定`);
    }
  }

  it("keeps detection on after the title link is chosen and the destination is switched", async () => {
    const requests = await openNewForm([sourceUrl, referenceUrl]);
    await chooseFromSelect("元ページの URL を入れる列", "元記事");
    await chooseFromSelect("元ページの URL を入れる列", "タイトルのリンク");
    await chooseDestination("研究資料");
    await acceptDestinationWarning();
    await chooseFromSelect("元ページの URL を入れる列", "元記事");
    expect(switchOf("既存ページを検出").getAttribute("aria-checked")).toBe(
      "true"
    );
    await click("フォームを保存");
    expect(savedForms(requests)[0]).toMatchObject({
      dataSourceId: SOURCE_B,
      detectExistingPages: true,
    });
  });

  it("does not list the detection setting in the warning when it stays on after the switch", async () => {
    await openNewForm([sourceUrl, status]);
    await click("「状態」の設定");
    await chooseMenuItem("必須");
    await chooseDestination("研究資料");
    expect(destinationWarning()).toContain("状態");
    expect(destinationWarning()).not.toContain("既存ページを検出");
  });

  it("saves only the dragged row when another row is moved above the recommended rows", async () => {
    const requests = await openNewForm([sourceUrl, status, tags, memo]);
    await click("フィールドを追加");
    await chooseMenuItem("メモ");
    await moveRowAbove("memo", "status");
    expect(
      rowNames().filter((name) => ["メモ", "状態", "タグ"].includes(name))
    ).toEqual(["メモ", "状態", "タグ"]);
    await click("フォームを保存");
    const [form] = savedForms(requests);
    expect(form.fieldSources?.map(({ propertyId }) => propertyId)).toEqual([
      "memo",
    ]);
  });

  it("keeps the dragged row in the saved form when its column comes back with another type", async () => {
    let columns: Properties = [sourceUrl, status, tags];
    const requests = await openNewForm([], () => columns);
    await moveRowAbove("tags", "status");
    columns = [sourceUrl, status, { ...status, id: "tags", name: "タグ" }];
    await refreshColumns();
    expect(recommendedRowNames()).toEqual(["タグ", "状態"]);
    await click("フォームを保存");
    expect(savedForms(requests)[0].fieldSources).toEqual([
      { propertyId: "tags", source: "none", type: "status" },
    ]);
  });

  it("keeps a row the user operated when its column comes back with a type that is not recommended", async () => {
    let columns: Properties = [sourceUrl, status];
    const requests = await openNewForm([], () => columns);
    await click("「状態」の設定");
    await chooseMenuItem("必須");
    await openSettings("状態");
    await chooseMenuItem("必須");
    columns = [sourceUrl, { ...category, id: "status", name: "状態" }];
    await refreshColumns();
    await click("フォームを保存");
    expect(savedForms(requests)[0].fieldSources).toEqual([
      { propertyId: "status", source: "none", type: "select" },
    ]);
  });

  it("keeps a row that was removed and added back when its column comes back with another type", async () => {
    let columns: Properties = [sourceUrl, status];
    const requests = await openNewForm([], () => columns);
    await click("「状態」の設定");
    await chooseMenuItem("フィールドを外す");
    await click("フィールドを追加");
    await chooseMenuItem("状態");
    columns = [sourceUrl, { ...tags, id: "status", name: "状態" }];
    await refreshColumns();
    await click("フォームを保存");
    expect(savedForms(requests)[0].fieldSources).toEqual([
      { propertyId: "status", source: "none", type: "multi_select" },
    ]);
  });

  it("keeps a row the user operated after its required flag is turned off and its column changes type", async () => {
    let columns: Properties = [sourceUrl, status];
    const requests = await openNewForm([], () => columns);
    await click("「状態」の設定");
    await chooseMenuItem("必須");
    columns = [sourceUrl, { ...tags, id: "status", name: "状態" }];
    await refreshColumns();
    await openSettings("状態");
    await chooseMenuItem("必須");
    expect(rowBadges("状態")).not.toContain("必須");
    await click("フォームを保存");
    expect(savedForms(requests)[0].fieldSources).toEqual([
      { propertyId: "status", source: "none", type: "multi_select" },
    ]);
  });

  it("starts a replacement from the source the screen shows when the replaced column changed type", async () => {
    let columns: Properties = [sourceUrl, status, category];
    const requests = await openNewForm([], () => columns);
    await click("「状態」の編集欄");
    await chooseFromSelect("「状態」の値の取得元", "固定値");
    await click("「状態」の設定");
    await chooseMenuItem("必須");
    columns = [sourceUrl, { ...tags, id: "status", name: "状態" }, category];
    await refreshColumns();
    expect(rowSummary("状態")).toContain("未選択");
    await openSettings("状態");
    await chooseMenuItem("別のフィールドに差し替え");
    await chooseMenuItem("カテゴリ");
    await click("フォームを保存");
    expect(savedForms(requests)[0].fieldSources).toEqual([
      { propertyId: "cat", source: "none", type: "select" },
    ]);
  });

  it("saves what the screen shows when a required column comes back with another type", async () => {
    let columns: Properties = [sourceUrl, status];
    const requests = await openNewForm([], () => columns);
    await click("「状態」の設定");
    await chooseMenuItem("必須");
    expect(rowBadges("状態")).toContain("必須");
    columns = [sourceUrl, { ...tags, id: "status", name: "状態" }];
    await click("保存先を変更");
    await click("再取得");
    expect(rowBadges("状態")).toContain("必須");
    await click("フォームを保存");
    const [form] = savedForms(requests);
    expect(form.fieldSources).toEqual([
      { propertyId: "status", source: "none", type: "multi_select" },
    ]);
    expect(form.fieldSettings).toEqual([
      { propertyId: "status", required: true },
    ]);
  });

  describe("the warning before switching the destination", () => {
    it("leaves out the recommended rows the user did not touch", async () => {
      await openNewForm([sourceUrl, status, tags]);
      await chooseDestination("研究資料");
      expect(destinationWarning()).toContain("保存先を変更すると");
      expect(destinationWarning()).not.toContain("状態");
      expect(destinationWarning()).not.toContain("タグ");
    });

    it("names a recommended row once it is marked required", async () => {
      await openNewForm([sourceUrl, status, tags]);
      await click("「状態」の設定");
      await chooseMenuItem("必須");
      await chooseDestination("研究資料");
      expect(destinationWarning()).toContain("状態");
      expect(destinationWarning()).not.toContain("タグ");
    });

    it("names a recommended row that was removed and added back", async () => {
      await openNewForm([sourceUrl, status, tags]);
      await click("「状態」の設定");
      await chooseMenuItem("フィールドを外す");
      await click("フィールドを追加");
      await chooseMenuItem("状態");
      await chooseDestination("研究資料");
      expect(destinationWarning()).toContain("状態");
      expect(destinationWarning()).not.toContain("タグ");
    });
  });

  it("is not dirty until a destination is chosen", async () => {
    const onDirtyChange = vi.fn();
    const { runtime } = editorRuntime(FORM, []);
    await act(async () => {
      root.render(
        <NotionFormEditor
          confirmDestinationChange={acceptDestinationChange}
          onCancel={noop}
          onDirtyChange={onDirtyChange}
          onOpenTokenSettings={noop}
          onReload={noop}
          onSaved={noop}
          runtime={runtime}
          savedToken="ntn_example_for_test"
          stale={false}
        />
      );
      await flush(dom.window);
    });
    expect(onDirtyChange).toHaveBeenCalled();
    expect(onDirtyChange).not.toHaveBeenCalledWith(true);
  });
});

describe("saved Notion forms keep their settings", () => {
  it("shows a saved Bookmark form as it was stored and saves it unchanged", async () => {
    const onDirtyChange = vi.fn();
    const requests = await renderSaved(
      LEGACY_FORM,
      [sourceUrl, status, pinned, tags],
      onDirtyChange
    );
    expect(selectedClipAction()).toBe("リンクのみ");
    expect(switchOf("本文を保存").getAttribute("aria-checked")).toBe("true");
    expect(labeledControl("本文の先頭に置く画像").textContent).toContain(
      "なし"
    );
    expect(switchOf("既存ページを検出").getAttribute("aria-checked")).toBe(
      "false"
    );
    expect(rowNames()).not.toContain("状態");
    expect(rowNames()).not.toContain("タグ");
    expect(onDirtyChange).not.toHaveBeenCalledWith(true);
    await click("フォームを保存");
    const [form] = savedForms(requests);
    expect(form).toMatchObject({
      clipAction: "bookmark",
      detectExistingPages: false,
    });
    expect(form).not.toHaveProperty("content");
    expect(form).not.toHaveProperty("fieldSources");
  });

  it("keeps the existing-form hint when the URL column of a saved form with detection on is gone", async () => {
    await renderSaved({ ...LEGACY_FORM, detectExistingPages: true }, [status]);
    expect(bodyText()).not.toContain(
      "URL 列を割り当てると検出が有効になります。"
    );
  });

  it("names the cover in the warning and drops it once the destination of a saved form is switched", async () => {
    const form: NotionForm = { ...LEGACY_FORM, coverSource: "site-icon" };
    const { runtime } = testRuntime({
      respond: (request: NotionRequest) => {
        switch (request.action) {
          case "notionListDatabases":
            return searchResult([
              {
                databaseId: DATABASE,
                dataSourceId: SOURCE_A,
                label: "記事一覧",
              },
              {
                databaseId: DATABASE,
                dataSourceId: SOURCE_B,
                label: "研究資料",
              },
            ]);
          case "notionGetDatabaseSchema":
            return Result.succeed(schema(request.dataSourceId, [sourceUrl]));
          default:
            return Result.succeed([form]);
        }
      },
    });
    const warnings: string[] = [];
    const recordWarning = (proceed: () => void, message: string) => {
      warnings.push(message);
      proceed();
    };
    await act(async () => {
      root.render(
        <NotionFormEditor
          confirmDestinationChange={recordWarning}
          form={form}
          onCancel={noop}
          onDirtyChange={noop}
          onOpenTokenSettings={noop}
          onReload={noop}
          onSaved={noop}
          runtime={runtime}
          savedToken="ntn_example_for_test"
          stale={false}
        />
      );
      await flush(dom.window);
    });
    expect(coverRowText()).toContain("サイトアイコン");
    await chooseDestination("研究資料");
    expect(warnings.join()).toContain("表紙");
    expect(bodyText()).toContain("研究資料");
    expect(coverRowText()).not.toContain("サイトアイコン");
  });

  it("keeps a saved Save Webpage form without content settings on no leading image", async () => {
    const onDirtyChange = vi.fn();
    await renderSaved(
      { ...LEGACY_FORM, clipAction: "webpage-content" },
      [sourceUrl],
      onDirtyChange
    );
    expect(selectedClipAction()).toBe("Web ページ");
    expect(switchOf("本文を保存").getAttribute("aria-checked")).toBe("true");
    expect(labeledControl("本文の先頭に置く画像").textContent).toContain(
      "なし"
    );
    expect(bodyText()).not.toContain("メイン画像");
    expect(onDirtyChange).not.toHaveBeenCalledWith(true);
  });

  it("keeps a saved form without a cover on no cover and saves it unchanged", async () => {
    const onDirtyChange = vi.fn();
    const requests = await renderSaved(
      { ...LEGACY_FORM, clipAction: "webpage-content" },
      [sourceUrl],
      onDirtyChange
    );
    expect(coverRowText()).not.toContain("メイン画像");
    expect(onDirtyChange).not.toHaveBeenCalledWith(true);
    await click("フォームを保存");
    expect(savedForms(requests)[0]).not.toHaveProperty("coverSource");
  });

  it("keeps the cover a saved form stored", async () => {
    const onDirtyChange = vi.fn();
    const requests = await renderSaved(
      { ...LEGACY_FORM, coverSource: "site-icon" },
      [sourceUrl],
      onDirtyChange
    );
    expect(coverRowText()).toContain("サイトアイコン");
    expect(onDirtyChange).not.toHaveBeenCalledWith(true);
    await click("フォームを保存");
    expect(savedForms(requests)[0]).toMatchObject({ coverSource: "site-icon" });
  });
});
