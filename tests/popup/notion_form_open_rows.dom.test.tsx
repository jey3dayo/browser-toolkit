import { act } from "react";
import { describe, expect, it } from "vitest";
import { TitlePanel } from "@/popup/panes/notion/NotionFieldPanels";
import { focusRowEditor } from "@/popup/panes/notion/notionRowFocus";
import type { NotionDatabaseSchema, NotionForm } from "@/schemas/notion";
import { flush } from "../helpers/async";
import { inputValue, selectBaseUiOption } from "../helpers/forms";

import {
  click,
  dom,
  editorRuntime,
  FORM,
  getButton,
  noop,
  registerNotionPaneFixture,
  renderFormEditor,
  root,
} from "./notion_pane_fixture";

registerNotionPaneFixture();

const SET_FALLBACK = "取得できないときの値を設定";
const MEMO_FALLBACK_LABEL = "「備考」のタイトル取得失敗時の固定値";
const FILLED_MEMO_FALLBACK_LABEL = "「メモ」のタイトル取得失敗時の固定値";
const TITLE_FALLBACK_LABEL = "取得できない場合のタイトル";
const URL_FALLBACK_LABEL = "取得できない場合の URL";

const columns: NotionDatabaseSchema["properties"] = [
  { id: "title", name: "Title", type: "title" },
  { id: "source", name: "元の URL", type: "url" },
  { id: "plain", name: "項目A", type: "rich_text" },
  { id: "empty-memo", name: "備考", type: "rich_text" },
  { id: "filled-memo", name: "メモ", type: "rich_text" },
];

const rowsForm: NotionForm = {
  ...FORM,
  defaults: [
    { propertyId: "title", type: "title", value: "初期タイトル" },
    { propertyId: "filled-memo", type: "rich_text", value: "予備のメモ" },
    {
      propertyId: "source",
      type: "url",
      value: "https://example.test/default",
    },
  ],
  defaultUrl: undefined,
  fieldSources: [
    { propertyId: "plain", source: "none", type: "rich_text" },
    { propertyId: "empty-memo", source: "page-title", type: "rich_text" },
    { propertyId: "filled-memo", source: "page-title", type: "rich_text" },
  ],
  urlPropertyId: "source",
};

const active = () => dom.window.document.activeElement;
const labelOf = (element: Element | null) =>
  element?.getAttribute("aria-label");
const expanded = (name: string) =>
  getButton(`「${name}」の編集欄`).getAttribute("aria-expanded");

function controlLabelled(label: string): HTMLElement | null {
  return (
    [...dom.window.document.querySelectorAll("label")].find(
      (item) => item.textContent?.trim() === label
    )?.control ?? null
  );
}

function textControl(label: string): HTMLInputElement | HTMLTextAreaElement {
  const control = controlLabelled(label);
  if (
    control instanceof dom.window.HTMLInputElement ||
    control instanceof dom.window.HTMLTextAreaElement
  ) {
    return control;
  }
  throw new Error(`Text control not found: ${label}`);
}

const hasButton = (name: string) =>
  [...dom.window.document.querySelectorAll("button")].some(
    (button) => (button.textContent?.trim() ?? "") === name
  );

async function type(label: string, value: string) {
  await act(async () => {
    inputValue(dom.window, textControl(label), value);
    await flush(dom.window);
  });
}

async function chooseSource(name: string, option: string) {
  const trigger = dom.window.document.querySelector<HTMLElement>(
    `[aria-label="「${name}」の値の取得元"]`
  );
  if (!trigger) {
    throw new Error(`Source select not found: ${name}`);
  }
  await act(async () => {
    await selectBaseUiOption(dom.window, trigger, option);
  });
}

async function renderRows(
  form: NotionForm = rowsForm,
  properties: NotionDatabaseSchema["properties"] = columns
) {
  const { requests, runtime } = editorRuntime(form, properties);
  await renderFormEditor(runtime, form);
  return requests;
}

describe("Notion form rows: opening and focus", () => {
  it("moves focus to the editor when the value button opens a row, and keeps it on the toggle when the toggle does", async () => {
    await renderRows();
    await click("「項目A」の値の編集");
    expect(expanded("項目A")).toBe("true");
    expect(labelOf(active())).toBe("「項目A」の値の取得元");

    await click("「項目A」の編集欄");
    expect(expanded("項目A")).toBe("false");
    expect(labelOf(active())).toBe("「項目A」の編集欄");

    await click("「項目A」の編集欄");
    expect(expanded("項目A")).toBe("true");
    expect(labelOf(active())).toBe("「項目A」の編集欄");
  });

  it("replaces the value with the source select while open and does not show both", async () => {
    await renderRows();
    expect(
      dom.window.document.querySelector('[aria-label="「項目A」の値の取得元"]')
    ).toBeNull();
    await click("「項目A」の値の編集");
    expect(() => getButton("「項目A」の値の編集")).toThrow();
    expect(
      dom.window.document.querySelector('[aria-label="「項目A」の値の取得元"]')
    ).not.toBeNull();
  });

  it("keeps the URL row open and moves focus to the column select when its value button is pressed again", async () => {
    await renderRows();
    await click("「元の URL」の値の編集");
    expect(expanded("元の URL")).toBe("true");
    expect(labelOf(active())).toBe("元ページの URL を入れる列");

    getButton("「項目A」の編集欄").focus();
    await click("「元の URL」の値の編集");
    expect(expanded("元の URL")).toBe("true");
    expect(labelOf(active())).toBe("元ページの URL を入れる列");
  });

  it("opens the URL row on its fallback control when the destination has no URL column to choose", async () => {
    await renderRows(
      {
        ...rowsForm,
        defaults: rowsForm.defaults.filter(
          ({ propertyId }) => propertyId !== "source"
        ),
        urlPropertyId: undefined,
      },
      columns.filter((column) => column.type !== "url")
    );
    await click("「タイトルのリンク」の値の編集");
    expect(expanded("タイトルのリンク")).toBe("true");
    expect(
      dom.window.document.querySelector(
        '[aria-label="元ページの URL を入れる列"]'
      )
    ).toBeNull();
    expect(active()).toBe(getButton(SET_FALLBACK));
  });

  it("offers no value button or toggle for a row that cannot be opened", async () => {
    const form: NotionForm = {
      ...rowsForm,
      clipAction: "webpage-content",
      content: {
        blocks: [{ position: "after", type: "divider" }],
        pageContent: true,
      },
    };
    await renderRows(form);
    for (const name of ["ページ本文", "ブロック 1（区切り線）"]) {
      expect(() => getButton(`「${name}」の値の編集`)).toThrow();
      expect(() => getButton(`「${name}」の編集欄`)).toThrow();
    }
  });
});

describe("Notion form rows: fallback value", () => {
  it("shows a button when the row opens without a value, and focuses the input it reveals", async () => {
    await renderRows();
    await click("「備考」の値の編集");
    expect(hasButton(SET_FALLBACK)).toBe(true);
    expect(controlLabelled(MEMO_FALLBACK_LABEL)).toBeNull();
    await click(SET_FALLBACK);
    expect(active()).toBe(textControl(MEMO_FALLBACK_LABEL));
  });

  it("shows the input right away when the row opens with a value", async () => {
    await renderRows();
    await click("「メモ」の値の編集");
    expect(textControl(FILLED_MEMO_FALLBACK_LABEL).value).toBe("予備のメモ");
    expect(hasButton(SET_FALLBACK)).toBe(false);
  });

  it("keeps the input after it is emptied, until the row is closed and opened again", async () => {
    await renderRows();
    await click("「メモ」の値の編集");
    await type(FILLED_MEMO_FALLBACK_LABEL, "");
    expect(textControl(FILLED_MEMO_FALLBACK_LABEL).value).toBe("");
    expect(hasButton(SET_FALLBACK)).toBe(false);

    await click("「メモ」の編集欄");
    await click("「メモ」の編集欄");
    expect(controlLabelled(FILLED_MEMO_FALLBACK_LABEL)).toBeNull();
    expect(hasButton(SET_FALLBACK)).toBe(true);
  });

  it("keeps the input when the source is switched away and back while the row stays open", async () => {
    await renderRows();
    await click("「メモ」の値の編集");
    await type(FILLED_MEMO_FALLBACK_LABEL, "");
    await chooseSource("メモ", "固定値");
    await chooseSource("メモ", "ページタイトル");
    expect(textControl(FILLED_MEMO_FALLBACK_LABEL).value).toBe("");
    expect(hasButton(SET_FALLBACK)).toBe(false);
  });

  it("covers the original URL row too", async () => {
    await renderRows();
    await click("「元の URL」の値の編集");
    expect(textControl(URL_FALLBACK_LABEL).value).toBe(
      "https://example.test/default"
    );
    await type(URL_FALLBACK_LABEL, "");
    expect(hasButton(SET_FALLBACK)).toBe(false);
    await click("「元の URL」の編集欄");
    await click("「元の URL」の編集欄");
    expect(hasButton(SET_FALLBACK)).toBe(true);
  });

  it("shows the input with the reason when the fallback has a save error even if it is empty", async () => {
    await act(async () => {
      root.render(
        <TitlePanel
          disabled={false}
          error="タイトルを確認してください。"
          id="title-fallback"
          onChange={noop}
          source="page-title"
          value=""
        />
      );
      await flush(dom.window);
    });
    expect(textControl(TITLE_FALLBACK_LABEL).value).toBe("");
    expect(
      dom.window.document.querySelector('[role="alert"]')?.textContent
    ).toBe("タイトルを確認してください。");
    expect(hasButton(SET_FALLBACK)).toBe(false);
  });

  it("disables the button that reveals the input while the panel is disabled", async () => {
    await act(async () => {
      root.render(
        <TitlePanel
          disabled
          id="title-fallback"
          onChange={noop}
          source="page-title"
          value=""
        />
      );
      await flush(dom.window);
    });
    expect(getButton(SET_FALLBACK).disabled).toBe(true);
  });
});

describe("Notion form rows: Bookmark pauses added blocks", () => {
  const blocksForm: NotionForm = {
    ...rowsForm,
    clipAction: "bookmark",
    content: {
      blocks: [
        {
          position: "after",
          source: "fixed",
          type: "image",
          url: "http://images.example.com/a.png",
        },
        { position: "after", text: "メモ", type: "paragraph" },
      ],
      pageContent: true,
    },
  };
  const imageToggle = () => getButton("「ブロック 1（画像）」の編集欄");
  const imageValue = () => getButton("「ブロック 1（画像）」の値の編集");

  async function switchClipAction(label: string) {
    const radio = [
      ...dom.window.document.querySelectorAll<HTMLElement>('[role="radio"]'),
    ].find(
      (candidate) => candidate.closest("label")?.textContent?.trim() === label
    );
    if (!radio) {
      throw new Error(`Clip action not found: ${label}`);
    }
    await act(async () => {
      radio.click();
      await flush(dom.window);
    });
  }

  it("cannot open or close block rows on Bookmark, and keeps a row opened by an error open", async () => {
    await renderRows(blocksForm);
    for (const name of ["ブロック 1（画像）", "ブロック 2（テキスト）"]) {
      expect(getButton(`「${name}」の編集欄`).disabled).toBe(true);
      expect(getButton(`「${name}」の値の編集`).disabled).toBe(true);
    }
    expect(getButton("ブロックを追加").disabled).toBe(true);

    await click("フォームを保存");
    expect(imageToggle().getAttribute("aria-expanded")).toBe("true");
    expect(imageToggle().disabled).toBe(true);
    expect(imageValue().disabled).toBe(true);
    expect(
      [...dom.window.document.querySelectorAll('[role="alert"]')].some(
        (alert) => alert.textContent?.includes("公開 HTTPS の URL")
      )
    ).toBe(true);
    expect(textControl("URL").disabled).toBe(true);
    expect(
      getButton("「ブロック 2（テキスト）」の編集欄").getAttribute(
        "aria-expanded"
      )
    ).toBe("false");
  });

  it("lets the open row be edited once the form is switched to Web page", async () => {
    await renderRows(blocksForm);
    await click("フォームを保存");
    await switchClipAction("Web ページ");
    expect(imageToggle().disabled).toBe(false);
    expect(imageValue().disabled).toBe(false);
    expect(textControl("URL").disabled).toBe(false);
    await type("URL", "https://images.example.com/a.png");
    await click("「ブロック 1（画像）」の編集欄");
    expect(imageToggle().getAttribute("aria-expanded")).toBe("false");
  });

  it("moves focus to the first control of a block when its value button opens it", async () => {
    await renderRows({ ...blocksForm, clipAction: "webpage-content" });
    await click("「ブロック 2（テキスト）」の値の編集");
    expect(active()).toBe(textControl("テキストの内容"));
    getButton("「項目A」の編集欄").focus();
    await click("「ブロック 2（テキスト）」の値の編集");
    expect(
      getButton("「ブロック 2（テキスト）」の編集欄").getAttribute(
        "aria-expanded"
      )
    ).toBe("true");
    expect(active()).toBe(textControl("テキストの内容"));
  });
});

describe("Notion form rows: focus fallback", () => {
  it("puts focus on the row toggle when the first control of the editor is disabled", () => {
    const { document } = dom.window;
    const host = document.createElement("div");
    host.innerHTML = `
      <button data-field-toggle="row" type="button">toggle</button>
      <span data-field-editor="row"><button disabled type="button">select</button></span>
      <div data-field-panel="row"><input /></div>`;
    document.body.append(host);
    focusRowEditor(host, "row");
    expect(document.activeElement).toBe(
      host.querySelector("[data-field-toggle]")
    );
    host.remove();
  });
});
