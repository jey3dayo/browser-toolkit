import "@/styles/tokens/primitives.css";
import "@/styles/tokens/semantic.css";
import "@/styles/base.css";
import "@/styles/layout.css";
import "@/styles/utilities.css";
import "@/styles/tokens/components.css";

import { Result } from "@praha/byethrow";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { useCallback, useLayoutEffect, useState } from "react";
import {
  expect,
  fn,
  type Mock,
  userEvent,
  waitFor,
  within,
} from "storybook/test";
import { Button } from "@/components/shared/Button";
import { TabsPanel, TabsRoot } from "@/components/shared/Tabs";
import {
  PopupContent,
  PopupContentBody,
  PopupShell,
} from "@/popup/components/PopupLayout";
import { Sidebar } from "@/popup/components/Sidebar";
import { NotionPane } from "@/popup/panes/NotionPane";
import type { PopupRuntime } from "@/popup/runtime";
import {
  NOTION_OPTION_COLORS,
  type NotionDatabaseSchema,
  type NotionForm,
  type NotionRequest,
} from "@/schemas/notion";
import {
  createNotionStoryRuntime,
  form,
  STORY_TAB_TITLE,
  STORY_TAB_URL,
  schema,
  storyBody,
  storyImages,
  TITLE_COLUMN,
  TITLE_LINK,
  webpageForm,
  webpageRuntime,
} from "./notionClipStoryFixtures";
import {
  CONTRAST_AA,
  contrast,
  distinct,
  lineLengths,
  required,
  tabTo,
} from "./notionStoryMeasure";

const LONG_NAME = "記事を読んだあとに書き残しておく感想とメモ";
const READABLE_INPUT_MIN_WIDTH = 320;
const STACKED_MAX_WIDTH = 520;
const ALIGNMENT_TOLERANCE = 1.5;
const CHIP_ALIGNMENT_TOLERANCE = 4;
const SAVE_ARTICLES = "保存";
const BODY_LOADED = "本文を読み込みました。";
const NOTHING_TO_SAVE =
  "保存する画像や本文がないため、「リンクのみ」と同じ内容で保存します。";
const IMAGE_OMITTED =
  "画像を入れずに保存します。本文の先頭に置く画像が見つかりませんでした。";
const BLOCKS_OMITTED =
  "追加したブロックのうち 1 件を省いて保存します。画像や URL を取得できませんでした。";
const URL_FORMAT_ERROR = "HTTP(S) の URL を2,000文字以内で入力してください。";
const DIGIT = /\d/u;
const LOADING = "本文を読み込んでいます";
const SWITCH_TO_BOOKMARK = "今回は「リンクのみ」に切り替える";
const RETRY = "再試行";
const RESELECT = "対象を選び直す";
const EDIT_CONTENT = "本文の設定を編集";
const EDIT_FORM = "フォームを編集";
const EDIT_THIS_FORM = "このフォームを編集";
const MIN_TARGET_SIZE = 24;
const THREE_LINES = 54;
const EDIT_LINK_TO_EXCERPT = 14;
const TRANSPARENT = "rgba(0, 0, 0, 0)";
const TAG_NAMES = Array.from({ length: 12 }, (_, index) => `タグ ${index + 1}`);

const layoutSchema: NotionDatabaseSchema = {
  ...schema,
  properties: [
    { id: "title", name: TITLE_COLUMN, type: "title" },
    { id: "notes", name: "メモ", type: "rich_text" },
    {
      id: "tags",
      name: "Tags",
      options: TAG_NAMES.map((name, index) => ({
        color: NOTION_OPTION_COLORS[index % NOTION_OPTION_COLORS.length],
        id: `tag-${index}`,
        name,
      })),
      type: "multi_select",
    },
    {
      id: "category",
      name: "分類",
      options: [
        { id: "tech", name: "技術" },
        { id: "life", name: "生活" },
      ],
      type: "select",
    },
    { id: "done", name: "確認済み", type: "checkbox" },
    { id: "reference", name: "出典", type: "url" },
    { id: "long", name: LONG_NAME, type: "rich_text" },
    { id: "count", name: "数量", type: "number" },
  ],
};

const layoutForm: NotionForm = {
  ...form,
  coverSource: "main-image",
  defaults: [
    {
      propertyId: "tags",
      type: "multi_select",
      value: TAG_NAMES.map((_, index) => `tag-${index}`),
    },
  ],
  fieldSettings: [
    { propertyId: "long", required: true },
    { propertyId: "tags", required: true },
  ],
  fieldSources: [
    { propertyId: "notes", source: "none", type: "rich_text" },
    { propertyId: "tags", source: "fixed", type: "multi_select" },
    { propertyId: "category", source: "none", type: "select" },
    { propertyId: "done", source: "none", type: "checkbox" },
    { propertyId: "reference", source: "none", type: "url" },
    { propertyId: "long", source: "none", type: "rich_text" },
  ],
};

const manyFieldsSchema: NotionDatabaseSchema = {
  ...schema,
  properties: [
    { id: "title", name: TITLE_COLUMN, type: "title" },
    ...Array.from({ length: 12 }, (_, index) => ({
      id: `memo-${index}`,
      name: `メモ ${index + 1}`,
      type: "rich_text" as const,
    })),
  ],
};

const manyFieldsForm: NotionForm = {
  ...form,
  fieldSources: Array.from({ length: 12 }, (_, index) => ({
    propertyId: `memo-${index}`,
    source: "none" as const,
    type: "rich_text" as const,
  })),
};

type PaneProps = React.ComponentProps<typeof NotionPane>;

function ClipSurface(props: PaneProps): React.JSX.Element {
  const { surface } = props;
  useLayoutEffect(() => {
    if (surface !== "options") {
      return;
    }
    document.body.classList.add("is-options");
    return () => document.body.classList.remove("is-options");
  }, [surface]);
  return (
    <TabsRoot value="pane-notion">
      <PopupShell>
        <PopupContent>
          <PopupContentBody>
            <TabsPanel value="pane-notion">
              <NotionPane {...props} />
            </TabsPanel>
          </PopupContentBody>
        </PopupContent>
        <Sidebar onOpenOptions={fn()} surface={surface} />
      </PopupShell>
    </TabsRoot>
  );
}

function KeepMountedPanes(props: PaneProps): React.JSX.Element {
  const [pane, setPane] = useState("pane-home");
  const showTable = useCallback(() => setPane("pane-table"), []);
  const showClip = useCallback(() => setPane("pane-home"), []);
  return (
    <TabsRoot onValueChange={setPane} value={pane}>
      <PopupShell>
        <PopupContent>
          <PopupContentBody>
            <TabsPanel keepMounted value="pane-home">
              <NotionPane {...props} />
            </TabsPanel>
            <TabsPanel value="pane-table">
              <p>テーブル</p>
            </TabsPanel>
          </PopupContentBody>
        </PopupContent>
        <div>
          <Button onClick={showTable} type="button">
            テーブルへ
          </Button>
          <Button onClick={showClip} type="button">
            クリップへ
          </Button>
        </div>
      </PopupShell>
    </TabsRoot>
  );
}

const meta = {
  component: ClipSurface,
  globals: { theme: "light", viewport: { value: "popupSize" } },
  parameters: {
    layout: "fullscreen",
    viewport: {
      options: {
        optionsNarrow: {
          name: "Options 480×800",
          styles: { height: "800px", width: "480px" },
        },
        optionsNarrower: {
          name: "Options 350×800",
          styles: { height: "800px", width: "350px" },
        },
        optionsNarrowest: {
          name: "Options 380×800",
          styles: { height: "800px", width: "380px" },
        },
        popupSize: {
          name: "Popup 800×600",
          styles: { height: "600px", width: "800px" },
        },
      },
    },
  },
  tags: ["test"],
  title: "Popup/Panes/Notion Clip Layout",
} satisfies Meta<typeof ClipSurface>;

export default meta;
type Story = StoryObj<typeof meta>;

type Canvas = ReturnType<typeof within>;
type RequestLog = Mock<(request: NotionRequest) => void>;

function paneArgs(
  runtime: PopupRuntime,
  surface: PaneProps["surface"] = "popup"
): PaneProps {
  return {
    direct: true,
    navigate: fn(),
    notify: { error: fn(), info: fn(), success: fn() },
    runtime,
    surface,
  };
}

function layoutRuntime(): PopupRuntime {
  return createNotionStoryRuntime("success", layoutSchema, layoutForm);
}

function createdPages(requests: RequestLog) {
  return requests.mock.calls.flatMap(([request]) =>
    request.action === "notionCreatePage" ? [request] : []
  );
}

async function loaded(canvas: Canvas): Promise<HTMLElement> {
  const title = await canvas.findByRole("textbox", { name: TITLE_COLUMN });
  await waitFor(() => expect(title).toHaveFocus());
  return title;
}

async function bodyRead(canvas: Canvas): Promise<void> {
  const save = canvas.getByRole("button", { name: SAVE_ARTICLES });
  await waitFor(() => expect(save).toHaveAttribute("aria-disabled", "false"));
}

function statusOf(group: HTMLElement): HTMLElement {
  return required(
    group
      .closest(".notion-clip-action-row")
      ?.querySelector<HTMLElement>(".notion-clip-status"),
    "status region"
  );
}

async function expectEditLink(
  status: HTMLElement,
  label: string,
  position: "first" | "last" = "first"
): Promise<HTMLElement> {
  const link = within(status).getByRole("button", { name: label });
  const visible = [...status.children].filter(
    (child) => !child.classList.contains("mbu-visually-hidden")
  );
  await expect(visible.at(-1)).toBe(link);
  await expect(link.closest("label")).toBeNull();
  const box = link.getBoundingClientRect();
  const region = status.getBoundingClientRect();
  const textLeft =
    box.left + Number.parseFloat(getComputedStyle(link).paddingLeft);
  await expect(Math.abs(textLeft - region.left)).toBeLessThanOrEqual(
    ALIGNMENT_TOLERANCE
  );
  await expect(box.right).toBeLessThanOrEqual(region.right);
  await expect(box.width).toBeLessThan(region.width / 2);
  await expect(box.height).toBeGreaterThanOrEqual(MIN_TARGET_SIZE);
  const below = [...status.children].filter(
    (child) =>
      child !== link &&
      !child.classList.contains("mbu-visually-hidden") &&
      child.getBoundingClientRect().height > 0
  );
  await expect(
    position === "first"
      ? below.filter((child) => child.getBoundingClientRect().top < box.bottom)
      : below.filter((child) => child.getBoundingClientRect().bottom > box.top)
  ).toEqual([]);
  await expect(getComputedStyle(link).textDecorationLine).toBe("underline");
  await expect(contrast(link)).toBeGreaterThanOrEqual(CONTRAST_AA);
  return link;
}

function fieldsOf(root: HTMLElement): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>(".notion-fields > .field")];
}

function labelOf(field: HTMLElement): HTMLElement {
  return required(field.querySelector<HTMLElement>(".field-name"), "label");
}

function controlOf(field: HTMLElement): Element {
  return required(field.children.item(1), "control");
}

function cardOf(root: HTMLElement): HTMLElement {
  return required(
    root.querySelector<HTMLElement>(".notion-fields-card"),
    "fields card"
  );
}

function tokenWidth(root: HTMLElement, token: string): number {
  const probe = document.createElement("span");
  probe.style.position = "absolute";
  probe.style.width = `var(${token})`;
  cardOf(root).append(probe);
  const { width } = probe.getBoundingClientRect();
  probe.remove();
  return Math.round(width);
}

function tokenFontSize(root: HTMLElement, token: string): string {
  const probe = document.createElement("span");
  probe.style.fontSize = `var(${token})`;
  cardOf(root).append(probe);
  const { fontSize } = getComputedStyle(probe);
  probe.remove();
  return fontSize;
}

function resolvedColor(root: HTMLElement, token: string): string {
  const probe = document.createElement("span");
  probe.style.color = `var(${token})`;
  root.append(probe);
  const { color } = getComputedStyle(probe);
  probe.remove();
  return color;
}

function paintedBackground(element: HTMLElement): string {
  for (
    let node: HTMLElement | null = element;
    node;
    node = node.parentElement
  ) {
    const { backgroundColor } = getComputedStyle(node);
    if (backgroundColor !== TRANSPARENT) {
      return backgroundColor;
    }
  }
  return TRANSPARENT;
}

async function expectCardSurface(root: HTMLElement): Promise<void> {
  const card = cardOf(root);
  const ground = required(card.parentElement, "form");
  const input = required(
    card.querySelector<HTMLElement>(".notion-fields input:not(:focus)"),
    "input"
  );
  await expect(getComputedStyle(card).backgroundColor).toBe(
    resolvedColor(root, "--color-surface")
  );
  await expect(paintedBackground(ground)).toBe(
    resolvedColor(root, "--color-bg")
  );
  await expect(
    new Set([
      paintedBackground(ground),
      getComputedStyle(card).backgroundColor,
      paintedBackground(input),
    ]).size
  ).toBe(3);
  await expect(Number.parseFloat(getComputedStyle(card).borderTopWidth)).toBe(
    1
  );
  await expect(getComputedStyle(input).borderTopColor).toBe(
    resolvedColor(root, "--color-border-ui")
  );
  await expect(getComputedStyle(card).borderTopColor).toBe(
    resolvedColor(root, "--color-border-ui")
  );
  await expect(card.querySelector(".notion-fields")).not.toBeNull();
  await expect(card.querySelector(".notion-clip-action")).toBeNull();
  await expect(card.querySelector(".notion-editor-footer")).toBeNull();
  await expect(card.parentElement?.closest(".notion-fields-card")).toBeNull();
}

async function expectMutedLabels(root: HTMLElement): Promise<void> {
  const muted = resolvedColor(root, "--color-text-muted");
  const labels = fieldsOf(root).map(labelOf);
  await expect(labels.length).toBeGreaterThan(1);
  await expect(labels.map((label) => getComputedStyle(label).fontSize)).toEqual(
    labels.map(() => tokenFontSize(root, "--font-size-sm"))
  );
  await expect(labels.map((label) => getComputedStyle(label).color)).toEqual(
    labels.map(() => muted)
  );
  await expect(Math.min(...labels.map(contrast))).toBeGreaterThanOrEqual(
    CONTRAST_AA
  );
  const marks = [
    ...root.querySelectorAll<HTMLElement>(".notion-field-label-mark"),
  ];
  await expect(marks.length).toBeGreaterThan(0);
  await expect(marks.map((mark) => getComputedStyle(mark).color)).toEqual(
    marks.map(() => resolvedColor(root, "--color-text"))
  );
  const icons = labels.flatMap((label) => {
    const icon = label.querySelector("svg");
    return icon ? [icon.getBoundingClientRect().width] : [];
  });
  await expect(icons.length).toBeGreaterThan(1);
  await expect(distinct(icons)).toEqual([
    tokenWidth(root, "--notion-field-icon-size"),
  ]);
}

async function expectIconSizeOutsideCard(root: HTMLElement): Promise<void> {
  const label = document.createElement("span");
  label.className = "notion-field-label";
  const icon = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  icon.setAttribute("width", "24");
  icon.setAttribute("height", "24");
  label.append(icon);
  required(cardOf(root).parentElement, "form").append(label);
  const { width, height } = icon.getBoundingClientRect();
  label.remove();
  const expected = tokenWidth(root, "--notion-field-icon-size");
  await expect([Math.round(width), Math.round(height)]).toEqual([
    expected,
    expected,
  ]);
}

async function expectContentRowAligned(root: HTMLElement): Promise<void> {
  const first = required(fieldsOf(root)[0], "first field");
  const label = required(
    root.querySelector<HTMLElement>(".notion-clip-action-label"),
    "content label"
  );
  const controls = required(
    root.querySelector<HTMLElement>(".notion-clip-action-controls"),
    "content controls"
  );
  const style = getComputedStyle(label);
  await expect(style.fontSize).toBe(tokenFontSize(root, "--font-size-sm"));
  await expect(style.color).toBe(resolvedColor(root, "--color-text-muted"));
  await expect(contrast(label)).toBeGreaterThanOrEqual(CONTRAST_AA);
  await expect(
    Math.abs(
      label.getBoundingClientRect().left -
        labelOf(first).getBoundingClientRect().left
    )
  ).toBeLessThanOrEqual(ALIGNMENT_TOLERANCE);
  await expect(
    Math.abs(
      controls.getBoundingClientRect().left -
        controlOf(first).getBoundingClientRect().left
    )
  ).toBeLessThanOrEqual(ALIGNMENT_TOLERANCE);
  const fieldGap =
    required(fieldsOf(root)[1], "second field").getBoundingClientRect().top -
    first.getBoundingClientRect().bottom;
  const rowGap =
    label.getBoundingClientRect().top -
    cardOf(root).getBoundingClientRect().bottom;
  await expect(
    Math.abs(rowGap - tokenWidth(root, "--spacing-xl"))
  ).toBeLessThanOrEqual(ALIGNMENT_TOLERANCE);
  await expect(rowGap).toBeGreaterThan(fieldGap);
}

async function noHorizontalScroll(): Promise<void> {
  await expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(
    document.documentElement.clientWidth
  );
}

async function expectTwoColumns(root: HTMLElement): Promise<void> {
  const fields = fieldsOf(root);
  await expect(fields.length).toBeGreaterThan(5);
  const labels = fields.map(labelOf);
  const controls = fields.map(controlOf);
  await expect(
    distinct(labels.map((label) => label.getBoundingClientRect().width))
  ).toEqual([tokenWidth(root, "--notion-field-label-width")]);
  await expect(
    distinct(labels.map((label) => label.getBoundingClientRect().left))
  ).toHaveLength(1);
  await expect(
    distinct(controls.map((control) => control.getBoundingClientRect().left))
  ).toHaveLength(1);
  const gaps = labels.map(
    (label, index) =>
      controls[index].getBoundingClientRect().left -
      label.getBoundingClientRect().right
  );
  await expect(Math.min(...gaps)).toBeGreaterThanOrEqual(0);
  await expect(
    Math.min(
      ...controls
        .filter(
          (control) =>
            !(
              control instanceof HTMLInputElement && control.type === "checkbox"
            )
        )
        .map((control) => control.getBoundingClientRect().width)
    )
  ).toBeGreaterThanOrEqual(READABLE_INPUT_MIN_WIDTH);
  await expect(
    Math.max(
      ...labels.map((label, index) =>
        Math.abs(
          label.getBoundingClientRect().top -
            fields[index].getBoundingClientRect().top
        )
      )
    )
  ).toBeLessThanOrEqual(ALIGNMENT_TOLERANCE);
  await noHorizontalScroll();
}

async function expectStacked(root: HTMLElement): Promise<void> {
  const fields = fieldsOf(root);
  await expect(fields.length).toBeGreaterThan(5);
  await expect(
    root.querySelector(".notion-fields")?.getBoundingClientRect().width
  ).toBeLessThanOrEqual(STACKED_MAX_WIDTH);
  const stackedGaps = fields.map(
    (field) =>
      controlOf(field).getBoundingClientRect().top -
      labelOf(field).getBoundingClientRect().bottom
  );
  await expect(Math.min(...stackedGaps)).toBeGreaterThanOrEqual(0);
  await expect(
    distinct(
      fields.flatMap((field) => [
        labelOf(field).getBoundingClientRect().left,
        controlOf(field).getBoundingClientRect().left,
      ])
    )
  ).toHaveLength(1);
  await noHorizontalScroll();
}

async function expectFocusFollowsDomOrder(canvas: Canvas): Promise<void> {
  const title = canvas.getByRole("textbox", { name: TITLE_COLUMN });
  const url = canvas.getByRole("textbox", { name: TITLE_LINK });
  const cover = required(
    canvas.getAllByRole("button", { name: "表紙を変更" }).at(-1),
    "cover change button"
  );
  await expect(
    [...document.querySelectorAll("input, button")].filter((control) =>
      [title, url, cover].includes(control)
    )
  ).toEqual([title, url, cover]);
  title.focus();
  await userEvent.tab();
  await expect(url).toHaveFocus();
  await userEvent.tab();
  await expect(cover).toHaveFocus();
}

export const PopupTwoColumns: Story = {
  args: paneArgs(layoutRuntime()),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await loaded(canvas);
    await userEvent.click(
      await canvas.findByRole("button", { name: "さらに1件のフィールド" })
    );
    await expect(
      await canvas.findByRole("textbox", { name: "数量" })
    ).toBeVisible();
    await expectTwoColumns(canvasElement);
    await expectCardSurface(canvasElement);
    await expectMutedLabels(canvasElement);
    await expectIconSizeOutsideCard(canvasElement);
    await expectContentRowAligned(canvasElement);
    await expectFocusFollowsDomOrder(canvas);
    const singleLine = canvas
      .getByRole("textbox", { name: TITLE_COLUMN })
      .getBoundingClientRect().height;
    const offsets = fieldsOf(canvasElement)
      .filter((field) => !field.querySelector(".mbu-choice-select-chips"))
      .filter((field) => field.querySelector("input[type='checkbox']") === null)
      .map((field) => {
        const label = required(
          field.querySelector(".notion-field-label svg"),
          "label icon"
        ).getBoundingClientRect();
        const control = controlOf(field).getBoundingClientRect();
        return Math.abs(
          label.top + label.height / 2 - (control.top + singleLine / 2)
        );
      });
    await expect(offsets.length).toBeGreaterThan(5);
    await expect(Math.max(...offsets)).toBeLessThanOrEqual(ALIGNMENT_TOLERANCE);
    const checkbox = canvas.getByRole("checkbox", { name: "確認済み" });
    const checkboxLabel = required(
      checkbox.closest<HTMLElement>(".field"),
      "checkbox field"
    ).querySelector(".notion-field-label");
    await expect(
      checkboxLabel?.querySelector("svg.lucide-square-check")
    ).not.toBeNull();
    await expectCheckboxCentered(checkbox);
  },
};

export const PopupTwoColumnsDark: Story = {
  args: paneArgs(layoutRuntime()),
  globals: { theme: "dark" },
  play: async ({ canvasElement }) => {
    await loaded(within(canvasElement));
    await expectTwoColumns(canvasElement);
    await expectCardSurface(canvasElement);
    await expectMutedLabels(canvasElement);
    await expectContentRowAligned(canvasElement);
  },
};

const urlColumnForm: NotionForm = {
  ...layoutForm,
  fieldSources: (layoutForm.fieldSources ?? []).filter(
    ({ propertyId }) => propertyId !== "reference"
  ),
  urlPropertyId: "reference",
};

const FIXED_URL_LABEL = "元ページの URL";

function leadingRowLabels(root: HTMLElement): (string | undefined)[] {
  return fieldsOf(root)
    .slice(0, 2)
    .map((field) => labelOf(field).textContent?.trim());
}

export const RowLabelsWithUrlColumn: Story = {
  args: paneArgs(
    createNotionStoryRuntime("success", layoutSchema, urlColumnForm)
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await loaded(canvas);
    await expect(leadingRowLabels(canvasElement)).toEqual([
      TITLE_COLUMN,
      "出典",
    ]);
    await expect(canvas.queryByText(FIXED_URL_LABEL)).toBeNull();
    await expect(canvas.getAllByText("出典")).toHaveLength(1);
    await expect(canvas.getByRole("textbox", { name: "出典" })).toHaveValue(
      STORY_TAB_URL
    );
    await expectMutedLabels(canvasElement);
  },
};

export const RowLabelsWithoutUrlColumn: Story = {
  args: paneArgs(layoutRuntime()),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await loaded(canvas);
    await expect(leadingRowLabels(canvasElement)).toEqual([
      TITLE_COLUMN,
      TITLE_LINK,
    ]);
    await expect(canvas.queryByText(FIXED_URL_LABEL)).toBeNull();
    await expectMutedLabels(canvasElement);
  },
};

const TAB_TITLE = STORY_TAB_TITLE;
const TITLE_URL = STORY_TAB_URL;
const TAB_FALLBACK = "同じウィンドウの直近の Web タブから入力";
const TAB_READ_FAILED =
  "タブ情報を取得できませんでした。タイトルと URL は手入力できます。";

export const OptionsHasNoOriginRows: Story = {
  args: paneArgs(layoutRuntime(), "options"),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await canvas.findByRole("textbox", { name: TITLE_COLUMN });
    await expect(
      canvas.getByRole("textbox", { name: TITLE_COLUMN })
    ).toHaveValue(TAB_TITLE);
    await expect(canvasElement.textContent).not.toContain(TAB_FALLBACK);
    await expect(canvas.queryByText(TAB_TITLE)).toBeNull();
    await expect(canvas.queryByText(TITLE_URL)).toBeNull();
    await expect(canvasElement.querySelector(".notion-tab-source")).toBeNull();
  },
};

export const OptionsReadFailedHint: Story = {
  args: paneArgs(
    {
      ...layoutRuntime(),
      getRecentWebTab: async () => Result.fail("no tab"),
    },
    "options"
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await canvas.findByRole("textbox", { name: TITLE_COLUMN });
    await expect(await canvas.findByText(TAB_READ_FAILED)).toBeVisible();
    await expect(canvasElement.textContent).not.toContain(TAB_FALLBACK);
  },
};

export const OptionsNarrowStacked: Story = {
  args: paneArgs(layoutRuntime(), "options"),
  globals: { viewport: { value: "optionsNarrow" } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await canvas.findByRole("textbox", { name: TITLE_COLUMN });
    await expectStacked(canvasElement);
    await expectFocusFollowsDomOrder(canvas);
  },
};

export const StacksByContainerWidth: Story = {
  args: paneArgs(layoutRuntime()),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await loaded(canvas);
    const fields = required(
      canvasElement.querySelector<HTMLElement>(".notion-fields"),
      "fields container"
    );
    fields.style.width = `${STACKED_MAX_WIDTH}px`;
    await expectStacked(canvasElement);
    await expectMutedLabels(canvasElement);
    fields.style.width = `${STACKED_MAX_WIDTH + 1}px`;
    await expectTwoColumns(canvasElement);
    await expectMutedLabels(canvasElement);
  },
};

const NINE_CHARACTERS = "読んだ後の感想メモ";
const EIGHT_CHARACTERS = "読んだ後の感想文";

const fitSchema: NotionDatabaseSchema = {
  ...schema,
  properties: [
    { id: "title", name: TITLE_COLUMN, type: "title" },
    { id: "nine", name: NINE_CHARACTERS, type: "rich_text" },
    { id: "eight", name: EIGHT_CHARACTERS, type: "rich_text" },
  ],
};

const fitForm: NotionForm = {
  ...form,
  fieldSettings: [{ propertyId: "eight", required: true }],
  fieldSources: [
    { propertyId: "nine", source: "none", type: "rich_text" },
    { propertyId: "eight", source: "none", type: "rich_text" },
  ],
};

export const LabelFitsNineCharacters: Story = {
  args: paneArgs(createNotionStoryRuntime("success", fitSchema, fitForm)),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await loaded(canvas);
    const fields = [NINE_CHARACTERS, `${EIGHT_CHARACTERS} *`].map((name) =>
      required(
        canvas.getByRole("textbox", { name }).closest<HTMLElement>(".field"),
        name
      )
    );
    const lines = fields.map((field) =>
      distinct(
        [
          ...required(
            field.querySelector<HTMLElement>(".notion-field-label-text"),
            "label text"
          ).getClientRects(),
        ].map((rect) => rect.top)
      )
    );
    await expect(lines.map((tops) => tops.length)).toEqual([1, 1]);
    const ends = fields.map((field) => {
      const mark = field.querySelector(".notion-field-label-mark");
      const text = required(
        field.querySelector(".notion-field-label-text"),
        "label text"
      );
      return (mark ?? text).getBoundingClientRect().right;
    });
    const gaps = fields.map(
      (field, index) =>
        controlOf(field).getBoundingClientRect().left - ends[index]
    );
    await expect(Math.min(...gaps)).toBeGreaterThanOrEqual(
      tokenWidth(canvasElement, "--notion-field-column-gap") -
        ALIGNMENT_TOLERANCE
    );
    await expect(
      distinct(
        fieldsOf(canvasElement).map(
          (field) => labelOf(field).getBoundingClientRect().width
        )
      )
    ).toEqual([tokenWidth(canvasElement, "--notion-field-label-width")]);
  },
};

function lastCharacters(name: string): string {
  return Array.from(name).slice(-2).join("");
}

const WRAPPED_REQUIRED = "読んだ後の感想メモ";

const wrappedSchema: NotionDatabaseSchema = {
  ...schema,
  properties: [
    { id: "title", name: TITLE_COLUMN, type: "title" },
    { id: "wrapped", name: WRAPPED_REQUIRED, type: "rich_text" },
  ],
};

const wrappedForm: NotionForm = {
  ...form,
  fieldSettings: [{ propertyId: "wrapped", required: true }],
  fieldSources: [{ propertyId: "wrapped", source: "none", type: "rich_text" }],
};

export const RequiredMarkStaysWithLastCharacter: Story = {
  args: paneArgs(
    createNotionStoryRuntime("success", wrappedSchema, wrappedForm)
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await loaded(canvas);
    const field = required(
      canvas
        .getByRole("textbox", { name: `${WRAPPED_REQUIRED} *` })
        .closest<HTMLElement>(".field"),
      "wrapped field"
    );
    const text = required(
      field.querySelector<HTMLElement>(".notion-field-label-text"),
      "label text"
    );
    const end = required(
      field.querySelector<HTMLElement>(".notion-field-label-end"),
      "last character with the mark"
    );
    const mark = required(
      field.querySelector<HTMLElement>(".notion-field-label-mark"),
      "required mark"
    ).getBoundingClientRect();
    await expect(
      distinct([...text.getClientRects()].map((rect) => rect.top)).length
    ).toBeGreaterThan(1);
    await expect(end.getClientRects()).toHaveLength(1);
    await expect(end.textContent).toBe(`${lastCharacters(WRAPPED_REQUIRED)} *`);
    const endBox = end.getBoundingClientRect();
    await expect(endBox.top).toBeGreaterThan(
      required(text.getClientRects()[0], "first line").top
    );
    await expect(Math.abs(mark.top - endBox.top)).toBeLessThanOrEqual(
      ALIGNMENT_TOLERANCE
    );
    await expect(mark.right).toBeLessThanOrEqual(
      labelOf(field).getBoundingClientRect().right
    );
  },
};

const KATAKANA_REQUIRED = "閲覧数のランキング";

const katakanaSchema: NotionDatabaseSchema = {
  ...schema,
  properties: [
    { id: "title", name: TITLE_COLUMN, type: "title" },
    { id: "ranking", name: KATAKANA_REQUIRED, type: "rich_text" },
  ],
};

const katakanaForm: NotionForm = {
  ...form,
  fieldSettings: [{ propertyId: "ranking", required: true }],
  fieldSources: [{ propertyId: "ranking", source: "none", type: "rich_text" }],
};

export const RequiredMarkStaysWithLastWord: Story = {
  args: paneArgs(
    createNotionStoryRuntime("success", katakanaSchema, katakanaForm)
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await loaded(canvas);
    const field = required(
      canvas
        .getByRole("textbox", { name: `${KATAKANA_REQUIRED} *` })
        .closest<HTMLElement>(".field"),
      "nine-character required field"
    );
    const text = required(
      field.querySelector<HTMLElement>(".notion-field-label-text"),
      "label text"
    );
    const end = required(
      field.querySelector<HTMLElement>(".notion-field-label-end"),
      "last word with the mark"
    );
    const mark = required(
      field.querySelector<HTMLElement>(".notion-field-label-mark"),
      "required mark"
    ).getBoundingClientRect();
    await expect(end.textContent).toBe("ランキング *");
    await expect(end.getClientRects()).toHaveLength(1);
    await expect(
      distinct([...text.getClientRects()].map((rect) => rect.top)).length
    ).toBe(2);
    await expect(
      Math.abs(mark.top - end.getBoundingClientRect().top)
    ).toBeLessThanOrEqual(ALIGNMENT_TOLERANCE);
    await expect(mark.right).toBeLessThanOrEqual(
      labelOf(field).getBoundingClientRect().right
    );
  },
};

const UNBROKEN_REQUIRED = `ID ${"W".repeat(80)}`;

const unbrokenSchema: NotionDatabaseSchema = {
  ...schema,
  properties: [
    { id: "title", name: TITLE_COLUMN, type: "title" },
    { id: "unbroken", name: UNBROKEN_REQUIRED, type: "rich_text" },
  ],
};

const unbrokenForm: NotionForm = {
  ...form,
  fieldSettings: [{ propertyId: "unbroken", required: true }],
  fieldSources: [{ propertyId: "unbroken", source: "none", type: "rich_text" }],
};

async function expectCheckboxCentered(checkbox: HTMLElement): Promise<void> {
  const field = required(checkbox.closest<HTMLElement>(".field"), "field");
  const text = document.createRange();
  text.selectNodeContents(
    required(
      field.querySelector(".notion-field-label-text"),
      "checkbox label text"
    )
  );
  const middle = (rect: DOMRect) => rect.top + rect.height / 2;
  const box = middle(checkbox.getBoundingClientRect());
  await expect(
    Math.abs(
      box -
        middle(required(text.getClientRects()[0], "first line of the label"))
    )
  ).toBeLessThanOrEqual(1);
  await expect(
    Math.abs(
      box -
        middle(
          required(
            field.querySelector(".notion-field-label svg"),
            "checkbox label icon"
          ).getBoundingClientRect()
        )
    )
  ).toBeLessThanOrEqual(1);
}

async function expectUnbrokenLabelContained(
  root: HTMLElement,
  stacked: boolean
): Promise<void> {
  const field = required(
    within(root)
      .getByRole("textbox", { name: `${UNBROKEN_REQUIRED} *` })
      .closest<HTMLElement>(".field"),
    "unbroken field"
  );
  const label = labelOf(field);
  const column = label.getBoundingClientRect();
  const text = required(
    field.querySelector<HTMLElement>(".notion-field-label-text"),
    "label text"
  );
  const rights = [
    ...text.getClientRects(),
    required(
      field.querySelector<HTMLElement>(".notion-field-label-mark"),
      "required mark"
    ).getBoundingClientRect(),
  ].map((rect) => rect.right);
  await expect(
    distinct([...text.getClientRects()].map((r) => r.top)).length
  ).toBeGreaterThan(1);
  await expect(Math.max(...rights)).toBeLessThanOrEqual(column.right + 0.5);
  await expect(label.scrollWidth).toBeLessThanOrEqual(label.clientWidth);
  await expect(column.right).toBeLessThanOrEqual(
    cardOf(root).getBoundingClientRect().right
  );
  const control = controlOf(field).getBoundingClientRect();
  if (stacked) {
    await expect(column.bottom).toBeLessThanOrEqual(control.top);
    return;
  }
  await expect(Math.max(...rights)).toBeLessThanOrEqual(control.left);
}

export const PopupUnbrokenRequiredLabel: Story = {
  args: paneArgs(
    createNotionStoryRuntime("success", unbrokenSchema, unbrokenForm)
  ),
  play: async ({ canvasElement }) => {
    await loaded(within(canvasElement));
    await expectUnbrokenLabelContained(canvasElement, false);
  },
};

export const NarrowUnbrokenRequiredLabel: Story = {
  args: paneArgs(
    createNotionStoryRuntime("success", unbrokenSchema, unbrokenForm),
    "options"
  ),
  globals: { viewport: { value: "optionsNarrow" } },
  play: async ({ canvasElement }) => {
    await within(canvasElement).findByRole("textbox", { name: TITLE_COLUMN });
    await expectUnbrokenLabelContained(canvasElement, true);
  },
};

async function expectWrappedLabel(field: HTMLElement): Promise<void> {
  const text = required(
    field.querySelector<HTMLElement>(".notion-field-label-text"),
    "label text"
  );
  await expect(text).toHaveStyle({ whiteSpace: "normal" });
  await expect(text).toBeVisible();
  await expect(text).toHaveTextContent(LONG_NAME);
  await expect(text).not.toHaveAttribute("title");
  const lines = [...text.getClientRects()];
  await expect(lines.length).toBeGreaterThan(1);
  const lastLine = required(lines.at(-1), "last line of the name");
  const mark = required(
    field.querySelector<HTMLElement>(".notion-field-label-mark"),
    "required mark"
  ).getBoundingClientRect();
  await expect(Math.abs(mark.top - lastLine.top)).toBeLessThanOrEqual(
    ALIGNMENT_TOLERANCE
  );
  await expect(mark.left - lastLine.right).toBeLessThanOrEqual(
    ALIGNMENT_TOLERANCE
  );
  await expect(mark.right).toBeLessThanOrEqual(
    labelOf(field).getBoundingClientRect().right
  );
  const end = required(
    field.querySelector<HTMLElement>(".notion-field-label-end"),
    "last character with the mark"
  );
  await expect(end.getClientRects()).toHaveLength(1);
  await expect(end.textContent).toBe(`${lastCharacters(LONG_NAME)} *`);
  await expect(
    Math.abs(end.getBoundingClientRect().top - lastLine.top)
  ).toBeLessThanOrEqual(ALIGNMENT_TOLERANCE);
  const icon = required(
    field.querySelector(".notion-field-label svg"),
    "type icon"
  ).getBoundingClientRect();
  const firstLine = required(lines.at(0), "first line of the name");
  await expect(
    Math.abs(
      icon.top + icon.height / 2 - (firstLine.top + firstLine.height / 2)
    )
  ).toBeLessThanOrEqual(ALIGNMENT_TOLERANCE);
}

function longField(root: HTMLElement): HTMLElement {
  return required(
    within(root)
      .getByRole("textbox", { name: `${LONG_NAME} *` })
      .closest<HTMLElement>(".field"),
    "long field"
  );
}

const CHECKBOX_LONG_NAME = "記事を最後まで読んで内容を確認し終えたかどうか";

const checkboxSchema: NotionDatabaseSchema = {
  ...schema,
  properties: [
    { id: "title", name: TITLE_COLUMN, type: "title" },
    { id: "done", name: CHECKBOX_LONG_NAME, type: "checkbox" },
    { id: "after", name: "出典", type: "rich_text" },
  ],
};

const checkboxForm: NotionForm = {
  ...form,
  fieldSources: [
    { propertyId: "done", source: "none", type: "checkbox" },
    { propertyId: "after", source: "none", type: "rich_text" },
  ],
};

export const CheckboxWithWrappedLabel: Story = {
  args: paneArgs(
    createNotionStoryRuntime("success", checkboxSchema, checkboxForm)
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await loaded(canvas);
    const checkbox = canvas.getByRole("checkbox", { name: CHECKBOX_LONG_NAME });
    const field = required(checkbox.closest<HTMLElement>(".field"), "field");
    const text = required(
      field.querySelector<HTMLElement>(".notion-field-label-text"),
      "label text"
    );
    await expect(
      distinct([...text.getClientRects()].map((rect) => rect.top)).length
    ).toBeGreaterThan(2);
    await expectCheckboxCentered(checkbox);
    const fields = fieldsOf(canvasElement);
    await expect(
      distinct(
        fields
          .slice(1)
          .map(
            (next, index) =>
              next.getBoundingClientRect().top -
              fields[index].getBoundingClientRect().bottom
          )
      )
    ).toEqual([tokenWidth(canvasElement, "--spacing-lg")]);
    await expect(
      Math.abs(
        field.getBoundingClientRect().bottom -
          required([...text.getClientRects()].at(-1), "last line").bottom
      )
    ).toBeLessThanOrEqual(ALIGNMENT_TOLERANCE + 3);
  },
};

export const CheckboxStacksWithoutOffset: Story = {
  args: paneArgs(
    createNotionStoryRuntime("success", checkboxSchema, checkboxForm)
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await loaded(canvas);
    const checkbox = canvas.getByRole("checkbox", { name: CHECKBOX_LONG_NAME });
    const field = required(checkbox.closest<HTMLElement>(".field"), "field");
    const fields = required(
      canvasElement.querySelector<HTMLElement>(".notion-fields"),
      "fields container"
    );
    fields.style.width = `${STACKED_MAX_WIDTH}px`;
    const rowGap = Number.parseFloat(getComputedStyle(field).rowGap);
    await expect(
      checkbox.getBoundingClientRect().top -
        labelOf(field).getBoundingClientRect().bottom
    ).toBeCloseTo(rowGap, 0);
    await expect(getComputedStyle(checkbox).marginBlockStart).toBe("0px");
    fields.style.width = `${STACKED_MAX_WIDTH + 1}px`;
    await expectCheckboxCentered(checkbox);
  },
};

export const PopupLongNames: Story = {
  args: paneArgs(layoutRuntime()),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await loaded(canvas);
    const field = longField(canvasElement);
    await expectWrappedLabel(field);
    const fields = fieldsOf(canvasElement);
    await expect(
      distinct(
        fields
          .slice(1)
          .map(
            (next, index) =>
              next.getBoundingClientRect().top -
              fields[index].getBoundingClientRect().bottom
          )
      )
    ).toEqual([tokenWidth(canvasElement, "--spacing-lg")]);
    await expect(
      Math.abs(
        field.getBoundingClientRect().bottom -
          controlOf(field).getBoundingClientRect().bottom
      )
    ).toBeLessThanOrEqual(ALIGNMENT_TOLERANCE);
    const short = required(
      canvas
        .getByRole("textbox", { name: TITLE_COLUMN })
        .closest<HTMLElement>(".field"),
      "title field"
    );
    await expect(
      distinct([
        labelOf(field).getBoundingClientRect().width,
        labelOf(short).getBoundingClientRect().width,
      ])
    ).toHaveLength(1);
    await expect(controlOf(field).getBoundingClientRect().left).toBe(
      controlOf(short).getBoundingClientRect().left
    );
    await expectTwoColumns(canvasElement);
  },
};

const NARROWEST_PANE_MAX_WIDTH = 160;

async function expectNoOrphan(element: HTMLElement): Promise<void> {
  const lines = lineLengths(element);
  if (lines.length > 1) {
    await expect(Math.min(...lines)).toBeGreaterThan(1);
  }
}

export const NarrowLongNames: Story = {
  args: paneArgs(layoutRuntime(), "options"),
  globals: { viewport: { value: "optionsNarrowest" } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await canvas.findByRole("textbox", { name: TITLE_COLUMN });
    await expect(
      required(
        canvasElement.querySelector(".notion-fields"),
        "fields"
      ).getBoundingClientRect().width
    ).toBeLessThan(NARROWEST_PANE_MAX_WIDTH);
    await expectWrappedLabel(longField(canvasElement));
    await expect(
      Number.parseFloat(getComputedStyle(longField(canvasElement)).rowGap)
    ).toBe(tokenWidth(canvasElement, "--spacing-xs"));
    const title = required(
      canvasElement.querySelector<HTMLElement>(
        ".notion-clip-heading .pane-title"
      ),
      "destination heading"
    );
    await expect(title.textContent).toBe("記事データベース");
    await expect(lineLengths(title)).toEqual([8]);
    await Promise.all(
      [
        ...canvasElement.querySelectorAll<HTMLElement>(
          ".notion-field-label-text"
        ),
      ].map(expectNoOrphan)
    );
    const change = canvas.getByRole("button", { name: "表紙を変更" });
    const cardRight = cardOf(canvasElement).getBoundingClientRect().right;
    await expect(lineLengths(change)).toEqual([2]);
    await expect(change.getBoundingClientRect().right).toBeLessThanOrEqual(
      cardRight
    );
    await userEvent.click(change);
    const done = await canvas.findByRole("button", { name: "完了（表紙）" });
    await expect(lineLengths(done)).toEqual([2]);
    await expect(done.getBoundingClientRect().right).toBeLessThanOrEqual(
      cardRight
    );
  },
};

async function expectInside(
  element: HTMLElement,
  fields: HTMLElement
): Promise<void> {
  await tabTo(element);
  await expect(element).toHaveFocus();
  await expect(element.matches(":focus-visible")).toBe(true);
  const style = getComputedStyle(element);
  const ring =
    Number.parseFloat(style.outlineOffset) +
    Number.parseFloat(style.outlineWidth);
  const { right } = element.getBoundingClientRect();
  await expect(right).toBeLessThanOrEqual(fields.getBoundingClientRect().right);
  await expect(right + ring).toBeLessThanOrEqual(
    required(
      fields.closest<HTMLElement>(".notion-fields-card"),
      "fields card"
    ).getBoundingClientRect().right
  );
}

export const NarrowerCoverButtonWraps: Story = {
  args: paneArgs(layoutRuntime(), "options"),
  globals: { viewport: { value: "optionsNarrower" } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await canvas.findByRole("textbox", { name: TITLE_COLUMN });
    const fields = required(
      canvasElement.querySelector<HTMLElement>(".notion-fields"),
      "fields"
    );
    const change = canvas.getByRole("button", { name: "表紙を変更" });
    const thumb = required(
      canvasElement.querySelector<HTMLElement>(".notion-image-url-thumb"),
      "cover thumbnail"
    );
    await expect(lineLengths(change)).toEqual([2]);
    await expectInside(change, fields);
    await expect(change.getBoundingClientRect().top).toBeGreaterThanOrEqual(
      thumb.getBoundingClientRect().bottom
    );
    const closedHeight = required(
      canvasElement.querySelector<HTMLElement>(".notion-image-url"),
      "closed cover row"
    ).getBoundingClientRect().height;
    await userEvent.click(change);
    const done = await canvas.findByRole("button", { name: "完了（表紙）" });
    await expect(lineLengths(done)).toEqual([2]);
    await expectInside(done, fields);
    const entry = required(
      canvasElement.querySelector<HTMLElement>(".notion-image-url-input"),
      "cover input frame"
    );
    await expect(done.getBoundingClientRect().top).toBeGreaterThanOrEqual(
      entry.getBoundingClientRect().bottom
    );
    await expect(
      required(
        canvasElement.querySelector<HTMLElement>(".notion-image-url-edit"),
        "editing cover row"
      ).getBoundingClientRect().height
    ).toBe(closedHeight);
  },
};

export const NarrowerImageUrlFieldWraps: Story = {
  args: paneArgs(
    {
      ...createNotionStoryRuntime(
        "success",
        {
          ...layoutSchema,
          properties: [
            { id: "title", name: TITLE_COLUMN, type: "title" },
            { id: "icon", name: "アイコン", type: "files" },
          ],
        },
        {
          ...form,
          coverSource: "main-image",
          fieldSources: [
            { propertyId: "icon", source: "site-icon", type: "files" },
          ],
        }
      ),
      readNotionArticle: async () => Result.succeed({ images: storyImages }),
    },
    "options"
  ),
  globals: { viewport: { value: "optionsNarrower" } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const change = await canvas.findByRole("button", {
      name: "アイコンを変更",
    });
    const row = required(change.closest<HTMLElement>(".field"), "icon row");
    const thumb = required(
      row.querySelector<HTMLElement>(".notion-image-url-thumb"),
      "icon thumbnail"
    );
    const cover = required(
      canvas
        .getByRole("button", { name: "表紙を変更" })
        .parentElement?.querySelector(".notion-image-url-thumb"),
      "cover thumbnail"
    );
    const { height, width, bottom } = thumb.getBoundingClientRect();
    await expect(height).toBe(cover.getBoundingClientRect().height);
    await expect(width / height).toBeCloseTo(4 / 3);
    await expect(lineLengths(change)).toEqual([2]);
    await expectInside(change, row);
    await expect(change.getBoundingClientRect().top).toBeGreaterThanOrEqual(
      bottom
    );
    const closedHeight = row.getBoundingClientRect().height;
    await tabTo(change);
    await expect(change).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    const done = await within(row).findByRole("button", {
      name: "完了（アイコン）",
    });
    const inputFrame = required(
      row.querySelector(".notion-image-url-input"),
      "input frame"
    );
    await expect(lineLengths(done)).toEqual([2]);
    await expectInside(done, row);
    await expect(done.getBoundingClientRect().top).toBeGreaterThanOrEqual(
      inputFrame.getBoundingClientRect().bottom
    );
    await expect(row.getBoundingClientRect().height).toBe(closedHeight);
  },
};

const COVER_SWEEP_FROM = 220;
const COVER_SWEEP_TO = 100;

export const CoverRowKeepsHeightWhenEditing: Story = {
  args: paneArgs(layoutRuntime(), "options"),
  globals: { viewport: { value: "optionsNarrower" } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await canvas.findByRole("textbox", { name: TITLE_COLUMN });
    const fields = required(
      canvasElement.querySelector<HTMLElement>(".notion-fields"),
      "fields"
    );
    const widths = Array.from(
      { length: COVER_SWEEP_FROM - COVER_SWEEP_TO + 1 },
      (_, index) => COVER_SWEEP_FROM - index
    );
    const heightAt = (selector: string): number[] =>
      widths.map((width) => {
        fields.style.width = `${width}px`;
        return required(
          canvasElement.querySelector<HTMLElement>(selector),
          selector
        ).getBoundingClientRect().height;
      });
    const closed = heightAt(".notion-image-url");
    await expect(distinct(closed).length).toBeGreaterThan(1);
    await userEvent.click(canvas.getByRole("button", { name: "表紙を変更" }));
    await canvas.findByRole("button", { name: "完了（表紙）" });
    await expect(heightAt(".notion-image-url-edit")).toEqual(closed);
  },
};

const ORPHAN_NAME = "記事を最後まで読んで内容を確認し終えた";

const orphanSchema: NotionDatabaseSchema = {
  ...schema,
  properties: [
    { id: "title", name: TITLE_COLUMN, type: "title" },
    { id: "memo", name: ORPHAN_NAME, type: "rich_text" },
  ],
};

const orphanForm: NotionForm = {
  ...form,
  fieldSources: [{ propertyId: "memo", source: "none", type: "rich_text" }],
};

export const UnmarkedLongLabelKeepsTwoLastCharacters: Story = {
  args: paneArgs(createNotionStoryRuntime("success", orphanSchema, orphanForm)),
  play: async ({ canvasElement }) => {
    await loaded(within(canvasElement));
    const text = required(
      [
        ...canvasElement.querySelectorAll<HTMLElement>(
          ".notion-field-label-text"
        ),
      ].find((element) => element.textContent === ORPHAN_NAME),
      "unmarked long label"
    );
    await expect(lineLengths(text).length).toBeGreaterThan(2);
    await expectNoOrphan(text);
  },
};

export const PopupManyChips: Story = {
  args: paneArgs(layoutRuntime()),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await loaded(canvas);
    const search = canvas.getByRole("combobox", { name: "Tags *" });
    const field = required(search.closest<HTMLElement>(".field"), "tags field");
    const frame = required(
      field.querySelector<HTMLElement>(".mbu-choice-select-chips"),
      "chip frame"
    );
    const chips = [
      ...frame.querySelectorAll<HTMLElement>(".mbu-choice-select-remove"),
    ].map((remove) => required(remove.parentElement, "chip"));
    await expect(chips).toHaveLength(TAG_NAMES.length);
    const frameRect = frame.getBoundingClientRect();
    const tops = chips.map((chip) => chip.getBoundingClientRect().top);
    await expect(distinct(tops).length).toBeGreaterThan(1);
    await expect(
      Math.min(...chips.map((chip) => chip.getBoundingClientRect().left))
    ).toBeGreaterThanOrEqual(frameRect.left);
    await expect(
      Math.max(...chips.map((chip) => chip.getBoundingClientRect().right))
    ).toBeLessThanOrEqual(frameRect.right);
    await expect(frameRect.right).toBeLessThanOrEqual(
      field.getBoundingClientRect().right
    );
    await expect(cardOf(canvasElement).contains(frame)).toBe(true);
    await expect(frameRect.right).toBeLessThanOrEqual(
      cardOf(canvasElement).getBoundingClientRect().right
    );
    const firstRow = chips[0].getBoundingClientRect();
    const label = required(
      field.querySelector(".notion-field-label svg"),
      "label icon"
    ).getBoundingClientRect();
    await expect(
      Math.abs(
        label.top + label.height / 2 - (firstRow.top + firstRow.height / 2)
      )
    ).toBeLessThanOrEqual(CHIP_ALIGNMENT_TOLERANCE);
    await expect(label.top).toBeLessThan(firstRow.bottom);
  },
};

type Failure = "empty" | "tab-changed" | "unavailable";

const failureRequests: Record<Failure, RequestLog> = {
  empty: fn(),
  "tab-changed": fn(),
  unavailable: fn(),
};

function failingRuntime(reason: Failure): PopupRuntime {
  return webpageRuntime(webpageForm, {
    onRequest: failureRequests[reason],
    readContent: async () => Result.fail(reason),
  });
}

async function expectFailureRegion(
  canvas: Canvas,
  canvasElement: HTMLElement,
  reason: Failure,
  buttons: string[]
): Promise<void> {
  await loaded(canvas);
  const group = await canvas.findByRole("radiogroup", { name: "内容" });
  const status = statusOf(group);
  await expect(status.previousElementSibling?.contains(group)).toBe(true);
  await expect(group.contains(status)).toBe(false);
  await waitFor(() => expect(status.querySelector("button")).not.toBeNull());
  const message = required(
    status.querySelector<HTMLElement>(".notion-error-message"),
    "failure message"
  );
  await expect(group.getAttribute("aria-describedby")).toBe(message.id);
  await expect(message).toHaveAttribute("role", "alert");
  await expect(getComputedStyle(message).getPropertyValue("text-wrap")).toBe(
    "pretty"
  );
  const footer = required(
    canvasElement.querySelector<HTMLElement>(".notion-editor-footer"),
    "footer"
  );
  const lastField = required(fieldsOf(canvasElement).at(-1), "last field");
  await expect(lastField.getBoundingClientRect().bottom).toBeLessThanOrEqual(
    group.getBoundingClientRect().top
  );
  await expect(group.getBoundingClientRect().bottom).toBeLessThanOrEqual(
    status.getBoundingClientRect().top
  );
  await expect(status.getBoundingClientRect().bottom).toBeLessThanOrEqual(
    footer.getBoundingClientRect().top
  );
  await expect(
    Math.abs(
      status.getBoundingClientRect().left - group.getBoundingClientRect().left
    )
  ).toBeLessThanOrEqual(ALIGNMENT_TOLERANCE);
  await expect(
    canvas
      .getByRole("button", { name: SAVE_ARTICLES })
      .getAttribute("aria-describedby")
  ).toContain(message.id);
  const link = await expectEditLink(status, EDIT_CONTENT, "last");
  const found = [...status.querySelectorAll("button")].filter(
    (button) => button !== link
  );
  await expect(found.map((button) => button.textContent)).toEqual(buttons);
  await expect(message.getBoundingClientRect().bottom).toBeLessThanOrEqual(
    Math.min(...found.map((button) => button.getBoundingClientRect().top))
  );
  await expect(
    Math.max(...found.map((button) => button.getBoundingClientRect().bottom))
  ).toBeLessThanOrEqual(link.getBoundingClientRect().top);
  await expect(found.filter((button) => button.closest("label"))).toEqual([]);
  await expect([
    ...canvasElement.querySelectorAll("button.btn-primary"),
  ]).toEqual([canvas.getByRole("button", { name: SAVE_ARTICLES })]);
  const firstField = required(fieldsOf(canvasElement)[0], "first field");
  const firstFieldTop = firstField.getBoundingClientRect().top;
  await userEvent.click(canvas.getByRole("button", { name: SAVE_ARTICLES }));
  await expect(createdPages(failureRequests[reason])).toHaveLength(0);
  await userEvent.click(
    canvas.getByRole("button", { name: SWITCH_TO_BOOKMARK })
  );
  const bookmark = canvas.getByRole("radio", { name: "リンクのみ" });
  await expect(bookmark).toBeChecked();
  await expect(bookmark).toHaveFocus();
  await expect(createdPages(failureRequests[reason])).toHaveLength(0);
  await expect(group.hasAttribute("aria-describedby")).toBe(false);
  await expect(status.isConnected).toBe(false);
  await expect(canvas.queryByRole("button", { name: EDIT_CONTENT })).toBeNull();
  await expect(firstField.getBoundingClientRect().top).toBe(firstFieldTop);
}

export const ContentEmpty: Story = {
  args: paneArgs(failingRuntime("empty")),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expectFailureRegion(canvas, canvasElement, "empty", [
      SWITCH_TO_BOOKMARK,
    ]);
  },
};

export const ContentUnavailable: Story = {
  args: paneArgs(failingRuntime("unavailable")),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expectFailureRegion(canvas, canvasElement, "unavailable", [
      RETRY,
      SWITCH_TO_BOOKMARK,
    ]);
  },
};

export const PaneSwitchHidesClip: Story = {
  args: paneArgs(layoutRuntime()),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const title = await loaded(canvas);
    const footer = required(
      canvasElement.querySelector<HTMLElement>(".notion-editor-footer"),
      "footer"
    );
    const panel = required(
      footer.closest<HTMLElement>('[role="tabpanel"]'),
      "clip panel"
    );
    await expect(panel).toBeVisible();
    await expect(getComputedStyle(panel).display).not.toBe("none");
    await userEvent.click(canvas.getByRole("button", { name: "テーブルへ" }));
    await waitFor(() => expect(panel).toHaveAttribute("hidden"));
    await expect(getComputedStyle(panel).display).toBe("none");
    await expect(
      [
        ...canvasElement.querySelectorAll<HTMLElement>(
          ".notion-clip-editor, .notion-editor-inputs"
        ),
      ].filter((element) => element.getClientRects().length > 0)
    ).toEqual([]);
    await expect(title).not.toBeVisible();
    await expect(canvas.getByText("テーブル")).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: "クリップへ" }));
    await waitFor(() => expect(panel).not.toHaveAttribute("hidden"));
    await expect(getComputedStyle(panel).display).not.toBe("none");
    await expect(title).toBeVisible();
  },
  render: (args) => <KeepMountedPanes {...args} />,
};

export const ContentUnavailableDark: Story = {
  args: paneArgs(failingRuntime("unavailable")),
  globals: { theme: "dark" },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await loaded(canvas);
    const group = await canvas.findByRole("radiogroup", { name: "内容" });
    const status = statusOf(group);
    const message = await waitFor(() =>
      required(
        status.querySelector<HTMLElement>(".notion-error-message"),
        "failure message"
      )
    );
    const retry = within(status).getByRole("button", { name: RETRY });
    const switcher = within(status).getByRole("button", {
      name: SWITCH_TO_BOOKMARK,
    });
    const link = await expectEditLink(status, EDIT_CONTENT, "last");
    const footer = required(
      canvasElement.querySelector<HTMLElement>(".notion-editor-footer"),
      "footer"
    );
    await expect(message.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      retry.getBoundingClientRect().top
    );
    await expect(retry.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      link.getBoundingClientRect().top
    );
    await expect(switcher.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      link.getBoundingClientRect().top
    );
    await expect(link.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      footer.getBoundingClientRect().top
    );
  },
};

export const ContentTabChanged: Story = {
  args: paneArgs(failingRuntime("tab-changed")),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expectFailureRegion(canvas, canvasElement, "tab-changed", [
      RESELECT,
      SWITCH_TO_BOOKMARK,
    ]);
  },
};

export const LastFieldAboveFooter: Story = {
  args: paneArgs(
    createNotionStoryRuntime("success", manyFieldsSchema, manyFieldsForm)
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await loaded(canvas);
    const last = canvas.getByRole("textbox", { name: "メモ 12" });
    canvas
      .getByRole("textbox", { name: "メモ 11" })
      .focus({ preventScroll: true });
    await userEvent.tab();
    await expect(last).toHaveFocus();
    const footer = required(
      canvasElement.querySelector<HTMLElement>(".notion-editor-footer"),
      "footer"
    );
    await waitFor(() =>
      expect(last.getBoundingClientRect().bottom).toBeLessThanOrEqual(
        footer.getBoundingClientRect().top
      )
    );
    await userEvent.tab();
    const checked = canvas.getByRole("radio", { name: "リンクのみ" });
    await expect(checked).toHaveFocus();
    await waitFor(() =>
      expect(checked.getBoundingClientRect().bottom).toBeLessThanOrEqual(
        footer.getBoundingClientRect().top
      )
    );
    await expect(last.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      checked.getBoundingClientRect().top
    );
    const card = cardOf(canvasElement);
    await expect(card.contains(last)).toBe(true);
    await expect(card.contains(checked)).toBe(false);
    await expect(card.contains(footer)).toBe(false);
    await expect(card.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      checked.getBoundingClientRect().top
    );
  },
};

export const SaveFocusesFirstCollapsedInvalidField: Story = {
  args: paneArgs(
    createNotionStoryRuntime(
      "success",
      {
        ...manyFieldsSchema,
        properties: [
          ...manyFieldsSchema.properties,
          { id: "reference", name: "出典", type: "url" },
          { id: "related", name: "関連記事", type: "url" },
        ],
      },
      manyFieldsForm
    )
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await loaded(canvas);
    const first = { name: "出典" };
    await userEvent.click(
      canvas.getByRole("button", { name: "さらに2件のフィールド" })
    );
    await userEvent.type(
      canvas.getByRole("textbox", { name: "関連記事" }),
      "invalid"
    );
    await userEvent.type(canvas.getByRole("textbox", first), "invalid");
    await userEvent.click(
      canvas.getByRole("button", { name: "フィールドを閉じる" })
    );
    await expect(canvas.queryByRole("textbox", first)).toBeNull();
    const save = canvas.getByRole("button", { name: SAVE_ARTICLES });
    const footer = required(save.closest(".notion-editor-footer"), "footer");
    await userEvent.click(save);
    const invalid = await canvas.findByRole("textbox", first);

    await expect(invalid).toHaveFocus();
    await expect(invalid.getBoundingClientRect().bottom).toBeLessThan(
      footer.getBoundingClientRect().top
    );
    await expect(invalid.getBoundingClientRect().top).toBeGreaterThanOrEqual(
      scrollerOf(invalid).getBoundingClientRect().top
    );
  },
};

export const SaveConflictRevealsRecovery: Story = {
  args: paneArgs(
    createNotionStoryRuntime("success", manyFieldsSchema, manyFieldsForm, {
      createSequence: { errors: [{ kind: "conflict", status: 409 }], sent: 0 },
    })
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await loaded(canvas);
    const save = canvas.getByRole("button", { name: SAVE_ARTICLES });
    const footer = required(save.closest(".notion-editor-footer"), "footer");
    await userEvent.click(save);
    const recovery = await canvas.findByRole("button", {
      name: "フォームを再読み込み",
    });
    const alert = canvas.getByRole("alert");
    await expect(recovery).toHaveFocus();
    await expect(alert).toHaveTextContent("変更が競合しました");
    await expect(alert.getBoundingClientRect().top).toBeGreaterThanOrEqual(
      scrollerOf(recovery).getBoundingClientRect().top
    );
    await expect(recovery.getBoundingClientRect().bottom).toBeLessThan(
      footer.getBoundingClientRect().top
    );
    await userEvent.keyboard("{Enter}");
    await waitFor(() =>
      expect(
        canvas.getByRole("heading", { name: "記事データベース" })
      ).toHaveFocus()
    );
  },
};

const SCROLLABLE_OVERFLOW = /auto|scroll/;

function scrollerOf(element: HTMLElement): Element {
  for (let node = element.parentElement; node; node = node.parentElement) {
    if (
      node.scrollHeight > node.clientHeight &&
      SCROLLABLE_OVERFLOW.test(getComputedStyle(node).overflowY)
    ) {
      return node;
    }
  }
  return required(document.scrollingElement, "scroller");
}

async function expectFooterFadesWhileStuck(
  canvas: Canvas,
  canvasElement: HTMLElement
): Promise<void> {
  await canvas.findByRole("textbox", { name: "メモ 12" });
  const footer = required(
    canvasElement.querySelector<HTMLElement>(".notion-editor-footer"),
    "footer"
  );
  const scroller = scrollerOf(footer);
  const card = cardOf(canvasElement);
  const fade = () => getComputedStyle(footer, "::before").opacity;
  await expect(card.contains(footer)).toBe(false);
  await expect(getComputedStyle(footer).position).toBe("sticky");
  await expect(getComputedStyle(footer).backgroundColor).toBe(
    resolvedColor(canvasElement, "--color-bg")
  );
  scroller.scrollTo(0, 0);
  await waitFor(() => expect(fade()).toBe("1"));
  await expect(card.getBoundingClientRect().bottom).toBeGreaterThan(
    footer.getBoundingClientRect().top
  );
  await expect(card.getBoundingClientRect().top).toBeLessThan(
    footer.getBoundingClientRect().top
  );
  scroller.scrollTo(0, scroller.scrollHeight);
  await waitFor(() => expect(fade()).toBe("0"));
  await expect(card.getBoundingClientRect().bottom).toBeLessThanOrEqual(
    footer.getBoundingClientRect().top
  );
}

export const FooterFadesWhileStuck: Story = {
  args: paneArgs(
    createNotionStoryRuntime("success", manyFieldsSchema, manyFieldsForm)
  ),
  play: async ({ canvasElement }) => {
    await expectFooterFadesWhileStuck(within(canvasElement), canvasElement);
  },
};

export const FooterFadesWhileStuckOptions: Story = {
  args: paneArgs(
    createNotionStoryRuntime("success", manyFieldsSchema, manyFieldsForm),
    "options"
  ),
  globals: { viewport: { value: "optionsNarrow" } },
  play: async ({ canvasElement }) => {
    await expectFooterFadesWhileStuck(within(canvasElement), canvasElement);
  },
};

async function expectReadableClip(
  canvas: Canvas,
  canvasElement: HTMLElement
): Promise<void> {
  await loaded(canvas);
  const group = await canvas.findByRole("radiogroup", { name: "内容" });
  await bodyRead(canvas);
  const rowLabel = required(
    canvasElement.querySelector<HTMLElement>(".notion-clip-action-label"),
    "save method label"
  );
  await expect(rowLabel).toHaveTextContent("内容");
  await expect(group).toHaveAccessibleName("内容");
  await expect(getComputedStyle(rowLabel).opacity).toBe("1");
  const [first, second] = ["リンクのみ", "Web ページ"].map((name) =>
    within(canvasElement).getByRole("radio", { name })
  );
  await expect(first?.getBoundingClientRect().top).toBe(
    second?.getBoundingClientRect().top
  );
  const parts = [
    rowLabel,
    ...canvasElement.querySelectorAll<HTMLElement>(
      ".mbu-radio-label, .mbu-radio-name, .mbu-radio-description, .notion-clip-status .hint"
    ),
  ];
  await expect(parts.length).toBeGreaterThanOrEqual(3);
  await expect(Math.min(...parts.map(contrast))).toBeGreaterThanOrEqual(
    CONTRAST_AA
  );
  await expect(
    canvasElement.querySelector(".notion-clip-action .mbu-visually-hidden")
  ).toHaveTextContent(BODY_LOADED);
  await expect(canvasElement.textContent).not.toContain("件のブロックを保存");
  await expectEditLink(statusOf(group), EDIT_CONTENT);
  await expect(group).toBeVisible();
}

export const ReadableLight: Story = {
  args: paneArgs(
    webpageRuntime(webpageForm, {
      readContent: async () => Result.succeed(storyBody),
    })
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expectReadableClip(canvas, canvasElement);
  },
};

export const ReadableDark: Story = {
  args: paneArgs(
    webpageRuntime(webpageForm, {
      readContent: async () => Result.succeed(storyBody),
    })
  ),
  globals: { theme: "dark" },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expectReadableClip(canvas, canvasElement);
  },
};

export const RadioKeyboard: Story = {
  args: paneArgs(failingRuntime("unavailable")),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const title = await loaded(canvas);
    const switcher = canvas.getByRole("button", { name: "保存先を切り替え" });
    switcher.focus();
    await userEvent.tab();
    await expect(
      canvas.getByRole("button", { name: "このフォームを編集" })
    ).toHaveFocus();
    await userEvent.tab();
    await expect(title).toHaveFocus();
    const webpage = canvas.getByRole("radio", { name: "Web ページ" });
    const tabbables = [
      ...canvasElement.querySelectorAll<HTMLElement>(
        ".notion-fields input:not([disabled]), .notion-fields textarea:not([disabled]), .notion-fields button:not([disabled])"
      ),
    ];
    required(tabbables.at(-1), "last tabbable field").focus();
    await userEvent.tab();
    await expect(webpage).toHaveFocus();
    await userEvent.tab();
    await expect(canvas.getByRole("button", { name: RETRY })).toHaveFocus();
    await userEvent.tab();
    await expect(
      canvas.getByRole("button", { name: SWITCH_TO_BOOKMARK })
    ).toHaveFocus();
    await userEvent.tab();
    await expect(
      canvas.getByRole("button", { name: EDIT_CONTENT })
    ).toHaveFocus();
    await userEvent.tab();
    await expect(
      canvas.getByRole("button", { name: SAVE_ARTICLES })
    ).toHaveFocus();
    webpage.focus();
    await userEvent.keyboard("{ArrowLeft}");
    const bookmark = canvas.getByRole("radio", { name: "リンクのみ" });
    await expect(bookmark).toBeChecked();
    await expect(bookmark).toHaveFocus();
    await expect(canvas.queryByRole("button", { name: RETRY })).toBeNull();
    await userEvent.keyboard("{ArrowRight}");
    await expect(
      canvas.getByRole("radio", { name: "Web ページ" })
    ).toBeChecked();
    await expect(
      await canvas.findByRole("button", { name: RETRY })
    ).toBeVisible();
    await userEvent.click(
      canvas.getByText("リンクのみ", { selector: "label" })
    );
    await expect(
      canvas.getByRole("radio", { name: "リンクのみ" })
    ).toBeChecked();
    await userEvent.click(
      canvas.getByText("Web ページ", { selector: "label" })
    );
    await expect(
      canvas.getByRole("radio", { name: "Web ページ" })
    ).toBeChecked();
  },
};

export const EditLinkWhileLoading: Story = {
  args: paneArgs(
    webpageRuntime(webpageForm, {
      readContent: () => new Promise<never>(() => undefined),
    })
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await loaded(canvas);
    const group = canvas.getByRole("radiogroup", { name: "内容" });
    const status = statusOf(group);
    const live = required(
      status.querySelector<HTMLElement>('[role="status"]'),
      "live status"
    );
    await expect(live).toHaveTextContent(LOADING);
    await expect(live.textContent).not.toContain(BODY_LOADED);
    await expect(
      within(status)
        .getAllByText(LOADING)
        .filter((node) => node !== live)
    ).toHaveLength(1);
    await expect(live.hasAttribute("aria-hidden")).toBe(false);
    await expect(group.getAttribute("aria-describedby")).toBe(live.id);
    await expect(group).toHaveAccessibleDescription(LOADING);
    const save = canvas.getByRole("button", { name: SAVE_ARTICLES });
    await expect(save.getAttribute("aria-describedby")).toContain(live.id);
    await expect(save).toHaveAccessibleDescription(
      expect.stringContaining(LOADING)
    );
    await expect(save).not.toHaveAccessibleDescription(DIGIT);
    await expect(
      status.querySelector(".mbu-overlay-status-elapsed")
    ).not.toBeNull();
    await expectEditLink(status, EDIT_CONTENT);
    await expect(
      canvasElement.querySelector(".notion-clip-excerpt")
    ).toBeNull();
    await expect(
      required(
        status.querySelector<HTMLElement>(".notion-clip-body-frame"),
        "loader frame"
      ).getBoundingClientRect().height
    ).toBeGreaterThanOrEqual(THREE_LINES);
    await noHorizontalScroll();
  },
};

export const EditLinkOpensContentSettings: Story = {
  args: paneArgs(
    webpageRuntime(webpageForm, {
      readContent: async () => Result.succeed(storyBody),
    })
  ),
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const title = await loaded(canvas);
    const group = canvas.getByRole("radiogroup", { name: "内容" });
    await bodyRead(canvas);
    const link = await expectEditLink(statusOf(group), EDIT_CONTENT);
    const gear = canvas.getByRole("button", { name: EDIT_THIS_FORM });
    await expect(gear.getBoundingClientRect().bottom).toBeLessThan(
      link.getBoundingClientRect().top
    );
    canvas.getByRole("radio", { name: "Web ページ" }).focus();
    await userEvent.tab();
    await expect(link).toHaveFocus();
    await expect(getComputedStyle(link).outlineStyle).not.toBe("none");
    await userEvent.keyboard("{Enter}");
    await expect(args.navigate).toHaveBeenLastCalledWith("pane-notion", {
      focus: "notion-edit-form",
      formId: webpageForm.id,
      section: "content",
      surface: "options",
    });
    await expect(title).toHaveValue(STORY_TAB_TITLE);
  },
};

export const EditLinkBookmarkFormDark: Story = {
  args: paneArgs(createNotionStoryRuntime("success", schema, form)),
  globals: { theme: "dark" },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await loaded(canvas);
    await expect(canvas.queryByRole("button", { name: EDIT_FORM })).toBeNull();
    await userEvent.click(canvas.getByRole("radio", { name: "Web ページ" }));
    const group = canvas.getByRole("radiogroup", { name: "内容" });
    await waitFor(() => expect(group).toHaveAttribute("aria-describedby"));
    const link = await expectEditLink(statusOf(group), EDIT_FORM, "last");
    await expect(
      canvas.queryByRole("button", { name: EDIT_CONTENT })
    ).toBeNull();
    await noHorizontalScroll();
    await userEvent.click(link);
    await expect(args.navigate).not.toHaveBeenCalled();
    const page = within(canvasElement.ownerDocument.body);
    await userEvent.click(
      await page.findByRole("button", { name: "変更を破棄して続ける" })
    );
    await expect(args.navigate).toHaveBeenLastCalledWith("pane-notion", {
      focus: "notion-edit-form",
      formId: form.id,
      surface: "options",
    });
    await userEvent.click(canvas.getByRole("radio", { name: "リンクのみ" }));
    await expect(canvas.queryByRole("button", { name: EDIT_FORM })).toBeNull();
  },
};

export const EditLinkWhileSaving: Story = {
  args: paneArgs({
    ...createNotionStoryRuntime("pending", schema, webpageForm, {
      readContent: async () => Result.succeed(storyBody),
    }),
    readNotionArticle: async () => Result.succeed({ images: storyImages }),
  }),
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await loaded(canvas);
    await bodyRead(canvas);
    await userEvent.click(canvas.getByRole("button", { name: SAVE_ARTICLES }));
    const link = canvas.getByRole("button", { name: EDIT_CONTENT });
    await waitFor(() => expect(link).toBeDisabled());
    await expect(
      canvas.getByRole("button", { name: EDIT_THIS_FORM })
    ).toBeDisabled();
    await userEvent.click(link, { pointerEventsCheck: 0 });
    await expect(args.navigate).not.toHaveBeenCalled();
  },
};

const LONG_PROSE =
  "朝のニュースを読みながら気になった点を書き留めておく。".repeat(12);
const LONG_URL = `https://example.com/articles/${"abcdefghij".repeat(24)}?utm_source=newsletter&utm_medium=email`;
const LINE_BREAKS = "一行目\n\n\n二行目\n三行目\n四行目\n五行目\n六行目";
const NON_LATIN =
  "ภาษาไทยไม่มีช่องว่างระหว่างคำ مرحبا بالعالم هذا نص عربي طويل للاختبار हिन्दी में लंबा पाठ 한국어 긴 문장 ".repeat(
    4
  );
const EMOJI = "😀🎉👨‍👩‍👧‍👦🇯🇵🏳️‍🌈✨".repeat(40);

function excerptRuntime(text: string): PopupRuntime {
  return webpageRuntime(webpageForm, {
    readContent: async () =>
      Result.succeed({
        blocks: [
          {
            paragraph: {
              rich_text: [{ text: { content: text }, type: "text" }],
            },
            type: "paragraph",
          },
        ],
        truncated: false,
      }),
  });
}

async function expectExcerptContained(
  canvas: Canvas,
  canvasElement: HTMLElement
): Promise<void> {
  await loaded(canvas);
  await bodyRead(canvas);
  const text = required(
    canvasElement.querySelector<HTMLElement>(".notion-clip-excerpt-text"),
    "excerpt"
  );
  const group = canvas.getByRole("radiogroup", { name: "内容" });
  const status = statusOf(group);
  const style = getComputedStyle(text);
  await expect(style.getPropertyValue("-webkit-line-clamp")).toBe("3");
  await expect(text.getBoundingClientRect().height).toBeLessThanOrEqual(
    THREE_LINES + 1
  );
  await expect(text.scrollWidth).toBeLessThanOrEqual(text.clientWidth);
  await expect(text.getBoundingClientRect().right).toBeLessThanOrEqual(
    status.getBoundingClientRect().right
  );
  const link = within(status).getByRole("button", { name: EDIT_CONTENT });
  await expect(
    text.getBoundingClientRect().top - link.getBoundingClientRect().bottom
  ).toBeCloseTo(EDIT_LINK_TO_EXCERPT, 0);
  const frame = required(
    status.querySelector<HTMLElement>(".notion-clip-body-frame"),
    "frame"
  );
  await expect(frame.getBoundingClientRect().height).toBeCloseTo(
    THREE_LINES,
    0
  );
  await waitFor(() => expect(text).toBeVisible());
  await waitFor(() =>
    expect(
      getComputedStyle(required(text.parentElement, "excerpt box")).opacity
    ).toBe("1")
  );
  await expect(contrast(text)).toBeGreaterThanOrEqual(CONTRAST_AA);
  await expect(
    canvas.getByRole("button", { name: SAVE_ARTICLES }).getBoundingClientRect()
      .right
  ).toBeLessThanOrEqual(document.documentElement.clientWidth);
  await noHorizontalScroll();
}

function excerptStory(text: string, globals: Story["globals"] = {}): Story {
  return {
    args: paneArgs(
      excerptRuntime(text),
      globals?.viewport ? "options" : "popup"
    ),
    globals,
    play: async ({ canvasElement }) => {
      await expectExcerptContained(within(canvasElement), canvasElement);
    },
  };
}

export const ExcerptLongProse: Story = excerptStory(LONG_PROSE, {
  theme: "light",
});
export const ExcerptLongProseNarrowDark: Story = excerptStory(LONG_PROSE, {
  theme: "dark",
  viewport: { value: "optionsNarrow" },
});
export const ExcerptLongUrlDark: Story = excerptStory(LONG_URL, {
  theme: "dark",
});
export const ExcerptLongUrlNarrow: Story = excerptStory(LONG_URL, {
  theme: "light",
  viewport: { value: "optionsNarrow" },
});
export const ExcerptLineBreaks: Story = excerptStory(LINE_BREAKS, {
  theme: "light",
});
export const ExcerptNonLatinNarrowDark: Story = excerptStory(NON_LATIN, {
  theme: "dark",
  viewport: { value: "optionsNarrow" },
});
export const ExcerptEmojiNarrow: Story = excerptStory(EMOJI, {
  theme: "light",
  viewport: { value: "optionsNarrow" },
});

let releaseBody: (
  value: Result.Result<typeof storyBody, "empty">
) => void = () => undefined;

export const ExcerptKeepsHeightWhileLoading: Story = {
  args: paneArgs(
    webpageRuntime(webpageForm, {
      readContent: () =>
        new Promise((resolve) => {
          releaseBody = resolve;
        }),
    })
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await loaded(canvas);
    const group = canvas.getByRole("radiogroup", { name: "内容" });
    const status = statusOf(group);
    await expect(
      canvasElement.querySelector(".notion-clip-excerpt")
    ).toBeNull();
    const before = status.getBoundingClientRect().height;
    const frameBefore = required(
      status.querySelector<HTMLElement>(".notion-clip-body-frame"),
      "loader frame"
    ).getBoundingClientRect().height;
    releaseBody(Result.succeed(storyBody));
    await bodyRead(canvas);
    await canvas.findByText("一段落目");
    await expect(status.getBoundingClientRect().height).toBe(before);
    await expect(
      required(
        status.querySelector<HTMLElement>(".notion-clip-body-frame"),
        "excerpt frame"
      ).getBoundingClientRect().height
    ).toBe(frameBefore);
  },
};

let releaseHeadingBody: (
  value: Result.Result<typeof storyBody, "empty">
) => void = () => undefined;

export const ExcerptFrameDroppedWithoutParagraph: Story = {
  args: paneArgs(
    webpageRuntime(webpageForm, {
      readContent: () =>
        new Promise((resolve) => {
          releaseHeadingBody = resolve;
        }),
    })
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await loaded(canvas);
    const group = canvas.getByRole("radiogroup", { name: "内容" });
    const status = statusOf(group);
    const link = within(status).getByRole("button", { name: EDIT_CONTENT });
    const loading = status.getBoundingClientRect().height;
    await expect(loading).toBeGreaterThan(
      link.getBoundingClientRect().height + THREE_LINES
    );
    releaseHeadingBody(
      Result.succeed({
        blocks: [
          {
            heading_2: {
              rich_text: [{ text: { content: "見出しだけ" }, type: "text" }],
            },
            type: "heading_2",
          },
        ],
        truncated: false,
      })
    );
    await bodyRead(canvas);
    await expect(
      canvasElement.querySelector(".notion-clip-body-frame")
    ).toBeNull();
    await expect(
      canvasElement.querySelector(".notion-clip-excerpt")
    ).toBeNull();
    await expect(status.getBoundingClientRect().height).toBeCloseTo(
      link.getBoundingClientRect().height,
      0
    );
  },
};

function noExcerptStory(
  reason: "empty" | "unavailable",
  alertText: string
): Story {
  return {
    args: paneArgs(
      webpageRuntime(webpageForm, {
        readContent: async () => Result.fail(reason),
      })
    ),
    play: async ({ canvasElement }) => {
      const canvas = within(canvasElement);
      await loaded(canvas);
      await expect(await canvas.findByRole("alert")).toHaveTextContent(
        alertText
      );
      await expect(
        canvasElement.querySelector(".notion-clip-body-frame")
      ).toBeNull();
      await expect(
        canvasElement.querySelector(".notion-clip-excerpt")
      ).toBeNull();
      await noHorizontalScroll();
    },
  };
}

export const ExcerptAbsentWhenBodyEmpty: Story = noExcerptStory(
  "empty",
  "このページから本文を取り出せませんでした。"
);
export const ExcerptAbsentWhenReadFailed: Story = noExcerptStory(
  "unavailable",
  "本文を読み取れませんでした。"
);

export const ExcerptOnlyForWebpage: Story = {
  args: paneArgs(
    webpageRuntime(form, {
      readContent: async () => Result.succeed(storyBody),
    })
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await loaded(canvas);
    await expect(canvasElement.querySelector(".notion-clip-status")).toBeNull();
    await expect(
      canvasElement.querySelector(".notion-clip-excerpt")
    ).toBeNull();
    await userEvent.click(canvas.getByRole("radio", { name: "Web ページ" }));
    await waitFor(async () =>
      expect(await canvas.findByText("一段落目")).toBeVisible()
    );
    await userEvent.click(canvas.getByRole("radio", { name: "リンクのみ" }));
    await expect(
      canvasElement.querySelector(".notion-clip-excerpt")
    ).toBeNull();
    await expect(canvasElement.querySelector(".notion-clip-status")).toBeNull();
  },
};
