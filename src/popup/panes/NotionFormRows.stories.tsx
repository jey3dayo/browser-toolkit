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
  summaries,
} from "./notionFormRowsStoryKit";
import {
  closedRowsForm,
  closedRowsProperties,
  contentRowsForm,
  LONG_COLUMN_NAME,
  LONG_TOPIC_NAMES,
  storyRuntime,
} from "./notionOptionsStoryFixtures";
import {
  distinct,
  expectReadable,
  OptionsSurface,
  openEditor,
  optionsStoryArgs,
  optionsViewports,
  required,
} from "./notionOptionsStorySurface";

const READABLE_VALUE_MIN_WIDTH = 96;
const LEAD_CHIP_MIN_WIDTH = 72;
const STACKED_MAX_WIDTH = 520;
const TIGHT_MARGIN = 20;
const RESTING_LINE_TOLERANCE = 1;

const meta = {
  args: optionsStoryArgs(storyRuntime(closedRowsForm, closedRowsProperties)),
  component: OptionsSurface,
  globals: { theme: "light", viewport: { value: "optionsWide" } },
  parameters: {
    layout: "fullscreen",
    viewport: { options: optionsViewports },
  },
  tags: ["test"],
  title: "Popup/Panes/Notion Form Rows",
} satisfies Meta<typeof OptionsSurface>;

export default meta;
type Story = StoryObj<typeof meta>;

async function expectValueKinds(fields: HTMLElement): Promise<void> {
  const title = rowNamed(fields, "Name");
  const pageChip = part(title, "chip-soft");
  await expect(pageChip).toHaveTextContent("ページタイトル");
  await expect(pageChip.querySelector("svg")).not.toBeNull();
  await expect(part(title, "badge-neutral")).toHaveTextContent("必須");
  await expect(title.querySelector(".badge-info")).toBeNull();

  const url = within(rowNamed(fields, "Original URL"));
  await expect(url.getByText("ページ URL")).toBeVisible();
  await expect(url.getByText("なければ「https://example.com/」")).toBeVisible();

  const fixedChip = part(rowNamed(fields, "Status"), "chip-neutral");
  await expect(fixedChip).toHaveTextContent("Inbox");
  await expect(fixedChip.querySelector("svg")).toBeNull();

  const memo = within(rowNamed(fields, "Memo"));
  await expect(memo.getByText("なければ「Notes」")).toBeVisible();
  await expect(memo.getByText("非表示")).toBeVisible();

  await expect(
    part(rowNamed(fields, "Category"), "notion-row-chip--unset")
  ).toHaveTextContent("固定値（未設定）");

  const none = rowNamed(fields, "Summary");
  await expect(part(none, "notion-row-empty")).toHaveTextContent(
    "クリップ時に入力"
  );
  await expect(none.querySelector(".chip")).toBeNull();
  await expect(
    part(rowNamed(fields, "表紙"), "notion-row-empty")
  ).toHaveTextContent("なし");
}

async function expectLongNameTooltip(fields: HTMLElement): Promise<void> {
  const longName = part(rowNamed(fields, LONG_COLUMN_NAME), "notion-row-name");
  await expect(longName.scrollWidth).toBeGreaterThan(longName.clientWidth);
  await userEvent.hover(longName);
  await waitFor(() =>
    expect(longName).toHaveAttribute("title", LONG_COLUMN_NAME)
  );
  const shortName = part(rowNamed(fields, "Status"), "notion-row-name");
  await userEvent.hover(shortName);
  await expect(shortName).not.toHaveAttribute("title");
}

async function expectChipOverflow(fields: HTMLElement): Promise<void> {
  const tags = rowNamed(fields, "Tags");
  await expect(
    [...tags.querySelectorAll(".chip-neutral")].map((chip) => chip.textContent)
  ).toEqual(["tech", "design", "research"]);
  await expect(within(tags).getByText("ほか 2 件")).toHaveAttribute(
    "title",
    "later、archive"
  );
  const long = rowNamed(fields, LONG_COLUMN_NAME);
  await expect(
    part(long, "notion-row-chips").getBoundingClientRect().right
  ).toBeLessThanOrEqual(
    part(long, "notion-row-badges").getBoundingClientRect().left
  );
}

async function expectCountedValues(
  row: HTMLElement,
  names: string[]
): Promise<void> {
  const list = part(row, "notion-row-fixed");
  const more = part(row, "notion-row-more");
  await waitFor(() =>
    expect(more.getBoundingClientRect().right).toBeLessThanOrEqual(
      list.getBoundingClientRect().right + 1
    )
  );
  const chips = [...list.querySelectorAll<HTMLElement>(".chip-neutral")];
  const rest = names.slice(chips.length);
  await expect(chips.map((chip) => chip.textContent)).toEqual(
    names.slice(0, chips.length)
  );
  await expect(
    within(row).getByText(
      chips.length > 0 ? `ほか ${rest.length} 件` : `${rest.length} 件の固定値`
    )
  ).toBe(more);
  await expect(more).toHaveAttribute("title", rest.join("、"));
  const texts = chips.map((chip) => part(chip, "notion-row-chip-text"));
  if (chips.length > 1) {
    await expect(
      texts.filter((text) => text.scrollWidth > text.clientWidth)
    ).toEqual([]);
  }
  if (chips.length === 1) {
    await expect(
      required(chips.at(0), "lead chip").getBoundingClientRect().width
    ).toBeGreaterThanOrEqual(LEAD_CHIP_MIN_WIDTH);
  }
}

async function expectLongNameOnFocus(
  canvasElement: HTMLElement,
  fields: HTMLElement
): Promise<void> {
  const label = `「${LONG_COLUMN_NAME}」の編集欄`;
  const toggle = within(rowNamed(fields, LONG_COLUMN_NAME)).getByRole(
    "button",
    { name: label }
  );
  toggle.focus();
  await userEvent.tab({ shift: true });
  await userEvent.tab();
  await expect(toggle).toHaveFocus();
  const tooltip = await within(canvasElement.ownerDocument.body).findByText(
    label
  );
  await expect(tooltip).toBeVisible();
  await expect(tooltip.scrollWidth).toBeLessThanOrEqual(tooltip.clientWidth);
  await userEvent.tab({ shift: true });
}

async function expectHeadAligned(fields: HTMLElement): Promise<void> {
  const [destination, value] = [
    ...required(
      fields.querySelector(".notion-row-head"),
      "column headings"
    ).querySelectorAll<HTMLElement>("span"),
  ];
  const row = rowNamed(fields, "Status");
  await expect(destination).toHaveTextContent("Notion の列");
  await expect(value).toHaveTextContent("入れる値");
  await expect(Math.round(destination.getBoundingClientRect().left)).toBe(
    Math.round(part(row, "notion-row-name").getBoundingClientRect().left)
  );
  await expect(Math.round(value.getBoundingClientRect().left)).toBe(
    Math.round(part(row, "notion-row-chips").getBoundingClientRect().left)
  );
}

async function expectReadableColors(fields: HTMLElement): Promise<void> {
  await expectReadable([
    part(rowNamed(fields, "Name"), "chip-soft"),
    part(rowNamed(fields, "Status"), "chip-neutral"),
    part(rowNamed(fields, "Status"), "badge-neutral"),
    part(rowNamed(fields, "Category"), "notion-row-chip--unset"),
    part(rowNamed(fields, "Summary"), "notion-row-empty"),
    part(rowNamed(fields, "Memo"), "notion-row-fallback"),
    part(rowNamed(fields, "Tags"), "notion-row-more"),
    required(fields.querySelector<HTMLElement>(".notion-row-head"), "head"),
  ]);
}

const closedRows: Story["play"] = async ({ canvasElement }) => {
  const canvas = within(canvasElement);
  await openEditor(canvas);
  const fields = canvas.getByRole("group", { name: "フィールド" });
  await expectValueKinds(fields);
  await expectSingleLineRows(fields);
  await expectHeadAligned(fields);
  await expectChipOverflow(fields);
  await expectCountedValues(rowNamed(fields, "Topics"), LONG_TOPIC_NAMES);
  await expectReadableColors(fields);
  await expectLongNameTooltip(fields);
  await expectLongNameOnFocus(canvasElement, fields);
};

export const ClosedRows: Story = { play: closedRows };

export const ClosedRowsDark: Story = {
  globals: { theme: "dark" },
  play: closedRows,
};

export const ClosedRowsPopupSize: Story = {
  globals: { viewport: { value: "popupSize" } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await openEditor(canvas);
    const fields = canvas.getByRole("group", { name: "フィールド" });
    await expectSingleLineRows(fields);
    await expectHeadAligned(fields);
    await expectCountedValues(rowNamed(fields, "Topics"), LONG_TOPIC_NAMES);
    await expect(
      part(
        rowNamed(fields, LONG_COLUMN_NAME),
        "notion-row-chips"
      ).getBoundingClientRect().width
    ).toBeGreaterThanOrEqual(READABLE_VALUE_MIN_WIDTH);

    const lastRow = required(summaries(fields).at(-1), "last row");
    const controls = within(lastRow).getAllByRole("button");
    const lastControl = required(controls.at(-1), "last control");
    required(controls.at(-2), "expand control").focus();
    await userEvent.tab();
    await expect(lastControl).toHaveFocus();
    const footer = required(
      canvasElement.querySelector(".notion-form-footer"),
      "footer"
    );
    await waitFor(() =>
      expect(lastRow.getBoundingClientRect().bottom).toBeLessThanOrEqual(
        footer.getBoundingClientRect().top
      )
    );

    const scroller = required(document.scrollingElement, "scroller");
    const fade = () => getComputedStyle(footer, "::before").opacity;
    scroller.scrollTo(0, 0);
    await waitFor(() => expect(fade()).toBe("1"));
    scroller.scrollTo(0, scroller.scrollHeight);
    await waitFor(() => expect(fade()).toBe("0"));
  },
};

type RestingLine = (footerTop: number, scroller: Element) => number;

const atFooterEdge: RestingLine = (footerTop) => footerTop;
const atScrollPaddingEdge: RestingLine = (_footerTop, scroller) =>
  scroller.clientHeight -
  Number.parseFloat(getComputedStyle(scroller).scrollPaddingBottom);

async function expectOpenedPanelClearsFooter(
  canvasElement: HTMLElement,
  { control, group, name }: { control: string; group: string; name: string },
  restingLine: RestingLine
): Promise<void> {
  const summary = rowNamed(
    within(canvasElement).getByRole("group", { name: group }),
    name
  );
  const footer = required(
    canvasElement.querySelector(".notion-form-footer"),
    "footer"
  );
  const scroller = required(document.scrollingElement, "scroller");
  const footerTop = () => footer.getBoundingClientRect().top;
  const offset = () =>
    summary.getBoundingClientRect().bottom - restingLine(footerTop(), scroller);
  scroller.scrollBy(0, offset());
  await waitFor(() =>
    expect(Math.abs(offset())).toBeLessThanOrEqual(RESTING_LINE_TOLERANCE)
  );

  const trigger = within(summary).getByRole("button", { name: control });
  trigger.focus({ preventScroll: true });
  trigger.click();
  const row = required(summary.parentElement, `${name} row`);
  await waitFor(() =>
    expect(
      part(row, "notion-row-panel").getBoundingClientRect().bottom
    ).toBeLessThanOrEqual(footerTop())
  );
  await expect(part(row, "notion-row-panel")).toBeVisible();
}

export const OpenedRowClearsFooter: Story = {
  globals: { viewport: { value: "popupSize" } },
  play: async ({ canvasElement }) => {
    await openEditor(within(canvasElement));
    await expectOpenedPanelClearsFooter(
      canvasElement,
      { control: "「Status」の編集欄", group: "フィールド", name: "Status" },
      atFooterEdge
    );
    await expectOpenedPanelClearsFooter(
      canvasElement,
      {
        control: "「Category」の値の編集",
        group: "フィールド",
        name: "Category",
      },
      atScrollPaddingEdge
    );
  },
};

export const OpenedBlockRowClearsFooter: Story = {
  args: { runtime: storyRuntime(contentRowsForm) },
  globals: { viewport: { value: "popupSize" } },
  play: async ({ canvasElement }) => {
    await openEditor(within(canvasElement));
    await expectOpenedPanelClearsFooter(
      canvasElement,
      {
        control: "「ブロック 1（画像）」の編集欄",
        group: "ページに入れるブロック",
        name: "画像",
      },
      atFooterEdge
    );
  },
};

export const ClosedRowsTight: Story = {
  globals: { viewport: { value: "optionsTight" } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await openEditor(canvas);
    const fields = canvas.getByRole("group", { name: "フィールド" });
    const listWidth = part(fields, "notion-row-list").clientWidth;
    await expect(listWidth).toBeGreaterThan(STACKED_MAX_WIDTH);
    await expect(listWidth).toBeLessThan(STACKED_MAX_WIDTH + TIGHT_MARGIN);
    await expectSingleLineRows(fields);
    await expectHeadAligned(fields);
    const topics = rowNamed(fields, "Topics");
    await expect(within(topics).getByText("必須")).toBeVisible();
    await expect(within(topics).getByText("非表示")).toBeVisible();
    await expectCountedValues(topics, LONG_TOPIC_NAMES);
    await expectCountedValues(rowNamed(fields, "Tags"), [
      "tech",
      "design",
      "research",
      "later",
      "archive",
    ]);
    await expectLongNameOnFocus(canvasElement, fields);
  },
};

export const ClosedRowsNarrow: Story = {
  globals: { viewport: { value: "optionsNarrow" } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await openEditor(canvas);
    const fields = canvas.getByRole("group", { name: "フィールド" });
    await expectValueKinds(fields);
    await expect(
      required(fields.querySelector(".notion-row-head"), "column headings")
    ).not.toBeVisible();
    const notStacked = summaries(fields).filter((row) => {
      const name = part(row, "notion-row-name").getBoundingClientRect();
      const value = part(row, "notion-row-value").getBoundingClientRect();
      return (
        value.top < name.bottom ||
        Math.round(value.left) !== Math.round(name.left) ||
        value.right > row.getBoundingClientRect().right
      );
    });
    await expect(
      notStacked.map((row) => part(row, "notion-row-name").textContent)
    ).toEqual([]);
    const page = canvasElement.ownerDocument.documentElement;
    await expect(page.scrollWidth).toBeLessThanOrEqual(page.clientWidth);
  },
};

const contentRows: Story["play"] = async ({ canvasElement }) => {
  const canvas = within(canvasElement);
  await openEditor(canvas);
  const fields = canvas.getByRole("group", { name: "フィールド" });
  const blocks = canvas.getByRole("group", { name: "ページに入れるブロック" });
  await expectSingleLineRows(blocks);
  await expect(blocks.querySelector(".notion-row-head")).toBeNull();

  const image = rowNamed(blocks, "画像");
  await expect(part(image, "chip-soft")).toHaveTextContent("著者アバター");
  const divider = rowNamed(blocks, "区切り線");
  await expect(divider.querySelector(".notion-row-arrow")).toBeNull();
  await expect(within(divider).queryAllByRole("button")).toHaveLength(1);
  const body = rowNamed(blocks, "ページ本文");
  await expect(part(body, "notion-row-empty")).toHaveTextContent("保存しない");
  await expect(within(body).queryByRole("button")).toBeNull();
  await expect(
    part(rowNamed(blocks, "テキスト"), "chip-neutral")
  ).toHaveTextContent("このページは Browser Toolkit でクリップしました。");
  await expect(
    part(rowNamed(blocks, "リンク（ブックマーク）"), "chip-soft")
  ).toHaveTextContent("ページ URL");

  const fieldName = part(
    rowNamed(fields, "Name"),
    "notion-row-name"
  ).getBoundingClientRect();
  const blockName = part(image, "notion-row-name").getBoundingClientRect();
  await expect(Math.round(blockName.left)).toBe(Math.round(fieldName.left));
  await expect(Math.round(blockName.width)).toBe(Math.round(fieldName.width));
  await expectReadable([
    part(image, "chip-soft"),
    part(body, "notion-row-empty"),
  ]);
};

export const ContentRows: Story = {
  args: { runtime: storyRuntime(contentRowsForm) },
  play: contentRows,
};

export const ContentRowsDark: Story = {
  args: { runtime: storyRuntime(contentRowsForm) },
  globals: { theme: "dark" },
  play: contentRows,
};
