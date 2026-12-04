import "@/styles/tokens/primitives.css";
import "@/styles/tokens/semantic.css";
import "@/styles/base.css";
import "@/styles/layout.css";
import "@/styles/utilities.css";
import "@/styles/tokens/components.css";

import { Result } from "@praha/byethrow";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { useLayoutEffect } from "react";
import { expect, fn, userEvent, waitFor, within } from "storybook/test";
import { TabsPanel, TabsRoot } from "@/components/shared/Tabs";
import {
  PopupContent,
  PopupContentBody,
  PopupShell,
} from "@/popup/components/PopupLayout";
import { Sidebar } from "@/popup/components/Sidebar";
import { NotionPane } from "@/popup/panes/NotionPane";
import type { PopupRuntime } from "@/popup/runtime";
import type {
  NotionDatabaseSchema,
  NotionForm,
  NotionRequest,
} from "@/schemas/notion";
import {
  createNotionStoryRuntime,
  form,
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
  required,
} from "./notionStoryMeasure";

const LONG_NAME = "記事を読んだあとに書き残しておく感想とメモ";
const READABLE_INPUT_MIN_WIDTH = 320;
const STACKED_MAX_WIDTH = 520;
const ALIGNMENT_TOLERANCE = 1.5;
const CHIP_ALIGNMENT_TOLERANCE = 4;
const SAVE_ARTICLES = "保存";
const BLOCKS_ONLY =
  "プロパティと、フォームで設定した画像・ブロックを保存します。本文は保存しません。";
const NOTHING_CONFIGURED =
  "このフォームは本文を保存しない設定のため、「リンクのみ」と同じ内容を保存します。";
const BODY_LOADED = "本文を読み込みました。";
const NOTHING_TO_SAVE =
  "保存する画像や本文がないため、「リンクのみ」と同じ内容で保存します。";
const IMAGE_OMITTED =
  "本文の先頭に置く画像が見つからないため、画像を省きます。";
const BLOCKS_OMITTED =
  "追加したブロックのうち 1 件は、画像や URL を取得できないため省きます。";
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
const TAG_NAMES = Array.from({ length: 12 }, (_, index) => `タグ ${index + 1}`);

const layoutSchema: NotionDatabaseSchema = {
  ...schema,
  properties: [
    { id: "title", name: TITLE_COLUMN, type: "title" },
    { id: "notes", name: "メモ", type: "rich_text" },
    {
      id: "tags",
      name: "Tags",
      options: TAG_NAMES.map((name, index) => ({ id: `tag-${index}`, name })),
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
type RequestLog = ReturnType<typeof fn<(request: NotionRequest) => void>>;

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
  label: string
): Promise<HTMLElement> {
  const link = within(status).getByRole("button", { name: label });
  await expect(status.lastElementChild).toBe(link);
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
  const above = [...status.children]
    .filter(
      (child) =>
        child !== link && !child.classList.contains("mbu-visually-hidden")
    )
    .at(-1);
  if (above) {
    await expect(box.top).toBeGreaterThanOrEqual(
      above.getBoundingClientRect().bottom
    );
  }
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
  ).toHaveLength(1);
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
  const cover = canvas.getByRole("textbox", { name: "表紙" });
  await expect(
    [...document.querySelectorAll("input")].filter((input) =>
      [title, url, cover].includes(input)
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
    await expectFocusFollowsDomOrder(canvas);
    const singleLine = canvas
      .getByRole("textbox", { name: TITLE_COLUMN })
      .getBoundingClientRect().height;
    const offsets = fieldsOf(canvasElement)
      .filter((field) => !field.querySelector(".mbu-choice-select-chips"))
      .filter((field) => field.querySelector("input[type='checkbox']") === null)
      .map((field) => {
        const label = required(
          field.querySelector(".notion-field-label"),
          "label"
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
      "https://example.test/article"
    );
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
  },
};

const TAB_TITLE = "タブのタイトル";
const TITLE_URL = "https://example.test/article";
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
    fields.style.width = `${STACKED_MAX_WIDTH + 1}px`;
    await expectTwoColumns(canvasElement);
  },
};

export const PopupLongNames: Story = {
  args: paneArgs(layoutRuntime()),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await loaded(canvas);
    const field = required(
      canvas
        .getByRole("textbox", { name: `${LONG_NAME} *` })
        .closest<HTMLElement>(".field"),
      "long field"
    );
    const text = required(
      field.querySelector<HTMLElement>(".notion-field-label-text"),
      "label text"
    );
    await expect(text.scrollWidth).toBeGreaterThan(text.clientWidth);
    await expect(text).toHaveStyle({ textOverflow: "ellipsis" });
    await userEvent.hover(text);
    await expect(text).toHaveAttribute("title", LONG_NAME);
    const mark = required(
      field.querySelector<HTMLElement>(".notion-field-label-mark"),
      "required mark"
    );
    await expect(mark).toBeVisible();
    await expect(mark.getBoundingClientRect().right).toBeLessThanOrEqual(
      labelOf(field).getBoundingClientRect().right
    );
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

export const NarrowLongNames: Story = {
  args: paneArgs(layoutRuntime(), "options"),
  globals: { viewport: { value: "optionsNarrow" } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await canvas.findByRole("textbox", { name: TITLE_COLUMN });
    const field = required(
      canvas
        .getByRole("textbox", { name: `${LONG_NAME} *` })
        .closest<HTMLElement>(".field"),
      "long field"
    );
    const text = required(
      field.querySelector<HTMLElement>(".notion-field-label-text"),
      "label text"
    );
    await expect(text).toHaveStyle({ whiteSpace: "normal" });
    await expect(text).toBeVisible();
    await expect(text).toHaveTextContent(LONG_NAME);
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
    const firstRow = chips[0].getBoundingClientRect();
    const label = required(
      field.querySelector(".notion-field-label"),
      "label"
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
  const group = await canvas.findByRole("radiogroup", { name: "保存方法" });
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
  const link = await expectEditLink(status, EDIT_CONTENT);
  const found = [...status.querySelectorAll("button")].filter(
    (button) => button !== link
  );
  await expect(found.map((button) => button.textContent)).toEqual(buttons);
  await expect(
    Math.max(...found.map((button) => button.getBoundingClientRect().bottom))
  ).toBeLessThan(link.getBoundingClientRect().top);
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

type OffCase = {
  absent?: string[];
  described: string;
  expected: string[];
  form: NotionForm;
  images?: Record<string, string>;
};

const OFF_CASES = {
  allOmitted: {
    described: BLOCKS_ONLY,
    expected: [NOTHING_TO_SAVE, IMAGE_OMITTED, BLOCKS_OMITTED],
    form: {
      ...webpageForm,
      content: {
        blocks: [{ position: "before", source: "site-icon", type: "image" }],
        imageSource: "main-image",
        pageContent: false,
      },
    },
    images: {},
  },
  linkOmitted: {
    absent: [NOTHING_TO_SAVE, BLOCKS_OMITTED],
    described: BLOCKS_ONLY,
    expected: [],
    form: {
      ...webpageForm,
      content: {
        blocks: [{ position: "after", source: "url", type: "bookmark" }],
        pageContent: false,
      },
    },
  },
  none: {
    absent: [NOTHING_TO_SAVE],
    described: NOTHING_CONFIGURED,
    expected: [],
    form: { ...webpageForm, content: { pageContent: false } },
  },
  oneOrMore: {
    absent: [NOTHING_TO_SAVE],
    described: BLOCKS_ONLY,
    expected: [],
    form: {
      ...webpageForm,
      content: { imageSource: "main-image", pageContent: false },
    },
  },
} satisfies Record<string, OffCase>;

const offRequests: RequestLog = fn();
const offRead = fn<PopupRuntime["readNotionArticleContent"]>(async () =>
  Result.succeed(storyBody)
);

function offRuntime({ form: storyForm, images }: OffCase): PopupRuntime {
  const base = webpageRuntime(storyForm, {
    onRequest: offRequests,
    readContent: offRead,
  });
  return images
    ? { ...base, readNotionArticle: async () => Result.succeed({ images }) }
    : base;
}

async function expectBodyOff(
  canvas: Canvas,
  canvasElement: HTMLElement,
  { absent = [], described, expected }: OffCase
): Promise<void> {
  await loaded(canvas);
  const group = await canvas.findByRole("radiogroup", { name: "保存方法" });
  const status = statusOf(group);
  await expect(canvas.getByText(described)).toBeVisible();
  await expect(
    canvas.getByRole("radio", { name: "Web ページ" })
  ).toHaveAccessibleDescription(described);
  await Promise.all(
    expected.map((text) =>
      expect(within(status).getAllByText(text).at(-1)).toBeVisible()
    )
  );
  await Promise.all(
    absent.map((text) => expect(status.textContent).not.toContain(text))
  );
  await expect(status.textContent).not.toContain(BODY_LOADED);
  await expect(status.textContent).not.toContain(LOADING);
  await expect(group.hasAttribute("aria-describedby")).toBe(false);
  await expect(
    canvas.getByRole("button", { name: SAVE_ARTICLES })
  ).not.toHaveAttribute("aria-describedby", expect.stringContaining(" "));
  const [first, second] = ["Web ページ", "リンクのみ"].map((name) =>
    canvas.getByRole("radio", { name })
  );
  await expect(first?.getBoundingClientRect().top).not.toBe(
    second?.getBoundingClientRect().top
  );
  await expect([...status.querySelectorAll("button")]).toEqual([
    await expectEditLink(status, EDIT_CONTENT),
  ]);
  await expect(canvasElement.querySelector('[role="alert"]')).toBeNull();
  await expect(offRead).not.toHaveBeenCalled();
}

export const BodyOffWithBlocks: Story = {
  args: paneArgs(offRuntime(OFF_CASES.oneOrMore)),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expectBodyOff(canvas, canvasElement, OFF_CASES.oneOrMore);
  },
};

export const BodyOffAllOmitted: Story = {
  args: paneArgs(offRuntime(OFF_CASES.allOmitted)),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expectBodyOff(canvas, canvasElement, OFF_CASES.allOmitted);
  },
};

export const BodyOffNothingConfigured: Story = {
  args: paneArgs(offRuntime(OFF_CASES.none)),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expectBodyOff(canvas, canvasElement, OFF_CASES.none);
  },
};

export const BodyOffLinkOmittedBlocksSave: Story = {
  args: paneArgs(offRuntime(OFF_CASES.linkOmitted)),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expectBodyOff(canvas, canvasElement, OFF_CASES.linkOmitted);
    const url = canvas.getByRole("textbox", { name: TITLE_LINK });
    const group = canvas.getByRole("radiogroup", { name: "保存方法" });
    const status = statusOf(group);
    const live = required(
      status.querySelector<HTMLElement>('[role="status"]'),
      "live status"
    );
    await expect(live).toHaveTextContent("");
    await userEvent.clear(url);
    await userEvent.type(url, "ftp://files.example.test/report.pdf");
    await waitFor(() =>
      expect(status).toHaveTextContent(`${NOTHING_TO_SAVE}${BLOCKS_OMITTED}`)
    );
    await expect(status.querySelector('[role="status"]')).toBe(live);
    await expect(live).toHaveTextContent(NOTHING_TO_SAVE);
    await expect(canvas.getByText(BLOCKS_ONLY)).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: SAVE_ARTICLES }));
    await waitFor(() =>
      expect(url).toHaveAccessibleDescription(
        expect.stringContaining(URL_FORMAT_ERROR)
      )
    );
    await expect(createdPages(offRequests)).toHaveLength(0);
    await expect(status.textContent).not.toContain(URL_FORMAT_ERROR);
    await userEvent.clear(url);
    await userEvent.type(url, "https://example.test/fixed");
    await waitFor(() => expect(status).not.toHaveTextContent(BLOCKS_OMITTED));
    await expect(status).not.toHaveTextContent(NOTHING_TO_SAVE);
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
  const fade = () => getComputedStyle(footer, "::before").opacity;
  scroller.scrollTo(0, 0);
  await waitFor(() => expect(fade()).toBe("1"));
  scroller.scrollTo(0, scroller.scrollHeight);
  await waitFor(() => expect(fade()).toBe("0"));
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
  const group = await canvas.findByRole("radiogroup", { name: "保存方法" });
  await bodyRead(canvas);
  const rowLabel = required(
    canvasElement.querySelector<HTMLElement>(".notion-clip-action-label"),
    "save method label"
  );
  await expect(rowLabel).toHaveTextContent("保存方法");
  await expect(group).toHaveAccessibleName("保存方法");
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
    const group = canvas.getByRole("radiogroup", { name: "保存方法" });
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
    const group = canvas.getByRole("radiogroup", { name: "保存方法" });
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
    await expect(title).toHaveValue("タブのタイトル");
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
    const group = canvas.getByRole("radiogroup", { name: "保存方法" });
    await waitFor(() => expect(group).toHaveAttribute("aria-describedby"));
    const link = await expectEditLink(statusOf(group), EDIT_FORM);
    await expect(
      canvas.queryByRole("button", { name: EDIT_CONTENT })
    ).toBeNull();
    await noHorizontalScroll();
    await userEvent.click(link);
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
