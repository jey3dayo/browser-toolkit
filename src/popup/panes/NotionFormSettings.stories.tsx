import "@/styles/tokens/primitives.css";
import "@/styles/tokens/semantic.css";
import "@/styles/base.css";
import "@/styles/layout.css";
import "@/styles/utilities.css";
import "@/styles/tokens/components.css";

import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, userEvent, waitFor, within } from "storybook/test";
import {
  closedRowsForm,
  closedRowsProperties,
  createNotionFirstFormRuntime,
  detailedDestination,
  longDestination,
  longDetailsDestination,
  mediumDestination,
  newFormProperties,
  noUrlColumnForm,
  rateLimitedStoryRuntime,
  shortDestination,
  storyRuntime,
  veryLongDestination,
} from "./notionOptionsStoryFixtures";
import {
  type Canvas,
  expectReadable,
  OptionsSurface,
  openEditor,
  optionsStoryArgs,
  optionsViewports,
  required,
} from "./notionOptionsStorySurface";

const TOLERANCE = 1;
const EDIT_FORM = /^「.+」を編集$/u;

const meta = {
  args: optionsStoryArgs(storyRuntime(closedRowsForm, closedRowsProperties)),
  component: OptionsSurface,
  globals: { theme: "light", viewport: { value: "optionsWide" } },
  parameters: {
    layout: "fullscreen",
    viewport: { options: optionsViewports },
  },
  tags: ["test"],
  title: "Popup/Panes/Notion Form Settings",
} satisfies Meta<typeof OptionsSurface>;

export default meta;
type Story = StoryObj<typeof meta>;

function inside(root: Element, selector: string): HTMLElement {
  return required(root.querySelector<HTMLElement>(selector), selector);
}

function insideAll(root: Element, selector: string): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>(selector)];
}

function textRects(element: Element): DOMRect[] {
  const rects: DOMRect[] = [];
  for (const node of element.childNodes) {
    if (node.nodeType === Node.TEXT_NODE && node.textContent?.trim()) {
      const range = document.createRange();
      range.selectNodeContents(node);
      rects.push(
        ...[...range.getClientRects()].filter(({ width }) => width > 0)
      );
    }
  }
  return rects;
}

function firstLine(element: Element): DOMRect {
  return required(textRects(element).at(0), "text line");
}

function middle(rect: DOMRect): number {
  return rect.top + rect.height / 2;
}

function apart(actual: number, expected: number): boolean {
  return Math.abs(actual - expected) > TOLERANCE;
}

async function expectNear(actual: number, expected: number): Promise<void> {
  await expect(Math.abs(actual - expected)).toBeLessThanOrEqual(TOLERANCE);
}

async function expectInOrder(elements: HTMLElement[]): Promise<void> {
  const misordered = elements.filter(
    (element, index) =>
      index > 0 &&
      elements[index - 1].compareDocumentPosition(element) !==
        Node.DOCUMENT_POSITION_FOLLOWING
  );
  await expect(misordered).toEqual([]);
}

async function expectNoPageScroll(canvasElement: HTMLElement): Promise<void> {
  const page = canvasElement.ownerDocument.documentElement;
  await expect(page.scrollWidth).toBeLessThanOrEqual(page.clientWidth);
}

function settingsOf(canvas: Canvas): HTMLElement {
  return canvas.getByRole("group", { name: "フォーム設定" });
}

function rowsOf(settings: HTMLElement): {
  destination: HTMLElement;
  detection: HTMLElement;
  method: HTMLElement;
  all: HTMLElement[];
} {
  const form = required(settings.closest("form"), "form");
  const methodRow = required(
    within(form)
      .getByRole("radiogroup", { name: "保存方法" })
      .closest<HTMLElement>(".notion-setting-row"),
    "method row"
  );
  const all = [...insideAll(settings, ".notion-setting-row"), methodRow];
  const [destination, detection, method] = all;
  return {
    all,
    destination: required(destination, "destination row"),
    detection: required(detection, "detection row"),
    method: required(method, "method row"),
  };
}

function labelOf(row: HTMLElement): HTMLElement {
  return inside(row, ".notion-setting-label");
}

function controlOf(row: HTMLElement): HTMLElement {
  return inside(row, ".notion-setting-control");
}

function left(element: Element): number {
  return element.getBoundingClientRect().left;
}

function switchOf(row: HTMLElement): HTMLElement {
  return inside(row, '[role="switch"]');
}

function rowTitles(rows: HTMLElement[], failing: HTMLElement[]): string[] {
  return failing.map((row) => `row ${rows.indexOf(row)}`);
}

async function expectStructure(canvas: Canvas): Promise<void> {
  const settings = settingsOf(canvas);
  const fields = canvas.getByRole("group", { name: "フィールド" });
  const content = canvas.getByRole("group", { name: "本文" });
  await expect(
    canvas.getByRole("heading", { level: 2, name: "フォームを編集" })
  ).toBeVisible();
  const method = canvas.getByRole("radiogroup", { name: "保存方法" });
  await expectInOrder([settings, fields, method, content]);

  const inner = within(settings);
  await expectInOrder([
    inner.getByRole("group", { name: "保存先" }),
    inner.getByRole("switch", { name: "既存ページを検出" }),
  ]);
  await expect(settings).not.toContainElement(method);
  await expect(
    canvas.queryByRole("combobox", { name: "保存方法" })
  ).not.toBeInTheDocument();
  await expect(rowsOf(settings).all).toHaveLength(3);

  const legendWeight = Number(
    getComputedStyle(inside(settings, ".editor-title")).fontWeight
  );
  const labelWeight = Number(
    getComputedStyle(labelOf(rowsOf(settings).destination)).fontWeight
  );
  await expect(legendWeight).toBeGreaterThan(labelWeight);
}

async function expectAxes(canvas: Canvas): Promise<void> {
  const settings = settingsOf(canvas);
  const { all } = rowsOf(settings);
  const legendLeft = left(inside(settings, ".editor-title"));
  const valueHead = left(canvas.getByText("入れる値"));
  const chips = left(
    inside(
      canvas.getByRole("group", { name: "フィールド" }),
      ".notion-row-chips"
    )
  );
  await expect(
    rowTitles(
      all,
      all.filter((row) => apart(left(labelOf(row)), legendLeft))
    )
  ).toEqual([]);
  await expect(
    rowTitles(
      all,
      all.filter(
        (row) =>
          apart(left(controlOf(row)), valueHead) ||
          apart(left(controlOf(row)), chips)
      )
    )
  ).toEqual([]);
}

async function expectRowHeights(canvas: Canvas): Promise<void> {
  const { destination, method } = rowsOf(settingsOf(canvas));
  const fieldRow = inside(
    canvas.getByRole("group", { name: "フィールド" }),
    ".sortable-item"
  ).getBoundingClientRect().height;
  await expectNear(destination.getBoundingClientRect().height, fieldRow);
  await expectNear(method.getBoundingClientRect().height, fieldRow);
}

async function expectCentersAligned(canvas: Canvas): Promise<void> {
  const { destination, detection, method } = rowsOf(settingsOf(canvas));
  const labelMiddle = (row: HTMLElement) => middle(firstLine(labelOf(row)));
  await expectNear(
    labelMiddle(destination),
    middle(firstLine(inside(destination, ".notion-destination-name")))
  );
  await expectNear(
    labelMiddle(detection),
    middle(firstLine(inside(detection, ".notion-setting-note")))
  );
  await expectNear(
    labelMiddle(detection),
    middle(switchOf(detection).getBoundingClientRect())
  );
  await expectNear(
    labelMiddle(method),
    middle(firstLine(inside(method, ".mbu-radio-label")))
  );
}

async function expectNoteWrapsEvenly(canvas: Canvas): Promise<void> {
  const { detection } = rowsOf(settingsOf(canvas));
  const lines = textRects(inside(detection, ".notion-setting-note"));
  const first = required(lines.at(0), "first line");
  const last = required(lines.at(-1), "last line");
  await expect(last.width).toBeGreaterThanOrEqual(first.width / 2);
  await expect(first.left).toBeGreaterThanOrEqual(
    switchOf(detection).getBoundingClientRect().right
  );
}

async function expectRadioChoices(canvas: Canvas): Promise<void> {
  const method = canvas.getByRole("radiogroup", { name: "保存方法" });
  const link = within(method).getByRole("radio", { name: "リンクのみ" });
  const web = within(method).getByRole("radio", { name: "Web ページ" });
  await expect(link).toBeChecked();
  await expect(web).not.toBeChecked();

  const [first, second] = insideAll(method, ".mbu-radio-label");
  const insideGap =
    firstLine(required(first, "first choice")).left -
    inside(first, ".mbu-radio-root").getBoundingClientRect().right;
  const betweenGap =
    left(required(second, "second choice")) -
    first.getBoundingClientRect().right;
  await expect(betweenGap).toBeGreaterThan(insideGap);

  const body = within(canvas.getByRole("group", { name: "本文" })).getByRole(
    "combobox",
    { name: "本文の先頭に置く画像" }
  );
  await expect(body).toBeDisabled();
  await userEvent.click(web);
  await expect(web).toBeChecked();
  await waitFor(() => expect(body).toBeEnabled());
  web.focus();
  await userEvent.keyboard("{ArrowLeft}");
  await waitFor(() => expect(link).toBeChecked());
}

const defaultPlay: Story["play"] = async ({ canvasElement }) => {
  const canvas = within(canvasElement);
  await openEditor(canvas);
  await expectStructure(canvas);
  await expectAxes(canvas);
  await expectRowHeights(canvas);
  await expectCentersAligned(canvas);
  await expectNoteWrapsEvenly(canvas);
  await expectNoPageScroll(canvasElement);
  await expectRadioChoices(canvas);
};

export const Default: Story = { play: defaultPlay };

export const Dark: Story = {
  args: {
    runtime: storyRuntime(
      closedRowsForm,
      closedRowsProperties,
      detailedDestination
    ),
  },
  globals: { theme: "dark" },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await openEditor(canvas);
    const settings = settingsOf(canvas);
    await expectReadable([
      inside(settings, ".editor-title"),
      ...rowsOf(settings).all.map(labelOf),
      inside(settings, ".notion-setting-note"),
      inside(settings, ".notion-destination-details"),
      ...insideAll(
        required(settings.closest("form"), "form"),
        ".mbu-radio-label"
      ),
    ]);
  },
};

export const PopupSize: Story = {
  globals: { viewport: { value: "popupSize" } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await openEditor(canvas);
    const { all, destination, detection } = rowsOf(settingsOf(canvas));
    await expect(
      rowTitles(
        all,
        all.filter(
          (row) =>
            left(controlOf(row)) < labelOf(row).getBoundingClientRect().right
        )
      )
    ).toEqual([]);
    await expectNoPageScroll(canvasElement);

    await expectNear(
      middle(
        inside(destination, ".notion-destination-name").getBoundingClientRect()
      ),
      middle(
        inside(
          destination,
          ".notion-destination-actions"
        ).getBoundingClientRect()
      )
    );

    const note = inside(detection, ".notion-setting-note");
    await expect(textRects(note).length).toBeGreaterThan(1);
    await expectNear(
      middle(switchOf(detection).getBoundingClientRect()),
      middle(firstLine(note))
    );
  },
};

export const Narrow: Story = {
  args: {
    runtime: storyRuntime(
      closedRowsForm,
      closedRowsProperties,
      detailedDestination
    ),
  },
  globals: { viewport: { value: "optionsNarrow" } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await openEditor(canvas);
    const { all, destination } = rowsOf(settingsOf(canvas));
    await expect(
      rowTitles(
        all,
        all.filter((row) => {
          const label = labelOf(row).getBoundingClientRect();
          const control = controlOf(row).getBoundingClientRect();
          return control.top < label.bottom || apart(control.left, label.left);
        })
      )
    ).toEqual([]);
    await expectNoPageScroll(canvasElement);

    const name = inside(destination, ".notion-destination-name");
    await expect(name.scrollWidth).toBeLessThanOrEqual(name.clientWidth);
    await expect(
      inside(destination, ".notion-destination-actions").getBoundingClientRect()
        .top
    ).toBeGreaterThanOrEqual(
      inside(destination, ".notion-destination-text").getBoundingClientRect()
        .bottom
    );
    await expectNear(
      firstLine(
        within(destination).getByRole("link", { name: "Notion で開く" })
      ).left,
      left(inside(destination, ".notion-row-icon"))
    );
  },
};

const CLAMP_SLACK = 1;
const MAX_NAME_LINES = 2;

function isCut(element: HTMLElement): boolean {
  return (
    element.scrollWidth > element.clientWidth ||
    element.scrollHeight - element.clientHeight > CLAMP_SLACK
  );
}

async function expectTitleOnlyWhenCut(element: HTMLElement): Promise<void> {
  const cut = isCut(element);
  await userEvent.hover(element);
  if (cut) {
    await waitFor(() =>
      expect(element).toHaveAttribute("title", element.textContent ?? "")
    );
  } else {
    await expect(element).not.toHaveAttribute("title");
  }
}

function visibleLines(element: HTMLElement): number {
  return Math.round(
    element.clientHeight /
      Number.parseFloat(getComputedStyle(element).lineHeight)
  );
}

type Placement = "below" | "inline" | "either";

interface WrappedDestinationExpectation {
  actionsPlacement: Placement;
  clamped: boolean;
  detailsClamped: boolean;
  detailsPlacement: Placement;
  stacked: boolean;
}

function isBelow(element: HTMLElement, above: HTMLElement): boolean {
  return (
    element.getBoundingClientRect().top >=
    above.getBoundingClientRect().bottom - CLAMP_SLACK
  );
}

async function expectPlacement(
  below: boolean,
  placement: Placement
): Promise<void> {
  await expect(
    placement === "either" || below === (placement === "below")
  ).toBe(true);
}

async function expectWrappedDestination(
  canvasElement: HTMLElement,
  expected: WrappedDestinationExpectation
): Promise<void> {
  const canvas = within(canvasElement);
  await openEditor(canvas);
  const { destination } = rowsOf(settingsOf(canvas));
  const current = inside(destination, ".notion-destination-current");
  const text = inside(destination, ".notion-destination-text");
  const name = inside(destination, ".notion-destination-name");
  const details = canvasElement.querySelector<HTMLElement>(
    ".notion-destination-details"
  );
  const icon = inside(destination, ".notion-row-icon");
  const actions = inside(destination, ".notion-destination-actions");

  await expect(getComputedStyle(name).paddingBottom).toBe("0px");
  await expect(visibleLines(name)).toBeLessThanOrEqual(MAX_NAME_LINES);
  await expect(isCut(name)).toBe(expected.clamped);
  if (expected.clamped) {
    await expect(visibleLines(name)).toBe(MAX_NAME_LINES);
  } else {
    await expect(textRects(name).length).toBeLessThanOrEqual(MAX_NAME_LINES);
  }
  await expectTitleOnlyWhenCut(name);

  const firstMiddle = middle(firstLine(name));
  await expectNear(middle(icon.getBoundingClientRect()), firstMiddle);
  if (!expected.stacked) {
    await expectNear(middle(firstLine(labelOf(destination))), firstMiddle);
  }

  const buttons = insideAll(actions, ".btn");
  const firstButton = required(buttons.at(0), "first action");
  const lastButton = required(buttons.at(-1), "last action");
  const box = actions.getBoundingClientRect();
  const actionsBelow = box.top >= text.getBoundingClientRect().bottom;
  await expectPlacement(actionsBelow, expected.actionsPlacement);
  if (!expected.stacked && expected.clamped) {
    await expect(name.getBoundingClientRect().width).toBeGreaterThan(
      lastButton.getBoundingClientRect().right -
        firstButton.getBoundingClientRect().left
    );
  }

  let rightEdge = name.getBoundingClientRect().right;
  if (details) {
    const detailsBelow = isBelow(details, name);
    await expectPlacement(detailsBelow, expected.detailsPlacement);
    await expect(visibleLines(details)).toBeLessThanOrEqual(MAX_NAME_LINES);
    await expect(isCut(details)).toBe(expected.detailsClamped);
    if (expected.detailsClamped) {
      await expect(visibleLines(details)).toBe(MAX_NAME_LINES);
    }
    await expectTitleOnlyWhenCut(details);
    if (detailsBelow) {
      await expectNear(left(details), left(name));
      const nameGap =
        details.getBoundingClientRect().top -
        name.getBoundingClientRect().bottom;
      await expect(nameGap).toBeLessThan(
        Number.parseFloat(getComputedStyle(current).rowGap)
      );
      if (actionsBelow) {
        await expect(nameGap).toBeLessThan(
          box.top - details.getBoundingClientRect().bottom
        );
      }
    } else {
      await expectNear(middle(firstLine(details)), firstMiddle);
      rightEdge = Math.max(rightEdge, details.getBoundingClientRect().right);
    }
  } else {
    await expect(expected.detailsPlacement).toBe("either");
  }

  if (actionsBelow) {
    const textBottom = text.getBoundingClientRect().bottom;
    await expectNear(
      box.top - textBottom,
      Number.parseFloat(getComputedStyle(current).rowGap)
    );
    await expectNear(left(icon), firstLine(firstButton).left);
  } else {
    await expectNear(middle(box), firstMiddle);
    await expectNear(box.right, current.getBoundingClientRect().right);
    await expect(firstLine(firstButton).left).toBeGreaterThanOrEqual(rightEdge);
  }
  await expect(
    buttons.filter((action) => {
      const rect = action.getBoundingClientRect();
      return (
        rect.width < firstLine(action).width ||
        rect.height > box.height + CLAMP_SLACK
      );
    })
  ).toEqual([]);
  await expectNoPageScroll(canvasElement);
}

function destinationStory(
  destination: Parameters<typeof storyRuntime>[2],
  expected: WrappedDestinationExpectation,
  viewport?: string
): Story {
  return {
    args: {
      runtime: storyRuntime(closedRowsForm, closedRowsProperties, destination),
    },
    ...(viewport ? { globals: { viewport: { value: viewport } } } : {}),
    play: ({ canvasElement }) =>
      expectWrappedDestination(canvasElement, expected),
  };
}

export const LongDestinationName = destinationStory(longDestination, {
  actionsPlacement: "either",
  clamped: false,
  detailsClamped: false,
  detailsPlacement: "either",
  stacked: false,
});

export const LongDestinationNameClamped = destinationStory(
  veryLongDestination,
  {
    actionsPlacement: "below",
    clamped: true,
    detailsClamped: false,
    detailsPlacement: "below",
    stacked: false,
  }
);

export const LongDestinationNamePopupSize = destinationStory(
  longDestination,
  {
    actionsPlacement: "below",
    clamped: false,
    detailsClamped: false,
    detailsPlacement: "below",
    stacked: false,
  },
  "popupSize"
);

export const LongDestinationNameNarrow = destinationStory(
  mediumDestination,
  {
    actionsPlacement: "below",
    clamped: false,
    detailsClamped: true,
    detailsPlacement: "below",
    stacked: true,
  },
  "optionsNarrow"
);

export const LongDestinationNameNarrowClamped = destinationStory(
  veryLongDestination,
  {
    actionsPlacement: "below",
    clamped: true,
    detailsClamped: true,
    detailsPlacement: "below",
    stacked: true,
  },
  "optionsNarrow"
);

export const LongDestinationDetails = destinationStory(longDetailsDestination, {
  actionsPlacement: "below",
  clamped: false,
  detailsClamped: true,
  detailsPlacement: "below",
  stacked: false,
});

export const LongDestinationDetailsNarrow = destinationStory(
  longDetailsDestination,
  {
    actionsPlacement: "below",
    clamped: false,
    detailsClamped: true,
    detailsPlacement: "below",
    stacked: true,
  },
  "optionsNarrow"
);

export const ShortDestinationNarrow = destinationStory(
  shortDestination,
  {
    actionsPlacement: "inline",
    clamped: false,
    detailsClamped: false,
    detailsPlacement: "either",
    stacked: true,
  },
  "optionsNarrow"
);

export const WithoutUrlColumn: Story = {
  args: {
    runtime: storyRuntime(noUrlColumnForm, closedRowsProperties),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await openEditor(canvas);
    const detection = within(settingsOf(canvas)).getByRole("switch", {
      name: "既存ページを検出",
    });
    await expect(detection).toHaveAttribute("aria-disabled", "true");
    await expect(detection).not.toBeChecked();
    await expect(
      canvas.getByText("検出には URL 列の割当が必要です。")
    ).toBeVisible();
  },
};

export const DestinationSearchOpen: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await openEditor(canvas);
    const { destination, detection, method } = rowsOf(settingsOf(canvas));
    const labelWidth = labelOf(destination).getBoundingClientRect().width;
    const detectionLeft = left(controlOf(detection));
    const methodLeft = left(controlOf(method));

    const trigger = canvas.getByRole("button", { name: "保存先を変更" });
    await userEvent.click(trigger);
    const search = await canvas.findByRole("combobox", {
      name: "保存先を検索",
    });
    await waitFor(() => expect(search).toHaveFocus());
    await expectNear(left(search), left(controlOf(destination)));
    await expectNear(
      labelOf(destination).getBoundingClientRect().width,
      labelWidth
    );
    await expectNear(left(controlOf(detection)), detectionLeft);
    await expectNear(left(controlOf(method)), methodLeft);

    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(trigger).toHaveFocus());
  },
};

export const NewForm: Story = {
  args: { runtime: createNotionFirstFormRuntime() },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      await canvas.findByRole("button", { name: "最初のフォームを作成" })
    );
    const settings = await canvas.findByRole("group", {
      name: "フォーム設定",
    });
    await expect(
      canvas.getByRole("heading", { level: 2, name: "新規フォーム" })
    ).toBeVisible();
    const all = insideAll(settings, ".notion-setting-row");
    await expect(all).toHaveLength(1);
    await expect(within(settings).getByRole("group", { name: "保存先" })).toBe(
      all.at(0)
    );
    const connect = within(settings).getByRole("button", {
      name: "既存 DB を接続",
    });
    await expect(canvas.queryByText("Articles")).not.toBeInTheDocument();
    await expect(canvas.queryByRole("switch")).not.toBeInTheDocument();
    await expect(canvas.queryByRole("radiogroup")).not.toBeInTheDocument();
    await expectNear(
      middle(firstLine(labelOf(required(all.at(0), "row")))),
      middle(firstLine(connect))
    );
  },
};

function rowNamed(fields: HTMLElement, name: string): HTMLElement {
  return required(
    insideAll(fields, ".notion-row").find(
      (row) => row.querySelector(".notion-row-name")?.textContent === name
    ),
    name
  );
}

const newFormDefaultsPlay: Story["play"] = async ({ canvasElement }) => {
  const canvas = within(canvasElement);
  await userEvent.click(
    await canvas.findByRole("button", { name: "最初のフォームを作成" })
  );
  const connect = canvas.getByRole("button", { name: "既存 DB を接続" });
  await waitFor(() => expect(connect).toBeEnabled());
  await userEvent.click(connect);
  await userEvent.click(
    await canvas.findByRole("option", { name: "記事一覧" })
  );

  const settings = settingsOf(canvas);
  await expect(
    await canvas.findByRole("radio", { name: "Web ページ" })
  ).toBeChecked();
  await expect(
    within(settings).getByRole("switch", { name: "既存ページを検出" })
  ).toBeChecked();
  const content = await canvas.findByRole("group", { name: "本文" });
  await expect(
    within(content).getByRole("combobox", { name: "本文の先頭に置く画像" })
  ).toHaveTextContent("メイン画像");

  const fields = await canvas.findByRole("group", { name: "フィールド" });
  const statusRow = await waitFor(() => rowNamed(fields, "Status"));
  const tagsRow = rowNamed(fields, "Tags");
  const statusValue = inside(statusRow, ".notion-row-empty");
  const tagsValue = inside(tagsRow, ".notion-row-empty");
  await expect(statusValue).toHaveTextContent("未選択");
  await expect(tagsValue).toHaveTextContent("未選択");
  await expect(statusRow.querySelector(".notion-row-chip")).toBeNull();
  await expect(canvas.queryByText("Pinned")).not.toBeInTheDocument();
  await expectReadable([statusValue, tagsValue]);
};

export const NewFormDefaults: Story = {
  args: {
    runtime: createNotionFirstFormRuntime([], undefined, newFormProperties),
  },
  play: newFormDefaultsPlay,
};

export const NewFormDefaultsDark: Story = {
  args: {
    runtime: createNotionFirstFormRuntime([], undefined, newFormProperties),
  },
  globals: { theme: "dark" },
  play: newFormDefaultsPlay,
};

export const KeyboardOrder: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await openEditor(canvas);
    const settings = settingsOf(canvas);
    const fields = canvas.getByRole("group", { name: "フィールド" });
    const link = within(settings).getByRole("link", { name: "Notion で開く" });
    const change = within(settings).getByRole("button", {
      name: "保存先を変更",
    });
    const detection = within(settings).getByRole("switch", {
      name: "既存ページを検出",
    });
    const checked = canvas.getByRole("radio", { name: "リンクのみ" });
    const firstField = required(
      insideAll(
        fields,
        'button:not([disabled]), a[href], input:not([tabindex="-1"]), [tabindex="0"]'
      ).at(0),
      "first field control"
    );

    link.focus();
    await userEvent.tab();
    await expect(change).toHaveFocus();
    await userEvent.tab();
    await expect(detection).toHaveFocus();
    await userEvent.tab();
    await expect(firstField).toHaveFocus();

    const lastField = required(
      insideAll(
        fields,
        'button:not([disabled]), a[href], input:not([tabindex="-1"]), [tabindex="0"]'
      ).at(-1),
      "last field control"
    );
    lastField.focus();
    await userEvent.tab();
    await expect(checked).toHaveFocus();
    await expect(getComputedStyle(checked).outlineStyle).not.toBe("none");
  },
};

export const DisabledWhileSchemaUnavailable: Story = {
  args: {
    runtime: rateLimitedStoryRuntime(
      "notionGetDatabaseSchema",
      42,
      "public_api_space_request_rate_limit"
    ),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      await canvas.findByRole("button", { name: EDIT_FORM })
    );
    const method = await canvas.findByRole("radiogroup", {
      name: "保存方法",
    });
    await expect(method).toHaveAttribute("aria-disabled", "true");
    await expect(
      within(method)
        .getAllByRole("radio")
        .filter((radio) => radio.getAttribute("aria-disabled") !== "true")
    ).toEqual([]);
    await expect(
      insideAll(method, ".mbu-radio-label").filter(
        (label) => Number(getComputedStyle(label).opacity) >= 1
      )
    ).toEqual([]);
  },
};
