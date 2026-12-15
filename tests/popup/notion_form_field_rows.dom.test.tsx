import { act } from "react";
import { describe, expect, it, vi } from "vitest";
import { NotionFormEditor } from "@/popup/panes/notion/NotionFormEditor";
import type { NotionDatabaseSchema, NotionForm } from "@/schemas/notion";
import { flush } from "../helpers/async";

import {
  acceptDestinationChange,
  chooseFieldFromMenu,
  chooseMenuItem,
  click,
  dom,
  editorRuntime,
  FORM,
  getButton,
  menuItems,
  noop,
  registerNotionPaneFixture,
  renderFormEditor,
  root,
  type testRuntime,
} from "./notion_pane_fixture";

registerNotionPaneFixture();

describe("Notion form field rows", () => {
  const columns: NotionDatabaseSchema["properties"] = [
    { id: "col-a", name: "項目A", type: "rich_text" },
    { id: "col-b", name: "項目B", type: "rich_text" },
    { id: "col-c", name: "項目C", type: "rich_text" },
    { id: "day", name: "日付", type: "date" },
    { id: "memo", name: "備考", type: "rich_text" },
    { id: "pinned", name: "Pinned", type: "checkbox" },
    {
      id: "state",
      name: "状態",
      options: [{ id: "inbox", name: "Inbox" }],
      type: "status",
    },
    {
      id: "state2",
      name: "進行",
      options: [{ id: "doing", name: "Doing" }],
      type: "status",
    },
  ];
  const rowsForm: NotionForm = {
    ...FORM,
    fieldSources: [
      { propertyId: "col-a", source: "none", type: "rich_text" },
      { propertyId: "col-b", source: "none", type: "rich_text" },
      { propertyId: "col-c", source: "none", type: "rich_text" },
    ],
  };

  const updatedForm = (
    requests: ReturnType<typeof testRuntime>["requests"]
  ) => {
    const mutation = requests.mock.calls
      .map(([request]) => request)
      .flatMap((request) =>
        request.action === "notionMutateForm" ? [request.mutation] : []
      )
      .at(-1);
    if (mutation?.operation !== "update") {
      throw new Error("Form was not saved");
    }
    return mutation.form;
  };

  const closeMenu = async () => {
    await act(async () => {
      dom.window.document.querySelector('[role="menu"]')?.dispatchEvent(
        new dom.window.KeyboardEvent("keydown", {
          bubbles: true,
          key: "Escape",
        })
      );
      await flush(dom.window);
    });
  };

  const rowText = (name: string) =>
    dom.window.document
      .querySelector(`[aria-label="「${name}」の編集欄"]`)
      ?.closest(".notion-row")
      ?.querySelector(".notion-row-summary")?.textContent;

  const rowNames = () => {
    const mappings = [
      ...dom.window.document.querySelectorAll(".mbu-fieldset"),
    ].find((fieldset) => fieldset.textContent?.startsWith("フィールド"));
    return [...(mappings?.querySelectorAll(".notion-row-name") ?? [])].map(
      (element) => element.textContent
    );
  };

  it("saves required and hidden flags without moving the row order", async () => {
    const { requests, runtime } = editorRuntime(rowsForm, columns);
    await renderFormEditor(runtime, rowsForm);
    await chooseFieldFromMenu("「項目C」の設定", "必須");
    await closeMenu();
    await chooseFieldFromMenu("「項目B」の設定", "クリップ画面で非表示");
    await closeMenu();
    expect(rowNames().slice(-3)).toEqual(["項目A", "項目B", "項目C"]);
    expect(rowText("項目C")).toContain("必須");
    expect(rowText("項目B")).toContain("非表示");
    await click("フォームを保存");
    expect(updatedForm(requests).fieldSettings).toEqual([
      { propertyId: "col-a" },
      { hidden: true, propertyId: "col-b" },
      { propertyId: "col-c", required: true },
    ]);
  });

  it("removes the flag key when a flag is turned off again", async () => {
    const form: NotionForm = {
      ...rowsForm,
      fieldSettings: [{ propertyId: "col-a", required: true }],
    };
    const { requests, runtime } = editorRuntime(form, columns);
    await renderFormEditor(runtime, form);
    await chooseFieldFromMenu("「項目A」の設定", "必須");
    await click("フォームを保存");
    const saved = updatedForm(requests).fieldSettings;
    expect(saved?.[0]).toEqual({ propertyId: "col-a" });
    expect(JSON.stringify(saved)).not.toContain("false");
  });

  it("does not offer Required on a checkbox row", async () => {
    const form: NotionForm = {
      ...rowsForm,
      defaults: [
        ...FORM.defaults,
        { propertyId: "pinned", type: "checkbox", value: true },
      ],
    };
    const { runtime } = editorRuntime(form, columns);
    await renderFormEditor(runtime, form);
    await click("「Pinned」の設定");
    const names = menuItems().map((item) => item.textContent?.trim());
    expect(names).toContain("クリップ画面で非表示");
    expect(names).not.toContain("必須");
  });

  it("replaces a field in place and moves its fixed value, flags and source", async () => {
    const form: NotionForm = {
      ...rowsForm,
      defaults: [
        ...FORM.defaults,
        { propertyId: "col-b", type: "rich_text", value: "Notes" },
      ],
      fieldSettings: [
        { propertyId: "col-a" },
        { propertyId: "col-b", required: true },
        { propertyId: "col-c" },
      ],
      fieldSources: [
        { propertyId: "col-a", source: "none", type: "rich_text" },
        { propertyId: "col-b", source: "fixed", type: "rich_text" },
        { propertyId: "col-c", source: "none", type: "rich_text" },
      ],
    };
    const { requests, runtime } = editorRuntime(form, columns);
    await renderFormEditor(runtime, form);
    await click("「項目B」の設定");
    await chooseMenuItem("別のフィールドに差し替え");
    expect(menuItems().map((item) => item.textContent?.trim())).toEqual(
      expect.arrayContaining(["日付", "備考", "Pinned", "状態", "進行"])
    );
    await chooseMenuItem("備考");
    expect(rowNames().slice(-3)).toEqual(["項目A", "備考", "項目C"]);
    const memoLabel = [...dom.window.document.querySelectorAll("label")].find(
      (label) => label.textContent === "備考"
    );
    expect(memoLabel?.control).toHaveProperty("value", "Notes");
    await click("フォームを保存");
    const saved = updatedForm(requests);
    expect(saved.fieldSettings).toEqual([
      { propertyId: "col-a" },
      { propertyId: "memo", required: true },
      { propertyId: "col-c" },
    ]);
    expect(saved.fieldSources).toContainEqual({
      propertyId: "memo",
      source: "fixed",
      type: "rich_text",
    });
    expect(saved.defaults).toContainEqual({
      propertyId: "memo",
      type: "rich_text",
      value: "Notes",
    });
    expect(
      saved.fieldSources?.some(({ propertyId }) => propertyId === "col-b")
    ).toBe(false);
    expect(
      saved.defaults.some(({ propertyId }) => propertyId === "col-b")
    ).toBe(false);
    expect(dom.window.document.activeElement?.getAttribute("aria-label")).toBe(
      "「備考」の設定"
    );
  });

  it("drops a fixed status choice when it is replaced by another status column", async () => {
    const form: NotionForm = {
      ...FORM,
      defaults: [
        ...FORM.defaults,
        { propertyId: "state", type: "status", value: "inbox" },
      ],
      fieldSources: [{ propertyId: "state", source: "fixed", type: "status" }],
    };
    const { requests, runtime } = editorRuntime(form, columns);
    await renderFormEditor(runtime, form);
    expect(rowText("状態")).toContain("Inbox");
    expect(rowText("状態")).not.toContain("固定値");
    await click("「状態」の設定");
    await chooseMenuItem("別のフィールドに差し替え");
    await chooseMenuItem("進行");
    expect(rowText("進行")).toContain("固定値");
    await click("「進行」の編集欄");
    expect(rowText("進行")).toContain("未選択");
    await click("フォームを保存");
    const saved = updatedForm(requests);
    expect(saved.fieldSources).toEqual([
      { propertyId: "state2", source: "fixed", type: "status" },
    ]);
    expect(
      saved.defaults.some(({ propertyId }) => propertyId === "state")
    ).toBe(false);
  });

  it("drops Required and starts a checkbox off when a text field is replaced by a checkbox", async () => {
    const form: NotionForm = {
      ...rowsForm,
      defaults: [
        ...FORM.defaults,
        { propertyId: "col-a", type: "rich_text", value: "text" },
      ],
      fieldSettings: [{ propertyId: "col-a", required: true }],
      fieldSources: [
        { propertyId: "col-a", source: "fixed", type: "rich_text" },
      ],
    };
    const { requests, runtime } = editorRuntime(form, columns);
    await renderFormEditor(runtime, form);
    await click("「項目A」の設定");
    await chooseMenuItem("別のフィールドに差し替え");
    await chooseMenuItem("Pinned");
    await click("フォームを保存");
    const saved = updatedForm(requests);
    expect(saved.fieldSettings?.[0]).toEqual({ propertyId: "pinned" });
    expect(saved.defaults).toContainEqual({
      propertyId: "pinned",
      type: "checkbox",
      value: false,
    });
  });

  it("removes a field together with its value and setting", async () => {
    const form: NotionForm = {
      ...rowsForm,
      defaults: [
        ...FORM.defaults,
        { propertyId: "pinned", type: "checkbox", value: true },
      ],
      fieldSettings: [
        { propertyId: "col-a" },
        { hidden: true, propertyId: "pinned" },
        { propertyId: "col-b" },
        { propertyId: "col-c" },
      ],
    };
    const { requests, runtime } = editorRuntime(form, columns);
    await renderFormEditor(runtime, form);
    await chooseFieldFromMenu("「Pinned」の設定", "フィールドを外す");
    expect(rowNames()).not.toContain("Pinned");
    expect(dom.window.document.activeElement?.getAttribute("aria-label")).toBe(
      "「項目B」の設定"
    );
    await click("フォームを保存");
    const saved = updatedForm(requests);
    expect(saved.fieldSettings).toEqual([
      { propertyId: "col-a" },
      { propertyId: "col-b" },
      { propertyId: "col-c" },
    ]);
    expect(
      saved.defaults.some(({ propertyId }) => propertyId === "pinned")
    ).toBe(false);
  });

  it("adds a field last, opens its panel and focuses the source select", async () => {
    const form: NotionForm = {
      ...rowsForm,
      fieldSettings: [{ propertyId: "col-c" }, { propertyId: "col-a" }],
    };
    const { requests, runtime } = editorRuntime(form, columns);
    await renderFormEditor(runtime, form);
    expect(rowNames().slice(-3)).toEqual(["項目C", "項目A", "項目B"]);
    await chooseFieldFromMenu("フィールドを追加", "日付");
    expect(rowNames().slice(-4)).toEqual(["項目C", "項目A", "項目B", "日付"]);
    expect(dom.window.document.activeElement?.getAttribute("aria-label")).toBe(
      "「日付」の値の取得元"
    );
    await click("フォームを保存");
    const saved = updatedForm(requests);
    expect(saved.fieldSettings).toEqual([
      { propertyId: "col-c" },
      { propertyId: "col-a" },
      { propertyId: "col-b" },
      { propertyId: "day" },
    ]);
    expect(saved.fieldSources).toContainEqual({
      propertyId: "day",
      source: "none",
      type: "date",
    });
  });

  it("hides the add button when every column is assigned", async () => {
    const only: NotionDatabaseSchema["properties"] = [
      { id: "col-a", name: "項目A", type: "rich_text" },
    ];
    const { runtime } = editorRuntime(
      {
        ...FORM,
        fieldSources: [
          { propertyId: "col-a", source: "none", type: "rich_text" },
        ],
      },
      only
    );
    await renderFormEditor(runtime, {
      ...FORM,
      fieldSources: [
        { propertyId: "col-a", source: "none", type: "rich_text" },
      ],
    });
    expect(() => getButton("フィールドを追加")).toThrow();
    expect(getButton("「項目A」の設定")).toBeDefined();
  });

  it("explains each row in a summary without exposing internal ids", async () => {
    const form: NotionForm = {
      ...FORM,
      defaults: [
        ...FORM.defaults,
        { propertyId: "state", type: "status", value: "inbox" },
        { propertyId: "pinned", type: "checkbox", value: true },
        { propertyId: "col-b", type: "rich_text", value: "予備" },
      ],
      fieldSources: [
        { propertyId: "col-a", source: "none", type: "rich_text" },
        { propertyId: "col-b", source: "page-title", type: "rich_text" },
        { propertyId: "day", source: "publication-date", type: "date" },
      ],
    };
    const { runtime } = editorRuntime(form, columns);
    await renderFormEditor(runtime, form);
    expect(rowText("項目A")).toContain("クリップ時に入力");
    expect(rowText("項目B")).toContain("ページタイトルなければ「予備」");
    expect(rowText("日付")).toContain("公開日");
    expect(rowText("状態")).toContain("Inbox");
    expect(rowText("状態")).not.toContain("inbox");
    expect(rowText("Pinned")).toContain("オン");
    expect(rowText("Title")).toContain("必須");
  });

  it("opens only the rows that have a validation error when saving", async () => {
    const form: NotionForm = {
      ...FORM,
      defaults: [
        ...FORM.defaults,
        { propertyId: "day", type: "date", value: "not-a-date" },
      ],
      fieldSources: [
        { propertyId: "day", source: "fixed", type: "date" },
        { propertyId: "col-a", source: "none", type: "rich_text" },
      ],
    };
    const { requests, runtime } = editorRuntime(form, columns);
    await renderFormEditor(runtime, form);
    expect(
      dom.window.document.querySelector('[aria-expanded="true"]')
    ).toBeNull();
    await click("フォームを保存");
    expect(
      requests.mock.calls.some(
        ([request]) => request.action === "notionMutateForm"
      )
    ).toBe(false);
    const open = [
      ...dom.window.document.querySelectorAll('[aria-expanded="true"]'),
    ].map((button) => button.getAttribute("aria-label"));
    expect(open).toEqual(["「日付」の編集欄"]);
    expect(dom.window.document.body.textContent).toContain(
      "有効な日付を入力してください。"
    );
  });

  it("keeps the URL row open while a URL column must be chosen", async () => {
    const form: NotionForm = { ...FORM, urlPropertyId: "lost-column" };
    const { runtime } = editorRuntime(form, [
      { id: "new-url", name: "代替URL", type: "url" },
    ]);
    await renderFormEditor(runtime, form);
    const toggle = getButton("「元ページの URL」の編集欄");
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(toggle.disabled).toBe(true);
    expect(rowText("元ページの URL")).toContain("URL 列を選択");
  });

  it("focuses the first control of the panel when Edit value is chosen", async () => {
    const { runtime } = editorRuntime(rowsForm, columns);
    await renderFormEditor(runtime, rowsForm);
    await chooseFieldFromMenu("「項目A」の設定", "値を編集");
    expect(getButton("「項目A」の編集欄").getAttribute("aria-expanded")).toBe(
      "true"
    );
    expect(dom.window.document.activeElement?.getAttribute("aria-label")).toBe(
      "「項目A」の値の取得元"
    );
  });

  it("is not dirty after only turning a flag on and off again", async () => {
    const onDirtyChange = vi.fn();
    const { runtime } = editorRuntime(rowsForm, columns);
    await act(async () => {
      root.render(
        <NotionFormEditor
          confirmDestinationChange={acceptDestinationChange}
          form={rowsForm}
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
    expect(onDirtyChange).toHaveBeenLastCalledWith(false);
    await chooseFieldFromMenu("「項目B」の設定", "必須");
    expect(onDirtyChange).toHaveBeenLastCalledWith(true);
    await chooseMenuItem("必須");
    expect(onDirtyChange).toHaveBeenLastCalledWith(false);
  });
});
