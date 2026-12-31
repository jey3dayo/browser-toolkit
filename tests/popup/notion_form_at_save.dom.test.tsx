import { act } from "react";
import { describe, expect, it } from "vite-plus/test";
import type { NotionDatabaseSchema, NotionForm } from "@/schemas/notion";
import { flush } from "../helpers/async";
import {
  chooseMenuItem,
  click,
  dom,
  editorRuntime,
  FORM,
  menuItems,
  openRow,
  registerNotionPaneFixture,
  renderFormEditor,
} from "./notion_pane_fixture";

registerNotionPaneFixture();

const COLUMNS = [
  {
    id: "rank",
    name: "rank",
    options: ["S", "A", "B"].map((name) => ({ id: `rank-${name}`, name })),
    type: "select",
  },
  {
    id: "tags",
    name: "タグ",
    options: ["吟醸", "大吟醸"].map((name) => ({ id: `tag-${name}`, name })),
    type: "multi_select",
  },
  { id: "memo", name: "メモ", type: "rich_text" },
] satisfies NotionDatabaseSchema["properties"];

const FORM_WITH_ROWS: NotionForm = {
  ...FORM,
  fieldSources: [
    { propertyId: "rank", source: "none", type: "select" },
    { propertyId: "tags", source: "none", type: "multi_select" },
    { propertyId: "memo", source: "none", type: "rich_text" },
  ],
};

const sourceOptions = () =>
  [...dom.window.document.querySelectorAll<HTMLElement>('[role="option"]')].map(
    (option) => {
      const reason = option
        .querySelector(".mbu-select-item-description")
        ?.textContent?.trim();
      return {
        disabled: option.getAttribute("aria-disabled") === "true",
        label: option.textContent
          ?.replace("✓", "")
          .replace(reason ?? "", "")
          .trim(),
        reason,
      };
    }
  );

async function openSourceMenu(name: string) {
  await openRow(name);
  await click(`「${name}」の値の取得元`);
}

async function chooseSource(name: string, label: string) {
  await openSourceMenu(name);
  const option = [
    ...dom.window.document.querySelectorAll<HTMLElement>('[role="option"]'),
  ].find((item) => item.textContent?.trim().startsWith(label));
  if (!option) {
    throw new Error(`Source option not found: ${label}`);
  }
  await act(async () => {
    option.dispatchEvent(
      new dom.window.MouseEvent("mousemove", { bubbles: true })
    );
    await flush(dom.window);
    option.click();
    await flush(dom.window);
  });
}

function savedForm(requests: ReturnType<typeof editorRuntime>["requests"]) {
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
}

describe("choose-at-save in the form editor", () => {
  it.each(["rank", "タグ"])(
    "offers choosing at save after unselected and fixed value for %s",
    async (name) => {
      const { runtime } = editorRuntime(FORM_WITH_ROWS, COLUMNS);
      await renderFormEditor(runtime, FORM_WITH_ROWS);
      await openSourceMenu(name);
      expect(sourceOptions()).toEqual([
        { disabled: false, label: "未選択" },
        { disabled: false, label: "固定値" },
        { disabled: false, label: "保存時に選択する" },
      ]);
    }
  );

  it("does not offer choosing at save for a text column", async () => {
    const { runtime } = editorRuntime(FORM_WITH_ROWS, COLUMNS);
    await renderFormEditor(runtime, FORM_WITH_ROWS);
    await openSourceMenu("メモ");
    expect(sourceOptions().map(({ label }) => label)).not.toContain(
      "保存時に選択する"
    );
  });

  it("saves the choice as a source, with no fixed value and no value input", async () => {
    const { requests, runtime } = editorRuntime(FORM_WITH_ROWS, COLUMNS);
    await renderFormEditor(runtime, FORM_WITH_ROWS);
    await chooseSource("rank", "保存時に選択する");
    expect(
      dom.window.document.querySelector(".notion-row-panel label")
    ).toBeNull();
    await click("フォームを保存");
    const form = savedForm(requests);
    expect(form.fieldSources).toContainEqual({
      propertyId: "rank",
      source: "at-save",
      type: "select",
    });
    expect(form.defaults.map(({ propertyId }) => propertyId)).not.toContain(
      "rank"
    );
  });

  it("drops the fixed value when switching a column to choose at save", async () => {
    const form: NotionForm = {
      ...FORM_WITH_ROWS,
      defaults: [
        ...FORM.defaults,
        { propertyId: "rank", type: "select", value: "rank-S" },
      ],
      fieldSources: [{ propertyId: "rank", source: "fixed", type: "select" }],
    };
    const { requests, runtime } = editorRuntime(form, COLUMNS);
    await renderFormEditor(runtime, form);
    await chooseSource("rank", "保存時に選択する");
    await click("フォームを保存");
    expect(
      savedForm(requests).defaults.map(({ propertyId }) => propertyId)
    ).not.toContain("rank");
  });

  it("cannot choose at save for a hidden column", async () => {
    const form: NotionForm = {
      ...FORM_WITH_ROWS,
      fieldSettings: [{ hidden: true, propertyId: "rank" }],
    };
    const { runtime } = editorRuntime(form, COLUMNS);
    await renderFormEditor(runtime, form);
    await openSourceMenu("rank");
    expect(sourceOptions()).toContainEqual({
      disabled: true,
      label: "保存時に選択する",
      reason: "非表示の列では使えません",
    });
  });

  it("cannot hide a column that is chosen at save", async () => {
    const form: NotionForm = {
      ...FORM_WITH_ROWS,
      fieldSources: [{ propertyId: "rank", source: "at-save", type: "select" }],
    };
    const { requests, runtime } = editorRuntime(form, COLUMNS);
    await renderFormEditor(runtime, form);
    await click("「rank」の設定");
    const hidden = menuItems().find((item) =>
      item.textContent?.trim().startsWith("クリップ画面で非表示")
    );
    expect(hidden?.getAttribute("aria-disabled")).toBe("true");
    const reasonId = hidden?.getAttribute("aria-describedby");
    expect(
      reasonId && dom.window.document.getElementById(reasonId)?.textContent
    ).toBe("「保存時に選択する」の列は非表示にできません");
    const required = menuItems().find(
      (item) => item.textContent?.trim() === "必須"
    );
    expect(required?.getAttribute("aria-disabled")).not.toBe("true");
    await chooseMenuItem("必須");
    await click("フォームを保存");
    const saved = savedForm(requests);
    expect(saved.fieldSettings).toContainEqual({
      propertyId: "rank",
      required: true,
    });
    expect(saved.fieldSources).toContainEqual({
      propertyId: "rank",
      source: "at-save",
      type: "select",
    });
  });
});
