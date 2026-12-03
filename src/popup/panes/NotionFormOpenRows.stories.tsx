import "@/styles/tokens/primitives.css";
import "@/styles/tokens/semantic.css";
import "@/styles/base.css";
import "@/styles/layout.css";
import "@/styles/utilities.css";
import "@/styles/tokens/components.css";

import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, userEvent, waitFor, within } from "storybook/test";
import {
  expectSingleLineRows,
  part,
  rowNamed,
  rowOf,
  summaries,
} from "./notionFormRowsStoryKit";
import {
  bookmarkBlocksForm,
  contentRowsForm,
  openRowsForm,
  openRowsProperties,
  storyRuntime,
} from "./notionOptionsStoryFixtures";
import {
  expectReadable,
  OptionsSurface,
  openEditor,
  optionsStoryArgs,
  optionsViewports,
  required,
} from "./notionOptionsStorySurface";

const SET_FALLBACK = "取得できないときの値を設定";
const GROUP_LABEL = "ページから取得";
const ANY_TOGGLE = /の編集欄$/u;
const ANY_ROW_CONTROL = /の値の編集$|の編集欄$/u;
const FIXED_OPTION = /固定値/u;
const SETTINGS_BUTTON = /の設定$/u;
const VISUALLY_HIDDEN_MAX_SIZE = 1;

const meta = {
  args: optionsStoryArgs(storyRuntime(openRowsForm, openRowsProperties)),
  component: OptionsSurface,
  globals: { theme: "light", viewport: { value: "optionsWide" } },
  parameters: {
    layout: "fullscreen",
    viewport: { options: optionsViewports },
  },
  tags: ["test"],
  title: "Popup/Panes/Notion Form Open Rows",
} satisfies Meta<typeof OptionsSurface>;

export default meta;
type Story = StoryObj<typeof meta>;

const page = () => within(document.body);
const round = (value: number) => Math.round(value);

function toggleOf(summary: HTMLElement, name: string): HTMLElement {
  return within(summary).getByRole("button", { name: `「${name}」の編集欄` });
}

function valueButtonOf(summary: HTMLElement, name: string): HTMLElement {
  return within(summary).getByRole("button", { name: `「${name}」の値の編集` });
}

function sourceSelectOf(summary: HTMLElement, name: string): HTMLElement {
  return within(summary).getByLabelText(`「${name}」の値の取得元`);
}

function firstPanelControl(summary: HTMLElement): HTMLElement {
  const panel = required(
    summary
      .closest(".notion-row")
      ?.querySelector<HTMLElement>(".notion-row-panel"),
    "panel"
  );
  return required(
    panel.querySelector<HTMLElement>("button, input, textarea"),
    "first panel control"
  );
}

function anchors(summary: HTMLElement) {
  const buttons = within(summary).getAllByRole("button");
  const name = part(summary, "notion-row-name").getBoundingClientRect();
  return {
    arrow: round(
      part(summary, "notion-row-arrow").getBoundingClientRect().left
    ),
    badges: round(
      part(summary, "notion-row-badges").getBoundingClientRect().left
    ),
    height: round(summary.getBoundingClientRect().height),
    menu: round(required(buttons.at(-1), "menu").getBoundingClientRect().left),
    name: round(name.left),
    toggle: round(
      within(summary)
        .getAllByRole("button", { name: ANY_TOGGLE })[0]
        .getBoundingClientRect().left
    ),
  };
}

async function expectValueReplacedBySelect(
  fields: HTMLElement,
  name: string
): Promise<void> {
  const closed = rowOf(fields, name);
  const before = anchors(closed);
  const chipsLeft = round(
    part(closed, "notion-row-chips").getBoundingClientRect().left
  );
  await userEvent.click(valueButtonOf(closed, name));
  const open = rowOf(fields, name);
  const select = sourceSelectOf(open, name);
  await expect(select).toHaveFocus();
  await expect(toggleOf(open, name)).toHaveAttribute("aria-expanded", "true");
  await expect(open.querySelector(".notion-row-chips")).toBeNull();
  await expect(
    within(open).queryByRole("button", { name: `「${name}」の値の編集` })
  ).toBeNull();
  const editor = part(open, "notion-row-editor").getBoundingClientRect();
  await expect(round(editor.left)).toBe(chipsLeft);
  await expect(editor.right).toBeLessThanOrEqual(
    part(open, "notion-row-value").getBoundingClientRect().right
  );
  await expect(anchors(open)).toEqual(before);
  await expect(
    round(firstPanelControl(open).getBoundingClientRect().left)
  ).toBe(round(editor.left));
}

async function expectFixedValueNamedByRowOnly(
  fields: HTMLElement,
  name: string
): Promise<void> {
  const panel = required(
    rowOf(fields, name)
      .closest(".notion-row")
      ?.querySelector<HTMLElement>(".notion-row-panel"),
    "panel"
  );
  await expect(within(panel).getByRole("combobox", { name })).toBeVisible();
  const label = within(panel).getByText(name, { selector: "label" });
  await expect(label.getBoundingClientRect().height).toBeLessThanOrEqual(
    VISUALLY_HIDDEN_MAX_SIZE
  );
}

async function expectToggleKeepsFocus(
  fields: HTMLElement,
  name: string
): Promise<void> {
  const summary = rowOf(fields, name);
  const toggle = toggleOf(summary, name);
  await userEvent.click(toggle);
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await expect(toggle).toHaveFocus();
  await expect(sourceSelectOf(summary, name)).toBeVisible();
  sourceSelectOf(summary, name).focus();
  await expect(sourceSelectOf(summary, name)).toHaveFocus();
  await userEvent.click(toggle);
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(toggle).toHaveFocus();
}

async function expectMenuEditMovesToEditor(
  fields: HTMLElement,
  name: string
): Promise<void> {
  const summary = rowOf(fields, name);
  await userEvent.click(
    within(summary).getByRole("button", { name: `「${name}」の設定` })
  );
  await userEvent.click(
    await page().findByRole("menuitem", { name: "値を編集" })
  );
  await waitFor(() => expect(sourceSelectOf(summary, name)).toHaveFocus());
}

async function expectCoverEditor(fields: HTMLElement): Promise<void> {
  const cover = rowOf(fields, "表紙");
  await userEvent.click(valueButtonOf(cover, "表紙"));
  await expect(sourceSelectOf(cover, "表紙")).toHaveFocus();
  const panel = required(
    cover
      .closest(".notion-row")
      ?.querySelector<HTMLElement>(".notion-row-panel"),
    "cover panel"
  );
  await expect(getComputedStyle(panel).display).toBe("none");
}

async function expectUrlRowStaysOpen(fields: HTMLElement): Promise<void> {
  const closed = rowOf(fields, "Original URL");
  const nameLeft = round(
    part(closed, "notion-row-name").getBoundingClientRect().left
  );
  await userEvent.click(valueButtonOf(closed, "Original URL"));
  const open = rowOf(fields, "Original URL");
  const select = within(open).getByLabelText("元ページの URL を入れる列");
  await expect(select).toHaveFocus();
  await expect(
    round(part(open, "notion-row-name-editor").getBoundingClientRect().left)
  ).toBe(nameLeft);
  await expect(part(open, "chip-soft")).toHaveTextContent("ページ URL");
  await expect(
    round(firstPanelControl(open).getBoundingClientRect().left)
  ).toBe(round(part(open, "notion-row-chips").getBoundingClientRect().left));

  toggleOf(open, "Original URL").focus();
  await userEvent.click(valueButtonOf(open, "Original URL"));
  await expect(toggleOf(open, "Original URL")).toHaveAttribute(
    "aria-expanded",
    "true"
  );
  await expect(select).toHaveFocus();
}

async function expectReadableOpenControls(fields: HTMLElement): Promise<void> {
  const note = rowOf(fields, "Note");
  await userEvent.click(valueButtonOf(note, "Note"));
  const fallback = within(
    note.closest<HTMLElement>(".notion-row") ?? note
  ).getByRole("button", { name: SET_FALLBACK });
  await expectReadable([
    sourceSelectOf(note, "Note"),
    fallback,
    part(rowOf(fields, "Pinned"), "chip-neutral"),
    part(rowOf(fields, "Published"), "chip-soft"),
  ]);
}

const openRows: Story["play"] = async ({ canvasElement }) => {
  const canvas = within(canvasElement);
  await openEditor(canvas);
  const fields = canvas.getByRole("group", { name: "フィールド" });
  await expectValueReplacedBySelect(fields, "Status");
  await expectFixedValueNamedByRowOnly(fields, "Status");
  await expectValueReplacedBySelect(fields, "Name");
  await expectToggleKeepsFocus(fields, "Tags");
  await expectMenuEditMovesToEditor(fields, "Summary");
  await expectCoverEditor(fields);
  await expectUrlRowStaysOpen(fields);
  await expectSingleLineRows(fields);
  await expectReadableOpenControls(fields);
};

export const OpenRows: Story = { play: openRows };

export const OpenRowsDark: Story = {
  globals: { theme: "dark" },
  play: openRows,
};

function latestPopup(): HTMLElement {
  return required(
    [...document.body.querySelectorAll<HTMLElement>(".mbu-select-popup")].at(
      -1
    ),
    "select popup"
  );
}

function optionTexts(popup: HTMLElement): string[] {
  return within(popup)
    .getAllByRole("option")
    .map((option) => (option.textContent ?? "").replace("✓", "").trim());
}

async function closeSelect(select: HTMLElement): Promise<void> {
  await userEvent.keyboard("{Escape}");
  await waitFor(() => expect(select).toHaveAttribute("aria-expanded", "false"));
}

async function openSourceSelect(
  fields: HTMLElement,
  name: string
): Promise<{ popup: HTMLElement; select: HTMLElement }> {
  const row = rowOf(fields, name);
  await userEvent.click(valueButtonOf(row, name));
  const select = sourceSelectOf(row, name);
  await userEvent.click(select);
  await waitFor(() => expect(select).toHaveAttribute("aria-expanded", "true"));
  return { popup: latestPopup(), select };
}

export const SourceOptionGroups: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await openEditor(canvas);
    const fields = canvas.getByRole("group", { name: "フィールド" });

    const memo = await openSourceSelect(fields, "Memo");
    const group = required(
      memo.popup.querySelector<HTMLElement>(".mbu-select-group"),
      "group"
    );
    await expect(
      required(
        memo.popup.querySelector<HTMLElement>(".mbu-select-group-label"),
        "group label"
      )
    ).toHaveTextContent(GROUP_LABEL);
    const texts = optionTexts(memo.popup);
    const list = required(
      memo.popup.querySelector<HTMLElement>(".mbu-select-list"),
      "list"
    );
    await expect(getComputedStyle(list).maxHeight).toBe("280px");
    await expect(texts.slice(-2)).toEqual(["固定値", "なし"]);
    await expect(
      within(group).queryByRole("option", { name: FIXED_OPTION })
    ).toBeNull();
    await expect(within(group).getAllByRole("option")).toHaveLength(
      texts.length - 2
    );
    await expect(
      required(group.nextElementSibling, "separator after the group").classList
    ).toContain("mbu-select-separator");
    await expect(
      memo.popup.getBoundingClientRect().width
    ).toBeGreaterThanOrEqual(memo.select.getBoundingClientRect().width);
    await userEvent.click(
      within(memo.popup).getByRole("option", { name: FIXED_OPTION })
    );
    await expect(memo.select).toHaveTextContent("固定値");

    const status = await openSourceSelect(fields, "Status");
    const statusList = required(
      status.popup.querySelector<HTMLElement>(".mbu-select-list"),
      "list"
    );
    await expect(statusList.scrollHeight).toBeLessThanOrEqual(
      statusList.clientHeight
    );
    await expect(
      getComputedStyle(statusList).getPropertyValue("--mbu-select-list-fade")
    ).toBe("0px");
    await expect(optionTexts(status.popup)).toEqual([
      "未選択",
      "固定値",
      "保存時に選択する",
    ]);
    await expect(
      status.popup.querySelector(".mbu-select-group-label")
    ).toBeNull();
    await closeSelect(status.select);

    const cover = await openSourceSelect(fields, "表紙");
    const coverTexts = optionTexts(cover.popup);
    await expect(coverTexts).not.toContain("固定値");
    await expect(coverTexts.at(-1)).toBe("なし");
    await expect(
      required(
        cover.popup.querySelector<HTMLElement>(".mbu-select-group-label"),
        "cover group label"
      )
    ).toHaveTextContent(GROUP_LABEL);
    await closeSelect(cover.select);

    const title = await openSourceSelect(fields, "Name");
    await expect(optionTexts(title.popup)).not.toContain("なし");
  },
};

export const FallbackValues: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await openEditor(canvas);
    const fields = canvas.getByRole("group", { name: "フィールド" });

    const note = rowOf(fields, "Note");
    await userEvent.click(valueButtonOf(note, "Note"));
    const notePanel = within(
      required(note.closest<HTMLElement>(".notion-row"), "note row")
    );
    await expect(
      notePanel.queryByLabelText("「Note」のタイトル取得失敗時の固定値")
    ).toBeNull();
    await userEvent.click(
      notePanel.getByRole("button", { name: SET_FALLBACK })
    );
    const input = notePanel.getByLabelText(
      "「Note」のタイトル取得失敗時の固定値"
    );
    await expect(input).toHaveFocus();
    await userEvent.type(input, "予備");
    await userEvent.clear(input);
    await expect(input).toBeVisible();
    await userEvent.click(toggleOf(note, "Note"));
    await userEvent.click(toggleOf(note, "Note"));
    await expect(
      notePanel.getByRole("button", { name: SET_FALLBACK })
    ).toBeVisible();

    const memo = rowOf(fields, "Memo");
    await userEvent.click(valueButtonOf(memo, "Memo"));
    await expect(
      within(
        required(memo.closest<HTMLElement>(".notion-row"), "memo row")
      ).getByLabelText("「Memo」のタイトル取得失敗時の固定値")
    ).toHaveValue("Notes");

    const title = rowOf(fields, "Name");
    await userEvent.click(valueButtonOf(title, "Name"));
    const titlePanel = within(
      required(title.closest<HTMLElement>(".notion-row"), "title row")
    );
    await userEvent.click(
      titlePanel.getByRole("button", { name: SET_FALLBACK })
    );
    await expect(
      titlePanel.getByLabelText("取得できない場合のタイトル")
    ).toHaveFocus();

    const url = rowOf(fields, "Original URL");
    await userEvent.click(valueButtonOf(url, "Original URL"));
    await expect(
      within(
        required(url.closest<HTMLElement>(".notion-row"), "url row")
      ).getByLabelText("取得できない場合の URL")
    ).toHaveValue("https://example.com/");
  },
};

export const UnopenableRows: Story = {
  args: { runtime: storyRuntime(contentRowsForm) },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await openEditor(canvas);
    const blocks = canvas.getByRole("group", {
      name: "ページに入れるブロック",
    });
    const image = rowNamed(blocks, "画像");
    const pageBody = rowNamed(blocks, "ページ本文");
    const divider = rowNamed(blocks, "区切り線");
    await expect(
      within(pageBody).queryByRole("button", { name: ANY_ROW_CONTROL })
    ).toBeNull();
    await expect(
      within(divider).queryByRole("button", { name: ANY_ROW_CONTROL })
    ).toBeNull();
    await expect(within(pageBody).queryAllByRole("button")).toHaveLength(0);
    await expect(within(divider).getAllByRole("button")).toHaveLength(1);
    const toggleLeft = round(
      within(image)
        .getByRole("button", { name: ANY_TOGGLE })
        .getBoundingClientRect().left
    );
    await expect(
      round(
        required(
          pageBody.querySelector<HTMLElement>(".notion-row-spacer"),
          "spacer"
        ).getBoundingClientRect().left
      )
    ).toBe(toggleLeft);
    await expectSingleLineRows(blocks);
    await expect(summaries(blocks).length).toBeGreaterThan(2);
  },
};

const WEB_PAGE_OPTION = /Web ページ/u;
const BOOKMARK_OPTION = /リンクのみ/u;
const PUBLIC_HTTPS_ERROR =
  "公開 HTTPS の URL を2,000文字以内で入力してください。";

function disabledOf(summary: HTMLElement, name: string): boolean[] {
  return [
    toggleOf(summary, name),
    valueButtonOf(summary, name),
    within(summary).getByRole("button", { name: `「${name}」の設定` }),
  ].map((control) => control.hasAttribute("disabled"));
}

async function chooseClipAction(
  canvas: ReturnType<typeof within>,
  option: RegExp
): Promise<void> {
  const method = canvas.getByRole("radiogroup", { name: "保存方法" });
  await userEvent.click(within(method).getByRole("radio", { name: option }));
}

export const BookmarkPausesBlockRows: Story = {
  args: { runtime: storyRuntime(bookmarkBlocksForm) },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await openEditor(canvas);
    const blocks = canvas.getByRole("group", {
      name: "ページに入れるブロック",
    });
    const image = rowOf(blocks, "ブロック 1（画像）");
    const text = rowOf(blocks, "ブロック 2（テキスト）");
    await expect(disabledOf(image, "ブロック 1（画像）")).toEqual([
      true,
      true,
      true,
    ]);
    await expect(disabledOf(text, "ブロック 2（テキスト）")).toEqual([
      true,
      true,
      true,
    ]);
    await expect(
      canvas.getByRole("button", { name: "ブロックを追加" })
    ).toBeDisabled();

    await chooseClipAction(canvas, WEB_PAGE_OPTION);
    await userEvent.click(valueButtonOf(image, "ブロック 1（画像）"));
    const url = () => within(blocks).getByLabelText("URL");
    await userEvent.clear(url());
    await userEvent.type(url(), "http://images.example.com/a.png");
    await userEvent.click(toggleOf(image, "ブロック 1（画像）"));
    await chooseClipAction(canvas, BOOKMARK_OPTION);

    const save = canvas.getByRole("button", { name: "フォームを保存" });
    await userEvent.click(save);
    await expect(toggleOf(image, "ブロック 1（画像）")).toHaveAttribute(
      "aria-expanded",
      "true"
    );
    await expect(toggleOf(image, "ブロック 1（画像）")).toBeDisabled();
    await expect(toggleOf(text, "ブロック 2（テキスト）")).toHaveAttribute(
      "aria-expanded",
      "false"
    );
    await expect(within(blocks).getByText(PUBLIC_HTTPS_ERROR)).toBeVisible();
    await expect(url()).toBeDisabled();
    await expect(save).toHaveFocus();
    const lockedValue = valueButtonOf(image, "ブロック 1（画像）");
    await expect(lockedValue).toBeDisabled();
    await expect(getComputedStyle(lockedValue).opacity).toBe("1");
    await expect(
      getComputedStyle(part(image, "notion-row-chips")).opacity
    ).toBe("1");
    await expectReadable([part(image, "chip-neutral")]);

    await chooseClipAction(canvas, WEB_PAGE_OPTION);
    await waitFor(() => expect(url()).toBeEnabled());
    await userEvent.clear(url());
    await userEvent.type(url(), "https://images.example.com/a.png");
    await expect(toggleOf(image, "ブロック 1（画像）")).toBeEnabled();
    await userEvent.click(toggleOf(image, "ブロック 1（画像）"));
    await expect(toggleOf(image, "ブロック 1（画像）")).toHaveAttribute(
      "aria-expanded",
      "false"
    );
  },
};

async function openByValueButtons(
  fields: HTMLElement,
  names: string[]
): Promise<void> {
  await names.reduce(async (previous, name) => {
    await previous;
    await userEvent.click(valueButtonOf(rowOf(fields, name), name));
  }, Promise.resolve());
}

async function expectEditorsInsideRows(fields: HTMLElement): Promise<void> {
  const scroller = document.documentElement;
  await expect(scroller.scrollWidth).toBeLessThanOrEqual(scroller.clientWidth);
  const editors = [
    ...fields.querySelectorAll<HTMLElement>(
      ".notion-row-editor, .notion-row-name-editor"
    ),
  ];
  await expect(editors.length).toBeGreaterThan(0);
  const escaping = editors.filter((editor) => {
    const summary = required(
      editor.closest<HTMLElement>(".notion-row-summary"),
      "summary"
    ).getBoundingClientRect();
    const box = editor.getBoundingClientRect();
    const control = required(
      editor.querySelector<HTMLElement>("[role='combobox']"),
      "select"
    ).getBoundingClientRect();
    return (
      box.left < summary.left ||
      box.right > summary.right ||
      control.right > box.right + 1
    );
  });
  await expect(escaping).toEqual([]);
}

async function expectFocusClearOfFooter(footer: HTMLElement): Promise<void> {
  const focused = required(document.activeElement, "focused control");
  await waitFor(() =>
    expect(focused.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      footer.getBoundingClientRect().top
    )
  );
}

export const OpenRowsPopupSize: Story = {
  globals: { viewport: { value: "popupSize" } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await openEditor(canvas);
    const fields = canvas.getByRole("group", { name: "フィールド" });
    await openByValueButtons(fields, ["Status", "Memo", "Original URL"]);
    await expectEditorsInsideRows(fields);

    const footer = required(
      canvasElement.querySelector<HTMLElement>(".notion-form-footer"),
      "footer"
    );
    const last = required(summaries(fields).at(-1), "last row");
    await userEvent.click(within(last).getAllByRole("button")[0]);
    await expectFocusClearOfFooter(footer);
    await userEvent.tab();
    await expectFocusClearOfFooter(footer);
    await userEvent.tab();
    await expectFocusClearOfFooter(footer);
    await expect(
      within(last).getByRole("button", { name: SETTINGS_BUTTON })
    ).toHaveFocus();
  },
};

export const OpenRowsNarrow: Story = {
  globals: { viewport: { value: "optionsNarrow" } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await openEditor(canvas);
    const fields = canvas.getByRole("group", { name: "フィールド" });
    await openByValueButtons(fields, ["Status", "Memo", "Original URL"]);
    await expectEditorsInsideRows(fields);
    const statusRow = rowOf(fields, "Status");
    await expect(
      round(firstPanelControl(statusRow).getBoundingClientRect().left)
    ).toBe(
      round(part(statusRow, "notion-row-icon").getBoundingClientRect().left)
    );
    const closedChips = part(rowOf(fields, "Published"), "notion-row-chips");
    await expect(
      round(
        part(
          rowOf(fields, "Status"),
          "notion-row-editor"
        ).getBoundingClientRect().left
      )
    ).toBe(round(closedChips.getBoundingClientRect().left));
    const { popup } = await openSourceSelect(fields, "Tags");
    await expect(popup.getBoundingClientRect().right).toBeLessThanOrEqual(
      window.innerWidth
    );
  },
};

const openBlockRows: Story["play"] = async ({ canvasElement }) => {
  const canvas = within(canvasElement);
  await openEditor(canvas);
  const blocks = canvas.getByRole("group", { name: "ページに入れるブロック" });
  const text = rowOf(blocks, "ブロック 3（テキスト）");
  await userEvent.click(valueButtonOf(text, "ブロック 3（テキスト）"));
  await expect(toggleOf(text, "ブロック 3（テキスト）")).toHaveAttribute(
    "aria-expanded",
    "true"
  );
  await expect(
    within(blocks).getByRole("textbox", { name: "テキストの内容" })
  ).toHaveFocus();
  await expect(part(text, "chip-neutral")).toBeVisible();
  await expect(
    round(firstPanelControl(text).getBoundingClientRect().left)
  ).toBe(round(part(text, "notion-row-icon").getBoundingClientRect().left));

  toggleOf(text, "ブロック 3（テキスト）").focus();
  await userEvent.click(valueButtonOf(text, "ブロック 3（テキスト）"));
  await expect(toggleOf(text, "ブロック 3（テキスト）")).toHaveAttribute(
    "aria-expanded",
    "true"
  );
  await expect(
    within(blocks).getByRole("textbox", { name: "テキストの内容" })
  ).toHaveFocus();

  const image = rowOf(blocks, "ブロック 1（画像）");
  await userEvent.click(valueButtonOf(image, "ブロック 1（画像）"));
  await expect(
    within(blocks).getByLabelText("「ブロック 1（画像）」の値の取得元")
  ).toHaveFocus();
  await expectReadable([
    part(text, "chip-neutral"),
    part(image, "chip-soft"),
    within(blocks).getByLabelText("「ブロック 1（画像）」の値の取得元"),
  ]);
  await expectSingleLineRows(blocks);
};

export const OpenBlockRows: Story = {
  args: { runtime: storyRuntime(contentRowsForm) },
  play: openBlockRows,
};

export const OpenBlockRowsDark: Story = {
  args: { runtime: storyRuntime(contentRowsForm) },
  globals: { theme: "dark" },
  play: openBlockRows,
};
