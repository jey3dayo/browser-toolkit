import "@/styles/tokens/primitives.css";
import "@/styles/tokens/semantic.css";
import "@/styles/base.css";
import "@/styles/layout.css";
import "@/styles/utilities.css";
import "@/styles/tokens/components.css";

import { Result } from "@praha/byethrow";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent, waitFor, within } from "storybook/test";
import { PopupContentBody } from "@/popup/components/PopupLayout";
import { NotionOptionsPane } from "@/popup/panes/notion/NotionOptionsPane";
import {
  articleForms,
  contactProperties,
  contactTypesForm,
  contentBlocksForm,
  createNotionFirstFormRuntime,
  createNotionTokenUnsetRuntime,
  databaseId,
  fieldRowsForm,
  fixedChoiceForm,
  imageSourceProperties,
  imageSourcesForm,
  nextSourceId,
  orderedForms,
  queryingDestinationsStoryRuntime,
  rateLimitedStoryRuntime,
  resolvingDestinationsStoryRuntime,
  sharedDestinationForms,
  staleStoryRuntime,
  storyRuntime,
} from "./notionOptionsStoryFixtures";
import { expectReadable } from "./notionOptionsStorySurface";

const EDIT_WEB_CLIPS = /^「Web Clips · .*」を編集$/u;
const EDIT_ARTICLES = /^「記事一覧 · .*」を編集$/u;
const DELETE_ARTICLES = /^「記事一覧 · .*」を削除$/u;
const FIELD_HANDLE_NAME = /^「.+」をドラッグして並び替え$/u;
const BOOKMARK_ARTICLES = /^「記事一覧 · リンクのみ · .*」を編集$/u;
const WEBPAGE_ARTICLES = /^「記事一覧 · Web ページ · .*」を編集$/u;
const EDIT_READING = /^「読書メモ · .*」を編集$/u;
const CLIP_READING = /^「読書メモ · .*」でクリップ$/u;
const DELETE_READING = /^「読書メモ · .*」を削除$/u;
const FIELD_COUNT = /フィールド/u;
const CONFIRM_DELETE_ARTICLES = /^「記事一覧 · .*」を削除しますか？$/u;
const WORKSPACE_LIMIT = /ワークスペース全体の利用上限に達しました/u;
const ACCESS_BLOCKED = /Notion API の利用を制限されています/u;
const RETRY_IN_SECONDS = /約 \d+ 秒後にお試しください。/u;
const RETRY_AT_TIME = /\d{1,2}:\d{2} 以降にお試しください。/u;
const FETCHED_AT_TIME = /\d{1,2}:\d{2} に取得した情報を表示しています。/u;
const EMPTY_FORMS =
  "フォームはまだありません。フォームは、保存先のデータベースと、各列に入れる値の組み合わせです。";
const TOKEN_HINT =
  "Notion で内部インテグレーションを作成し、コンテンツの読み取りと挿入を許可して、その API トークンをここに保存します。保存先のデータベースには、Notion で右上の「•••」からその連携を追加します。";
const TEMPLATE_HINT = /手元にテンプレートがある場合は/u;
const NO_DESTINATIONS =
  "選べる保存先がありません。保存先のデータベースを Notion で開き、右上の「•••」から連携を追加して、「再取得」を押してください。";
const MISSING_DESTINATION_HINT =
  "保存先が一覧に出ないときは、Notion でそのデータベースに連携を追加して「再取得」を押してください。";
const CREATED_HINT =
  "以後は、ポップアップ、右クリックメニュー、ショートカット（既定は Alt+Shift+N）からクリップ画面を開けます。";
const meta = {
  args: {
    focusRequest: null,
    navigate: fn(),
    navigationGuard: { current: null },
    notify: { error: fn(), info: fn(), success: fn() },
    runtime: storyRuntime(),
  },
  component: NotionOptionsPane,
  render: (args) => (
    <PopupContentBody style={{ maxHeight: "70vh", minHeight: 0 }}>
      <NotionOptionsPane {...args} />
    </PopupContentBody>
  ),
  tags: ["test"],
  title: "Popup/Panes/Notion Options",
} satisfies Meta<typeof NotionOptionsPane>;

export default meta;
type Story = StoryObj<typeof meta>;

async function openEditor(canvas: ReturnType<typeof within>) {
  await userEvent.click(
    await canvas.findByRole("button", { name: EDIT_WEB_CLIPS })
  );
  await canvas.findByRole("button", { name: "「Memo」の値の編集" });
}

async function openMappings(canvas: ReturnType<typeof within>) {
  await openEditor(canvas);
  await userEvent.click(
    canvas.getByRole("button", { name: "「Memo」の値の編集" })
  );
  await userEvent.click(
    canvas.getByRole("button", { name: "「Pinned」の値の編集" })
  );
  await userEvent.click(
    canvas.getByRole("button", { name: "「Status」の値の編集" })
  );
  const memo = await canvas.findByRole("textbox", { name: "Memo" });
  await expect(memo).toHaveValue("Notes");
  await expect(
    canvas.getByRole("checkbox", { name: "Pinned" })
  ).not.toBeChecked();
  await expect(canvas.getByRole("combobox", { name: "Status" })).toHaveValue(
    "Inbox"
  );
  const styles = getComputedStyle(memo);
  await expect(styles.borderTopStyle).toBe("solid");
  await expect(styles.borderTopLeftRadius).toBe(
    styles.getPropertyValue("--radius-md").trim()
  );
}

const mappings: Story["play"] = async ({ canvasElement }) => {
  await openMappings(within(canvasElement));
};

export const MappingsLight: Story = {
  globals: { theme: "light" },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const page = within(canvasElement.ownerDocument.body);
    await openMappings(canvas);
    const detection = canvas.getByRole("switch", { name: "既存ページを検出" });
    const saveMethod = canvas.getByRole("radiogroup", { name: "保存方法" });
    const fields = canvas.getByRole("group", { name: "フィールド" });
    const content = canvas.getByRole("group", { name: "本文" });
    const save = canvas.getByRole("button", { name: "フォームを保存" });
    const destination = canvas.getByRole("button", { name: "保存先を変更" });
    const controls = [
      destination,
      detection,
      saveMethod,
      fields,
      content,
      save,
    ];
    await expect(
      controls
        .slice(1)
        .every(
          (control, index) =>
            controls[index].compareDocumentPosition(control) ===
            Node.DOCUMENT_POSITION_FOLLOWING
        )
    ).toBe(true);
    await expect(detection).not.toBeChecked();
    await expect(
      within(saveMethod).getByRole("radio", { name: "リンクのみ" })
    ).toBeChecked();
    await expect(
      canvas.queryByRole("combobox", { name: "保存方法" })
    ).not.toBeInTheDocument();
    const settings = canvas.getByRole("group", { name: "フォーム設定" });
    await expect(settings).toContainElement(detection);
    await expect(settings).toContainElement(saveMethod);
    await expect(settings).not.toContainElement(fields);
    await expect(content).toHaveTextContent(
      "「リンクのみ」では本文を保存しません。"
    );
    await expect(
      within(saveMethod).getByRole("radio", { name: "Web ページ" })
    ).not.toHaveAttribute("aria-disabled", "true");

    await userEvent.click(canvas.getByRole("combobox", { name: "Status" }));
    const list = within(await page.findByRole("listbox"));
    await expect(list.queryByRole("group")).not.toBeInTheDocument();
    await expect(
      list.getByRole("option", { name: "Inbox", selected: true })
    ).toBeVisible();
    await userEvent.keyboard("{Escape}");
  },
};
export const ContentPausedOnBookmark: Story = {
  globals: { theme: "light" },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await openEditor(canvas);
    const content = canvas.getByRole("group", { name: "本文" });
    await expect(
      within(content).getByRole("switch", { name: "本文を保存" })
    ).toHaveAttribute("aria-disabled", "true");
    await expect(
      within(content).getByRole("combobox", { name: "本文の先頭に置く画像" })
    ).toBeDisabled();
    await expect(content).toHaveTextContent(
      "「Web ページ」を選ぶと、この設定で保存します。"
    );
  },
};

export const SaveWebpageContent: Story = {
  args: {
    notify: { error: fn(), info: fn(), success: fn() },
    runtime: createNotionFirstFormRuntime(),
  },
  globals: { theme: "light" },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const page = within(canvasElement.ownerDocument.body);
    await userEvent.click(
      await canvas.findByRole("button", { name: "最初のフォームを作成" })
    );
    const destination = canvas.getByRole("button", { name: "既存 DB を接続" });
    await waitFor(() => expect(destination).toBeEnabled());
    await userEvent.click(destination);
    await userEvent.click(
      await canvas.findByRole("option", { name: "記事一覧" })
    );
    await userEvent.click(
      await canvas.findByRole("radio", { name: "Web ページ" })
    );

    const content = canvas.getByRole("group", { name: "本文" });
    const body = within(content).getByRole("switch", { name: "本文を保存" });
    await expect(body).toBeChecked();
    await userEvent.click(
      within(content).getByRole("combobox", { name: "本文の先頭に置く画像" })
    );
    await userEvent.click(
      await page.findByRole("option", { name: "サイトアイコン" })
    );
    await userEvent.click(body);
    await expect(body).not.toBeChecked();
    await expect(
      canvas.queryByText(
        "本文を保存せず、先頭の画像も置かないため、「リンクのみ」と同じ結果になります。"
      )
    ).toBeNull();

    const editor = canvas.getByRole("form", { name: "新規フォーム" });
    await userEvent.click(
      within(editor).getByRole("button", { name: "フォームを保存" })
    );
    await canvas.findByRole("button", { name: "このフォームでクリップ" });
    await userEvent.click(canvas.getByRole("button", { name: "一覧に戻る" }));
    await userEvent.click(
      await canvas.findByRole("button", { name: EDIT_ARTICLES })
    );
    const saved = await canvas.findByRole("group", { name: "本文" });
    await expect(
      canvas.getByRole("radio", { name: "Web ページ" })
    ).toBeChecked();
    await expect(
      within(saved).getByRole("switch", { name: "本文を保存" })
    ).not.toBeChecked();
    await expect(
      within(saved).getByRole("combobox", { name: "本文の先頭に置く画像" })
    ).toHaveTextContent("サイトアイコン");
  },
};

const pause = () => new Promise<void>((resolve) => setTimeout(resolve, 100));

const contentBlocksArgs = { runtime: storyRuntime(contentBlocksForm) };

function contentBlockNames(canvas: ReturnType<typeof within>) {
  return [
    ...canvas
      .getByRole("group", { name: "ページに入れるブロック" })
      .querySelectorAll(".notion-row-name"),
  ].map((element) => element.textContent);
}

export const ContentBlocks: Story = {
  args: contentBlocksArgs,
  globals: { theme: "light" },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await openEditor(canvas);
    await expect(contentBlockNames(canvas)).toEqual([
      "画像",
      "区切り線",
      "ページ本文",
      "テキスト",
      "リンク（ブックマーク）",
    ]);
    const blocks = within(
      canvas.getByRole("group", { name: "ページに入れるブロック" })
    );
    await expect(blocks.getByText("著者アバター")).toBeVisible();
    await expect(blocks.getByText("記事の本文")).toBeVisible();
    await expect(
      blocks.queryByRole("button", {
        name: "「ブロック 2（区切り線）」の値の編集",
      })
    ).toBeNull();
    await userEvent.click(
      blocks.getByRole("button", {
        name: "「ブロック 3（テキスト）」の値の編集",
      })
    );
    await expect(
      blocks.getByRole("textbox", { name: "テキストの内容" })
    ).toHaveValue("このページは Browser Toolkit でクリップしました。");
    await userEvent.click(
      blocks.getByRole("button", { name: "「ブロック 1（画像）」の値の編集" })
    );
    await expect(
      blocks.getByRole("combobox", {
        name: "「ブロック 1（画像）」の値の取得元",
      })
    ).toHaveTextContent("著者アバター");
  },
};

export const ContentBlocksDark: Story = {
  ...ContentBlocks,
  globals: { theme: "dark" },
};

export const ContentBlockAdd: Story = {
  args: contentBlocksArgs,
  globals: { theme: "light" },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const page = within(canvasElement.ownerDocument.body);
    await openEditor(canvas);
    await userEvent.click(
      canvas.getByRole("button", { name: "ブロックを追加" })
    );
    const menu = within(await page.findByRole("menu"));
    await expect(
      menu.getAllByRole("menuitem").map((item) => item.textContent)
    ).toEqual(["テキスト", "画像", "区切り線", "リンク（ブックマーク）"]);
    await userEvent.click(menu.getByRole("menuitem", { name: "画像" }));
    const source = await canvas.findByRole("combobox", {
      name: "「ブロック 5（画像）」の値の取得元",
    });
    await waitFor(() => expect(source).toHaveFocus());
    await userEvent.click(source);
    await userEvent.click(
      await page.findByRole("option", { name: "固定値を設定" })
    );
    const url = await canvas.findByRole("textbox", { name: "URL" });
    await userEvent.type(url, "http://images.example.com/a.png");
    await userEvent.click(
      canvas.getByRole("button", { name: "フォームを保存" })
    );
    await expect(
      await canvas.findByText(
        "公開 HTTPS の URL を2,000文字以内で入力してください。"
      )
    ).toBeVisible();
    await expect(url).toHaveAttribute("aria-invalid", "true");
  },
};

export const ContentBlockReorder: Story = {
  args: contentBlocksArgs,
  globals: { theme: "light" },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await openEditor(canvas);
    const handles = within(
      canvas.getByRole("group", { name: "ページに入れるブロック" })
    ).getAllByRole("button", { name: "ドラッグして並び替え" });
    handles[1].focus();
    await userEvent.keyboard("[Space]");
    await pause();
    await userEvent.keyboard("[ArrowDown]");
    await pause();
    await userEvent.keyboard("[Space]");
    await waitFor(() =>
      expect(contentBlockNames(canvas)).toEqual([
        "画像",
        "ページ本文",
        "区切り線",
        "テキスト",
        "リンク（ブックマーク）",
      ])
    );
    await expect(
      canvas.getByRole("button", { name: "「ブロック 2（区切り線）」の設定" })
    ).toBeVisible();
  },
};

export const MappingsAuto: Story = {
  globals: { theme: "auto" },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await openMappings(canvas);
    const memo = canvas.getByRole("textbox", { name: "Memo" });
    await userEvent.clear(memo);
    await expect(memo).toHaveFocus();
    await userEvent.type(memo, "Replacement");
    await expect(memo).toHaveValue("Replacement");
  },
};

const fieldRowsArgs = { runtime: storyRuntime(fieldRowsForm) };

function rowOf(canvas: ReturnType<typeof within>, name: string) {
  const toggle: HTMLElement = canvas.getByRole("button", {
    name: `「${name}」の値の編集`,
  });
  const row = toggle.closest(".notion-row");
  if (!(row instanceof HTMLElement)) {
    throw new Error(`Row missing: ${name}`);
  }
  return within(row);
}

function hasRowIcon(
  canvas: ReturnType<typeof within>,
  name: string,
  icon: string
): boolean {
  const row = canvas
    .getByRole("button", { name: `「${name}」の値の編集` })
    .closest(".notion-row");
  return Boolean(row?.querySelector(`.notion-row-icon .lucide-${icon}`));
}

export const FieldRows: Story = {
  args: fieldRowsArgs,
  globals: { theme: "light" },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await openEditor(canvas);
    const status = rowOf(canvas, "Status");
    await expect(status.getByText("必須")).toBeVisible();
    await expect(status.getByText("Inbox")).toBeVisible();
    const memo = rowOf(canvas, "Memo");
    await expect(memo.getByText("非表示")).toBeVisible();
    await expect(memo.getByText("ページタイトル")).toBeVisible();
    await expect(memo.getByText("なければ「Notes」")).toBeVisible();
    await expect(rowOf(canvas, "Published").getByText("公開日")).toBeVisible();
    await expect(rowOf(canvas, "Pinned").getByText("オン")).toBeVisible();
    await expect(rowOf(canvas, "Name").getByText("必須")).toBeVisible();
    await expect(
      rowOf(canvas, "Original URL").getByText("ページ URL")
    ).toBeVisible();
    await expect(rowOf(canvas, "表紙").getByText("メイン画像")).toBeVisible();
  },
};

export const FieldMenu: Story = {
  args: fieldRowsArgs,
  globals: { theme: "dark" },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const page = within(canvasElement.ownerDocument.body);
    await openEditor(canvas);
    await userEvent.click(
      canvas.getByRole("button", { name: "「Status」の設定" })
    );
    await expect(
      await page.findByRole("menuitemcheckbox", { name: "必須" })
    ).toHaveAttribute("aria-checked", "true");
    await expect(
      page.getByRole("menuitemcheckbox", { name: "クリップ画面で非表示" })
    ).toHaveAttribute("aria-checked", "false");
    await expect(
      page.getByRole("menuitem", { name: "値を編集" })
    ).toBeVisible();
    await expect(
      page.getByRole("menuitem", { name: "フィールドを外す" })
    ).toBeVisible();
  },
};

export const FieldMenuReplace: Story = {
  args: fieldRowsArgs,
  globals: { theme: "light" },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const page = within(canvasElement.ownerDocument.body);
    await openEditor(canvas);
    await userEvent.click(
      canvas.getByRole("button", { name: "「Memo」の設定" })
    );
    await userEvent.click(
      await page.findByRole("menuitem", { name: "別のフィールドに差し替え" })
    );
    await expect(
      await page.findByRole("menuitem", { name: "Category" })
    ).toBeVisible();
  },
};

export const FieldPanelOpen: Story = {
  args: fieldRowsArgs,
  globals: { theme: "dark" },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await openEditor(canvas);
    await userEvent.click(
      canvas.getByRole("button", { name: "「Status」の値の編集" })
    );
    await expect(
      canvas.getByRole("combobox", { name: "「Status」の値の取得元" })
    ).toBeVisible();
    await userEvent.click(
      canvas.getByRole("button", { name: "「Memo」の値の編集" })
    );
    await expect(
      canvas.getByRole("textbox", {
        name: "「Memo」のタイトル取得失敗時の固定値",
      })
    ).toHaveValue("Notes");
  },
};

export const FieldPanelNumberEmailPhone: Story = {
  args: { runtime: storyRuntime(contactTypesForm, contactProperties) },
  globals: { theme: "light" },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const page = within(canvasElement.ownerDocument.body);
    await userEvent.click(
      await canvas.findByRole("button", { name: EDIT_WEB_CLIPS })
    );
    await canvas.findByRole("button", { name: "「Quantity」の値の編集" });
    const quantity = rowOf(canvas, "Quantity");
    await expect(quantity.getByText("12.5")).toBeVisible();
    await expect(quantity.getByText("必須")).toBeVisible();
    await expect(
      rowOf(canvas, "Contact email").getByText("team@example.test")
    ).toBeVisible();
    await expect(
      rowOf(canvas, "Phone").getByText("03-1234-5678")
    ).toBeVisible();
    await expect(hasRowIcon(canvas, "Quantity", "hash")).toBe(true);
    await expect(hasRowIcon(canvas, "Contact email", "at-sign")).toBe(true);
    await expect(hasRowIcon(canvas, "Phone", "phone")).toBe(true);

    await userEvent.click(
      canvas.getByRole("button", { name: "「Quantity」の値の編集" })
    );
    const source = canvas.getByRole("combobox", {
      name: "「Quantity」の値の取得元",
    });
    await expect(canvas.getByRole("textbox", { name: "Quantity" })).toHaveValue(
      "12.5"
    );
    await expect(
      canvas.getByRole("textbox", { name: "Quantity" })
    ).toHaveAttribute("inputmode", "decimal");
    await userEvent.click(source);
    await expect(await page.findAllByRole("option")).toHaveLength(2);
    await expect(page.getByRole("option", { name: "固定値" })).toBeVisible();
    await expect(page.getByRole("option", { name: "なし" })).toBeVisible();
    await userEvent.keyboard("{Escape}");

    await userEvent.click(
      canvas.getByRole("button", { name: "「Contact email」の値の編集" })
    );
    await expect(
      canvas.getByRole("textbox", { name: "Contact email" })
    ).toHaveAttribute("type", "email");
    await userEvent.click(
      canvas.getByRole("button", { name: "「Phone」の値の編集" })
    );
    await expect(
      canvas.getByRole("textbox", { name: "Phone" })
    ).toHaveAttribute("type", "tel");
  },
};

export const FieldPanelImageSources: Story = {
  args: { runtime: storyRuntime(imageSourcesForm, imageSourceProperties) },
  globals: { theme: "light" },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const page = within(canvasElement.ownerDocument.body);
    await userEvent.click(
      await canvas.findByRole("button", { name: EDIT_WEB_CLIPS })
    );
    await canvas.findByRole("button", { name: "「Icon」の値の編集" });
    await expect(
      rowOf(canvas, "Icon").getByText("サイトアイコン")
    ).toBeVisible();
    await expect(rowOf(canvas, "Avatar").getByText("メイン画像")).toBeVisible();
    await expect(rowOf(canvas, "表紙").getByText("著者アバター")).toBeVisible();
    await expect(hasRowIcon(canvas, "Icon", "paperclip")).toBe(true);

    await userEvent.click(
      canvas.getByRole("button", { name: "「Icon」の値の編集" })
    );
    await userEvent.click(
      canvas.getByRole("combobox", { name: "「Icon」の値の取得元" })
    );
    await expect(await page.findAllByRole("option")).toHaveLength(5);
    await Promise.all(
      ["メイン画像", "著者アバター", "サイトアイコン", "固定値", "なし"].map(
        (name) => expect(page.getByRole("option", { name })).toBeVisible()
      )
    );
    await userEvent.keyboard("{Escape}");

    await userEvent.click(
      canvas.getByRole("button", { name: "「表紙」の値の編集" })
    );
    await userEvent.click(
      canvas.getByRole("combobox", { name: "「表紙」の値の取得元" })
    );
    await expect(await page.findAllByRole("option")).toHaveLength(4);
    await expect(page.getByRole("option", { name: "なし" })).toBeVisible();
    await expect(
      page.getByRole("option", { name: "サイトアイコン" })
    ).toBeVisible();
    await userEvent.keyboard("{Escape}");
  },
};

export const FieldPanelCreateOption: Story = {
  args: { runtime: storyRuntime(fixedChoiceForm) },
  globals: { theme: "light" },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await openEditor(canvas);
    await userEvent.click(
      canvas.getByRole("button", { name: "「Category」の値の編集" })
    );
    const category = await canvas.findByRole("combobox", { name: "Category" });
    await userEvent.type(category, "Opinion", {
      initialSelectionEnd: "News".length,
      initialSelectionStart: 0,
    });
    await userEvent.keyboard("{Enter}");
    await expect(
      await canvas.findByText("「Opinion」を選択肢として Notion に追加します。")
    ).toBeVisible();
    await waitFor(() =>
      expect(canvas.getByRole("button", { name: "追加する" })).toHaveFocus()
    );
    await expect(category).toHaveValue("News");
  },
};

export const FieldReorder: Story = {
  args: fieldRowsArgs,
  globals: { theme: "light" },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const names = () =>
      [
        ...canvas
          .getByRole("group", { name: "フィールド" })
          .querySelectorAll(".notion-row-name"),
      ].map((element) => element.textContent);
    await openEditor(canvas);
    await expect(names().slice(-4)).toEqual([
      "Status",
      "Memo",
      "Published",
      "Pinned",
    ]);
    const handles = canvas.getAllByRole("button", {
      name: FIELD_HANDLE_NAME,
    });
    handles[0].focus();
    await userEvent.keyboard("[Space]");
    await pause();
    await userEvent.keyboard("[ArrowDown]");
    await pause();
    await userEvent.keyboard("[Space]");
    await waitFor(() =>
      expect(names().slice(-4)).toEqual([
        "Memo",
        "Status",
        "Published",
        "Pinned",
      ])
    );
  },
};

const readingRoom = /Reading Room/;
const webClips = /^Web Clips$/;
const unknownDestination = /名称不明の保存先/;

export const DestinationSearchDark: Story = {
  globals: { theme: "dark" },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await openMappings(canvas);
    await expect(
      canvas.getByRole("link", { name: "Notion で開く" })
    ).toHaveAttribute("href", "https://app.notion.com/p/web-clips");
    const trigger = canvas.getByRole("button", { name: "保存先を変更" });
    await userEvent.click(trigger);
    const search = canvas.getByRole("combobox", { name: "保存先を検索" });
    await expect(search).toHaveFocus();
    await expect(canvas.getByText(MISSING_DESTINATION_HINT)).toBeVisible();
    await expect(
      canvas.queryAllByRole("option", { name: webClips })
    ).toHaveLength(1);
    await expect(canvas.getByRole("option", { name: webClips })).toBeVisible();
    await expect(
      canvas.getByRole("option", { name: "Web Clips Archive" })
    ).toBeVisible();
    await expect(
      canvas.queryByRole("option", { name: unknownDestination })
    ).not.toBeInTheDocument();
    const readingOption = canvas.getByRole("option", { name: readingRoom });
    await expect(readingOption).toBeVisible();
    await expect(readingOption).not.toHaveTextContent(nextSourceId.slice(-8));
    await expect(readingOption).not.toHaveTextContent(databaseId.slice(-8));
    await expect(canvas.queryByText("1a2b3c4d")).not.toBeInTheDocument();
    await userEvent.type(search, "Web Clips");
    await expect(canvas.getByRole("option", { name: webClips })).toBeVisible();
    await expect(
      canvas.getByRole("option", { name: "Web Clips Archive" })
    ).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: "検索をクリア" }));
    await userEvent.type(search, "見つからない");
    await expect(
      await canvas.findByText("検索に一致する保存先がありません。")
    ).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: "検索をクリア" }));
    await userEvent.type(search, "Library");
    await expect(
      canvas.getByRole("option", { name: readingRoom })
    ).toBeVisible();
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(trigger).toHaveFocus());
    await expect(canvas.getByRole("textbox", { name: "Memo" })).toHaveValue(
      "Notes"
    );
    await userEvent.click(trigger);
    await userEvent.type(
      canvas.getByRole("combobox", { name: "保存先を検索" }),
      "Book Notes"
    );
    await userEvent.keyboard("{ArrowDown}{Enter}");
    const dialog = await within(canvasElement.ownerDocument.body).findByRole(
      "dialog"
    );
    await expect(dialog).toHaveTextContent("Memo");
    await userEvent.click(
      within(dialog).getByRole("button", { name: "編集に戻る" })
    );
    await waitFor(() => expect(trigger).toHaveFocus());
    await expect(canvas.getByRole("textbox", { name: "Memo" })).toHaveValue(
      "Notes"
    );
  },
};

export const DestinationSearchResolving: Story = {
  args: { runtime: resolvingDestinationsStoryRuntime() },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await openMappings(canvas);
    await userEvent.click(canvas.getByRole("button", { name: "保存先を変更" }));
    await expect(
      await canvas.findByRole("option", { name: readingRoom })
    ).toBeVisible();
    await expect(canvas.getByRole("option", { name: webClips })).toBeVisible();
    await expect(
      canvas.getByText("残りの保存先を確認しています…")
    ).toBeVisible();
    await expect(canvas.queryByText("読み込み中")).not.toBeInTheDocument();
  },
};

export const DestinationSearchQuerying: Story = {
  args: { runtime: queryingDestinationsStoryRuntime() },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await openMappings(canvas);
    await userEvent.click(canvas.getByRole("button", { name: "保存先を変更" }));
    await expect(
      await canvas.findByRole("option", { name: readingRoom })
    ).toBeVisible();
    await userEvent.type(
      canvas.getByRole("combobox", { name: "保存先を検索" }),
      "酒"
    );
    await expect(
      await canvas.findByText("保存先を検索しています…")
    ).toBeVisible();
    await expect(
      canvas.queryByText("検索に一致する保存先がありません。")
    ).not.toBeInTheDocument();
  },
};

export const NotionForms: Story = {
  args: {
    notify: { error: fn(), info: fn(), success: fn() },
    runtime: createNotionFirstFormRuntime(),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const page = within(canvasElement.ownerDocument.body);
    await userEvent.click(
      await canvas.findByRole("button", { name: "連携トークンの設定" })
    );
    await userEvent.click(
      await canvas.findByRole("button", { name: "接続テスト" })
    );
    await canvas.findByText("Story Bot に接続できました。");

    const newForm = canvas.getByRole("button", {
      name: "最初のフォームを作成",
    });
    await userEvent.click(newForm);
    await expect(
      canvas.getByRole("heading", { name: "新規フォーム" })
    ).toHaveFocus();
    const destination = canvas.getByRole("button", { name: "既存 DB を接続" });
    await waitFor(() => expect(destination).toBeEnabled());
    await userEvent.click(destination);
    await userEvent.click(
      await canvas.findByRole("option", { name: "記事一覧" })
    );
    await userEvent.click(
      await canvas.findByRole("button", {
        name: "「タイトルのリンク」の値の編集",
      })
    );
    await userEvent.click(
      await canvas.findByRole("button", { name: "取得できないときの値を設定" })
    );
    await userEvent.type(
      canvas.getByRole("textbox", { name: "取得できない場合の URL" }),
      "https://example.test/bookmark"
    );
    await userEvent.click(
      canvas.getByRole("button", { name: "フィールドを追加" })
    );
    await userEvent.click(await page.findByRole("menuitem", { name: "メモ" }));
    await waitFor(() =>
      expect(
        canvas.getByRole("combobox", { name: "「メモ」の値の取得元" })
      ).toHaveFocus()
    );
    await userEvent.click(
      canvas.getByRole("combobox", { name: "「メモ」の値の取得元" })
    );
    await userEvent.click(await page.findByRole("option", { name: "固定値" }));
    await userEvent.type(
      canvas.getByRole("textbox", { name: "メモ" }),
      "Old note"
    );
    await userEvent.click(canvas.getByRole("button", { name: "保存先を変更" }));
    await userEvent.click(canvas.getByRole("button", { name: "再取得" }));
    await canvas.findByText(
      "保存先で変更された項目の初期値を見直してください。 メモ"
    );
    await userEvent.keyboard("{Escape}");
    await expect(canvas.queryByRole("textbox", { name: "メモ" })).toBeNull();
    await expect(
      canvas.getByRole("textbox", { name: "取得できない場合の URL" })
    ).toHaveValue("https://example.test/bookmark");
    const editor = canvas.getByRole("form", { name: "新規フォーム" });
    await userEvent.click(
      within(editor).getByRole("button", { name: "フォームを保存" })
    );
    await canvas.findByRole("button", { name: "このフォームでクリップ" });
    await userEvent.click(canvas.getByRole("button", { name: "一覧に戻る" }));

    const edit = await canvas.findByRole("button", {
      name: EDIT_ARTICLES,
    });
    await expect(edit).toHaveFocus();
    await userEvent.click(edit);
    await userEvent.click(
      await canvas.findByRole("button", {
        name: "「タイトルのリンク」の値の編集",
      })
    );
    await expect(
      await canvas.findByRole("textbox", { name: "取得できない場合の URL" })
    ).toHaveValue("https://example.test/bookmark");
    await userEvent.click(canvas.getByRole("button", { name: "キャンセル" }));

    await userEvent.click(
      canvas.getByRole("button", { name: DELETE_ARTICLES })
    );
    const forms = canvas.getByRole("region", { name: "フォーム" });
    await within(forms).findByText(CONFIRM_DELETE_ARTICLES);
    await userEvent.click(within(forms).getByRole("button", { name: "削除" }));
    await within(forms).findByText(EMPTY_FORMS);
    await expect(
      within(forms).getByRole("button", { name: "最初のフォームを作成" })
    ).toHaveFocus();
  },
};

export const FormRows: Story = {
  args: {
    notify: { error: fn(), info: fn(), success: fn() },
    runtime: createNotionFirstFormRuntime(articleForms),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const [edit] = await canvas.findAllByRole("button", {
      name: EDIT_ARTICLES,
    });
    await expect(
      canvas.getAllByRole("button", { name: EDIT_ARTICLES })
    ).toHaveLength(2);
    const [remove] = canvas.getAllByRole("button", { name: DELETE_ARTICLES });
    await expect(getComputedStyle(remove).backgroundColor).toBe(
      getComputedStyle(edit).backgroundColor
    );
    await expect(getComputedStyle(remove).color).not.toBe(
      getComputedStyle(edit).color
    );
    await expectReadable([remove]);
  },
};

function formTitles(canvasElement: HTMLElement): string[] {
  return [...canvasElement.querySelectorAll(".search-engine-name")].map(
    (title) => title.textContent ?? ""
  );
}

async function liftFirstFormBelowNext(canvas: ReturnType<typeof within>) {
  const [handle] = await canvas.findAllByRole("button", {
    name: "ドラッグして並び替え",
  });
  handle.focus();
  await userEvent.keyboard("[Space]");
  await waitFor(() =>
    expect(handle.closest(".sortable-item")).toHaveAttribute("data-dragging")
  );
  await userEvent.keyboard("[ArrowDown]");
  const nextRow = handle.closest("li")?.nextElementSibling;
  await waitFor(() => expect(nextRow).toHaveAttribute("style"));
  return handle;
}

export const FormRowsReordering: Story = {
  args: {
    notify: { error: fn(), info: fn(), success: fn() },
    runtime: createNotionFirstFormRuntime(orderedForms),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const handle = await liftFirstFormBelowNext(canvas);
    await expect(handle).toHaveFocus();
    await expect(formTitles(canvasElement)).toEqual([
      "記事一覧",
      "読書メモ",
      "記事一覧",
    ]);
  },
};

export const FormRowsReordered: Story = {
  args: {
    notify: { error: fn(), info: fn(), success: fn() },
    runtime: createNotionFirstFormRuntime(orderedForms),
  },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const handle = await liftFirstFormBelowNext(canvas);
    await userEvent.keyboard("[Space]");
    await waitFor(() =>
      expect(formTitles(canvasElement)).toEqual([
        "読書メモ",
        "記事一覧",
        "記事一覧",
      ])
    );
    await expect(handle).toHaveFocus();
    const [first, second, third] = orderedForms;
    await waitFor(async () => {
      const stored = await args.runtime.storageLocalGet(["notionForms"]);
      await expect(stored).toEqual(
        Result.succeed({ notionForms: [second, first, third] })
      );
    });
    await expect(canvas.queryByRole("alert")).toBeNull();
  },
};

export const FormRowsReorderRejected: Story = {
  args: {
    notify: { error: fn(), info: fn(), success: fn() },
    runtime: createNotionFirstFormRuntime(orderedForms),
  },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const handle = await liftFirstFormBelowNext(canvas);
    const [first, second] = orderedForms;
    await args.runtime.storageLocalSet({ notionForms: [first, second] });
    await userEvent.keyboard("[Space]");
    await expect(await canvas.findByRole("alert")).toHaveTextContent(
      "フォームが変更されました。再読み込みしてください。"
    );
    await expect(formTitles(canvasElement)).toEqual([
      "記事一覧",
      "読書メモ",
      "記事一覧",
    ]);
    await expect(handle).toHaveFocus();
    await expect(
      canvas.getByRole("button", { name: "フォームを再読み込み" })
    ).toBeVisible();
  },
};

export const SharedDestinationForms: Story = {
  args: {
    notify: { error: fn(), info: fn(), success: fn() },
    runtime: createNotionFirstFormRuntime(sharedDestinationForms),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const bookmark = await canvas.findByRole("button", {
      name: BOOKMARK_ARTICLES,
    });
    const webpage = canvas.getByRole("button", { name: WEBPAGE_ARTICLES });
    await expect(
      canvas.getByText("リンクのみ · フィールド 0 件")
    ).toBeVisible();
    await expect(
      canvas.getByText("Web ページ · フィールド 5 件")
    ).toBeVisible();
    await expect(bookmark).toHaveAccessibleDescription(
      "リンクのみ · フィールド 0 件"
    );
    await expect(webpage).toHaveAccessibleDescription(
      "Web ページ · フィールド 5 件"
    );
    const reading = await canvas.findByRole("button", { name: EDIT_READING });
    const readingButtons = [
      reading,
      canvas.getByRole("button", { name: CLIP_READING }),
      canvas.getByRole("button", { name: DELETE_READING }),
    ];
    await Promise.all(
      readingButtons.map((button) =>
        expect(button).not.toHaveAttribute("aria-describedby")
      )
    );
    const readingRow = reading.closest(".search-engine-item");
    if (!(readingRow instanceof HTMLElement)) {
      throw new Error("Reading form row is missing");
    }
    await expect(within(readingRow).queryByText(FIELD_COUNT)).toBeNull();
  },
};

export const EditorRateLimited: Story = {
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
      await canvas.findByRole("button", { name: EDIT_WEB_CLIPS })
    );
    const message = await canvas.findByText(WORKSPACE_LIMIT);
    await expect(message.closest('[role="status"]')).toHaveTextContent(
      RETRY_IN_SECONDS
    );
    await expect(canvas.queryByRole("alert")).toBeNull();
    await expect(canvas.getByRole("button", { name: "再試行" })).toBeVisible();
    await expect(canvas.getByText("Web Clips")).toBeVisible();
    await expect(
      canvas.queryByText(unknownDestination)
    ).not.toBeInTheDocument();
  },
};

export const EditorAccessBlocked: Story = {
  args: {
    runtime: rateLimitedStoryRuntime(
      "notionGetDatabaseSchema",
      42,
      "public_api_request_blocked"
    ),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      await canvas.findByRole("button", { name: EDIT_WEB_CLIPS })
    );
    await expect(await canvas.findByRole("alert")).toHaveTextContent(
      ACCESS_BLOCKED
    );
    await expect(canvas.queryByRole("button", { name: "再試行" })).toBeNull();
    await expect(canvas.queryByText(RETRY_IN_SECONDS)).toBeNull();
  },
};

export const EditorStaleDuringRateLimit: Story = {
  args: {
    runtime: staleStoryRuntime(40, 42, "public_api_space_request_rate_limit"),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText(FETCHED_AT_TIME)).toBeVisible();
    await userEvent.click(
      await canvas.findByRole("button", { name: EDIT_WEB_CLIPS })
    );
    const message = await canvas.findByText(WORKSPACE_LIMIT);
    await expect(message.closest('[role="status"]')).toHaveTextContent(
      RETRY_IN_SECONDS
    );
    await expect(canvas.getByText(FETCHED_AT_TIME)).toBeVisible();
    await expect(canvas.queryByRole("alert")).toBeNull();
    await expect(canvas.getByText("Web Clips")).toBeVisible();
    await expect(canvas.getByRole("button", { name: "再取得" })).toBeVisible();
    await expect(
      canvas.getByRole("button", { name: "フォームを保存" })
    ).toBeEnabled();
  },
};

export const EditorStaleDuringRateLimitDark: Story = {
  ...EditorStaleDuringRateLimit,
  globals: { theme: "dark" },
};

export const FormsStale: Story = {
  args: {
    runtime: staleStoryRuntime(40, 42, "public_api_space_request_rate_limit"),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText(FETCHED_AT_TIME)).toBeVisible();
    await expect(canvas.getByRole("button", { name: "再取得" })).toBeVisible();
    await expect(
      canvas.getByRole("button", { name: EDIT_WEB_CLIPS })
    ).toBeEnabled();
  },
};

export const FormsRateLimitedDark: Story = {
  args: {
    runtime: rateLimitedStoryRuntime(
      "notionResolveDestinations",
      600,
      "public_api_request_rate_limit"
    ),
  },
  globals: { theme: "dark" },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const message = await canvas.findByText("Notion の利用上限に達しました。");
    await expect(message.closest('[role="status"]')).toHaveTextContent(
      RETRY_AT_TIME
    );
    await expect(canvas.getByRole("button", { name: "再取得" })).toBeVisible();
  },
};

export const TokenUnset: Story = {
  args: {
    runtime: createNotionTokenUnsetRuntime(),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const save = await canvas.findByRole("button", { name: "保存" });
    const test = canvas.getByRole("button", { name: "接続テスト" });
    const token = canvas.getByLabelText("連携トークン");
    await expect(token).toHaveValue("");
    await expect(token).toHaveAccessibleDescription(TOKEN_HINT);
    await expect(
      canvas.getByRole("link", { name: "内部連携の作成" })
    ).toHaveAttribute(
      "href",
      "https://www.notion.com/ja/help/create-integrations-with-the-notion-api"
    );
    await expect(
      canvas.getByRole("link", { name: "データベースへの接続" })
    ).toHaveAttribute(
      "href",
      "https://www.notion.com/ja/help/add-and-manage-connections-with-the-api"
    );
    await expect(save).toBeDisabled();
    await expect(test).toBeDisabled();
    await expect(canvas.queryByRole("button", { name: "削除" })).toBeNull();
    await expect(canvas.queryByRole("alert")).toBeNull();
    await expect(test).toHaveClass("btn-outline");
    const formsTop = canvas
      .getByRole("region", { name: "フォーム" })
      .getBoundingClientRect().top;
    await userEvent.type(token, "ntn_story_dummy");
    await expect(save).toBeEnabled();
    await expect(
      canvas.queryByText("変更したトークンを先に保存してください。")
    ).toBeNull();
    await expect(
      canvas.getByRole("region", { name: "フォーム" }).getBoundingClientRect()
        .top
    ).toBe(formsTop);
  },
};

export const TokenSaved: Story = {
  args: {
    runtime: createNotionFirstFormRuntime(),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText(EMPTY_FORMS)).toBeVisible();
    await userEvent.click(
      canvas.getByRole("button", { name: "連携トークンの設定" })
    );
    const save = await canvas.findByRole("button", { name: "保存" });
    const test = canvas.getByRole("button", { name: "接続テスト" });
    const remove = canvas.getByRole("button", { name: "削除" });
    await expect(remove).toBeEnabled();
    const row = save.parentElement;
    if (!row) {
      throw new Error("Token action row is missing");
    }
    const rowRight = row.getBoundingClientRect().right;
    const testRight = test.getBoundingClientRect().right;
    const removeBox = remove.getBoundingClientRect();
    await expect(removeBox.right).toBeCloseTo(rowRight, 0);
    await expect(removeBox.left - testRight).toBeGreaterThan(8);
    await userEvent.type(canvas.getByLabelText("連携トークン"), "x");
    await expect(
      canvas.getByText("変更したトークンを先に保存してください。")
    ).toBeVisible();
  },
};

async function openCreationMethod(canvas: ReturnType<typeof within>) {
  await userEvent.click(
    await canvas.findByRole("button", { name: "最初のフォームを作成" })
  );
  const connect = canvas.getByRole("button", { name: "既存 DB を接続" });
  await waitFor(() => expect(connect).toBeEnabled());
  return connect;
}

export const CreationMethod: Story = {
  args: {
    runtime: createNotionFirstFormRuntime(),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await openCreationMethod(canvas);
    await expect(
      canvas.queryByRole("button", { name: "テンプレートを複製" })
    ).toBeNull();
    await expect(canvas.getByText(TEMPLATE_HINT)).toBeVisible();
  },
};

export const NoDestinations: Story = {
  args: {
    runtime: createNotionFirstFormRuntime([], Result.succeed([])),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await openCreationMethod(canvas));
    await expect(await canvas.findByText(NO_DESTINATIONS)).toBeVisible();
    await expect(canvas.queryByText(MISSING_DESTINATION_HINT)).toBeNull();
    await expect(canvas.getByRole("button", { name: "再取得" })).toBeEnabled();
  },
};

export const DestinationSearchUnauthorized: Story = {
  args: {
    runtime: createNotionFirstFormRuntime(
      [],
      Result.fail({ kind: "unauthorized" })
    ),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await openCreationMethod(canvas));
    await canvas.findByText("Notion の連携トークンを確認してください。");
    await userEvent.click(
      canvas.getByRole("button", { name: "連携トークンの設定に戻る" })
    );
    await waitFor(() =>
      expect(canvas.getByLabelText("連携トークン")).toHaveFocus()
    );
    await expect(
      canvas.queryByRole("heading", { name: "新規フォーム" })
    ).toBeNull();
  },
};

export const FormCreated: Story = {
  args: {
    runtime: createNotionFirstFormRuntime(),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await openCreationMethod(canvas));
    await userEvent.click(
      await canvas.findByRole("option", { name: "記事一覧" })
    );
    const save = await canvas.findByRole("button", { name: "フォームを保存" });
    await waitFor(() => expect(save).toBeEnabled());
    await userEvent.click(save);
    await expect(
      await canvas.findByRole("heading", { name: "「記事一覧」を作成しました" })
    ).toHaveFocus();
    await expect(canvas.getByText(CREATED_HINT)).toBeVisible();
    await waitFor(() =>
      expect(
        canvas.getByRole("button", { name: "このフォームでクリップ" })
      ).toBeEnabled()
    );
  },
};

async function addContentBlock(
  canvasElement: HTMLElement,
  type: string
): Promise<void> {
  const canvas = within(canvasElement);
  const page = within(canvasElement.ownerDocument.body);
  await userEvent.click(canvas.getByRole("button", { name: "ブロックを追加" }));
  await userEvent.click(await page.findByRole("menuitem", { name: type }));
}

async function expectBlocksRendered(
  canvasElement: HTMLElement,
  names: string[]
): Promise<void> {
  const canvas = within(canvasElement);
  const blocks = canvas.getByRole("group", { name: "ページに入れるブロック" });
  await expect(contentBlockNames(canvas)).toEqual(names);
  const heights = [
    ...blocks.querySelectorAll("li"),
    ...blocks.querySelectorAll("[data-block-add]"),
  ].map((element) => element.getBoundingClientRect().height);
  await expect(heights).toHaveLength(names.length + 1);
  await expect(heights.every((height) => height > 0)).toBe(true);
}

export const ContentBlockAddToEmpty: Story = {
  args: {
    runtime: storyRuntime({
      ...contentBlocksForm,
      content: { pageContent: true },
    }),
  },
  globals: { theme: "light" },
  play: async ({ canvasElement }) => {
    await openEditor(within(canvasElement));
    await addContentBlock(canvasElement, "テキスト");
    await expectBlocksRendered(canvasElement, ["ページ本文", "テキスト"]);
    await addContentBlock(canvasElement, "画像");
    await expectBlocksRendered(canvasElement, [
      "ページ本文",
      "テキスト",
      "画像",
    ]);
    await addContentBlock(canvasElement, "区切り線");
    await addContentBlock(canvasElement, "リンク（ブックマーク）");
    await expectBlocksRendered(canvasElement, [
      "ページ本文",
      "テキスト",
      "画像",
      "区切り線",
      "リンク（ブックマーク）",
    ]);
  },
};

export const ContentBlockAddToNewForm: Story = {
  args: { runtime: createNotionFirstFormRuntime() },
  globals: { theme: "light" },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await openCreationMethod(canvas));
    await userEvent.click(
      await canvas.findByRole("option", { name: "記事一覧" })
    );
    await canvas.findByRole("group", { name: "ページに入れるブロック" });
    await addContentBlock(canvasElement, "区切り線");
    await expectBlocksRendered(canvasElement, ["ページ本文", "区切り線"]);
  },
};

export const ContentBlockPositionInRow: Story = {
  args: {
    runtime: storyRuntime({
      ...contentBlocksForm,
      content: { pageContent: true },
    }),
  },
  globals: { theme: "light" },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const page = within(canvasElement.ownerDocument.body);
    await openEditor(canvas);
    await addContentBlock(canvasElement, "区切り線");
    await expectBlocksRendered(canvasElement, ["ページ本文", "区切り線"]);
    await userEvent.click(
      await canvas.findByRole("combobox", { name: "入れる場所" })
    );
    await userEvent.click(
      await page.findByRole("option", { name: "本文の前" })
    );
    await expectBlocksRendered(canvasElement, ["区切り線", "ページ本文"]);
  },
};
