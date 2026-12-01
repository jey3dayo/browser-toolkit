import "@/styles/tokens/primitives.css";
import "@/styles/tokens/semantic.css";
import "@/styles/base.css";
import "@/styles/layout.css";
import "@/styles/utilities.css";
import "@/styles/tokens/components.css";

import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent, waitFor, within } from "storybook/test";
import { PopupContentBody } from "@/popup/components/PopupLayout";
import { NotionOptionsPane } from "@/popup/panes/notion/NotionOptionsPane";
import {
  articleForms,
  createNotionFirstFormRuntime,
  createNotionTokenUnsetRuntime,
  databaseId,
  nextSourceId,
  storyRuntime,
} from "./notionOptionsStoryFixtures";

const EDIT_WEB_CLIPS = /^「Web Clips · .*」を編集$/u;
const EDIT_ARTICLES = /^「記事一覧 · .*」を編集$/u;
const DELETE_ARTICLES = /^「記事一覧 · .*」を削除$/u;
const CONFIRM_DELETE_ARTICLES = /^「記事一覧 · .*」を削除しますか？$/u;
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

async function openMappings(canvas: ReturnType<typeof within>) {
  await userEvent.click(
    await canvas.findByRole("button", { name: EDIT_WEB_CLIPS })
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
    const saveMethod = canvas.getByRole("combobox", { name: "保存方法" });
    const fields = canvas.getByRole("group", { name: "プロパティと値の割当" });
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
    await expect(saveMethod).toHaveTextContent("Bookmark");
    await expect(content).toHaveTextContent(
      "Bookmark では本文を保存しません。"
    );
    await userEvent.click(saveMethod);
    await expect(
      await page.findByRole("option", { name: "Save Webpage（準備中）" })
    ).toHaveAttribute("aria-disabled", "true");
    await userEvent.keyboard("{Escape}");

    await userEvent.click(canvas.getByRole("combobox", { name: "Status" }));
    const list = within(await page.findByRole("listbox"));
    await expect(list.queryByRole("group")).not.toBeInTheDocument();
    await expect(
      list.getByRole("option", { name: "Inbox", selected: true })
    ).toBeVisible();
    await userEvent.keyboard("{Escape}");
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
      canvas.getByText("検索に一致する保存先がありません。")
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
    await canvas.findByText("この保存先ではタイトルにリンクを付けます。");
    await userEvent.type(
      canvas.getByRole("textbox", { name: "取得できない場合の URL" }),
      "https://example.test/bookmark"
    );
    await userEvent.click(
      canvas.getByRole("button", { name: "フィールドを追加" })
    );
    await userEvent.click(canvas.getByRole("button", { name: "メモ" }));
    await userEvent.click(
      canvas.getByRole("combobox", { name: "「メモ」の値の取得元" })
    );
    await userEvent.click(
      await page.findByRole("option", { name: "固定値を設定" })
    );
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
    await within(forms).findByText("フォームはまだありません。");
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
    await expect(
      await canvas.findAllByRole("button", { name: EDIT_ARTICLES })
    ).toHaveLength(2);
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
    const remove = canvas.getByRole("button", { name: "削除" });
    await expect(canvas.getByLabelText("連携トークン")).toHaveValue("");
    await expect(save).toBeDisabled();
    await expect(test).toBeDisabled();
    await expect(remove).toBeDisabled();
    await expect(canvas.queryByRole("alert")).toBeNull();
    await expect(test).toHaveClass("btn-outline");
    const row = save.parentElement;
    if (!row) {
      throw new Error("Token action row is missing");
    }
    const rowRight = row.getBoundingClientRect().right;
    const testRight = test.getBoundingClientRect().right;
    const removeBox = remove.getBoundingClientRect();
    await expect(removeBox.right).toBeCloseTo(rowRight, 0);
    await expect(removeBox.left - testRight).toBeGreaterThan(8);
  },
};
