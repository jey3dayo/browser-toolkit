import "@/styles/tokens/primitives.css";
import "@/styles/tokens/semantic.css";
import "@/styles/tokens/components.css";

import { Result } from "@praha/byethrow";
import type { Meta, StoryObj } from "@storybook/react-vite";
import {
  expect,
  fn,
  type Mock,
  userEvent,
  waitFor,
  within,
} from "storybook/test";
import { NotionPane } from "@/popup/panes/NotionPane";
import type { PopupRuntime } from "@/popup/runtime";
import {
  NOTION_OPTION_COLORS,
  type NotionDatabaseSchema,
  type NotionError,
  type NotionExistingPages,
  type NotionForm,
  type NotionRequest,
} from "@/schemas/notion";
import {
  createNotionStoryRuntime,
  form,
  type Scenario,
  STORY_BROKEN_IMAGE,
  STORY_TAB_TITLE,
  STORY_TAB_URL,
  type StoryExtras,
  savedPage,
  schema,
  storyBody,
  storyImageBlock,
  storyImages,
  TITLE_COLUMN,
  TITLE_LINK,
  webpageForm,
  webpageRuntime,
} from "./notionClipStoryFixtures";
import {
  clipLeft,
  focusRingLeft,
  outlineContrast,
  required,
  tabTo,
  textLeft,
} from "./notionStoryMeasure";

const CHOOSE_ANY = /を選択$/u;
const BLOCK_COUNT_NOTICE = /ブロック/u;
const BODY_LOADED = "本文を読み込みました。";
const RESEND = /再送/u;
const CHOOSE_ARTICLES = /^「記事データベース · .*」を選択$/u;
const SAVE_ARTICLES = "保存";
const EDIT_THIS_FORM = "このフォームを編集";
const COVER_ABSENT_REASON =
  "表紙なしで保存します。このページには表紙にできる画像がありません。";
const IMAGE_LOAD_FAILED = /この URL の画像を読み込めませんでした/u;
const NO_FILE_PREVIEW = "プレビューなし · broken.jpg";

const manyFieldsSchema: NotionDatabaseSchema = {
  databaseId: schema.databaseId,
  dataSourceId: schema.dataSourceId,
  properties: [
    { id: "title", name: TITLE_COLUMN, type: "title" },
    { id: "notes", name: "メモ", type: "rich_text" },
    { id: "summary", name: "要約", type: "rich_text" },
    { id: "source", name: "出典", type: "rich_text" },
    { id: "impression", name: "感想", type: "rich_text" },
    { id: "quote", name: "引用", type: "rich_text" },
  ],
};

const manyFieldsForm: NotionForm = {
  ...form,
  fieldSources: ["notes", "summary", "source"].map((propertyId) => ({
    propertyId,
    source: "none",
    type: "rich_text",
  })),
};

const fieldSettingsSchema: NotionDatabaseSchema = {
  databaseId: schema.databaseId,
  dataSourceId: schema.dataSourceId,
  properties: [
    { id: "title", name: TITLE_COLUMN, type: "title" },
    { id: "notes", name: "メモ", type: "rich_text" },
    { id: "summary", name: "要約", type: "rich_text" },
    { id: "reference", name: "出典", type: "url" },
    { id: "private", name: "社内メモ", type: "rich_text" },
    { id: "quote", name: "引用", type: "rich_text" },
  ],
};

const fieldSettingsForm: NotionForm = {
  ...form,
  defaults: [{ propertyId: "private", type: "rich_text", value: "社内向け" }],
  fieldSettings: [
    { propertyId: "reference", required: true },
    { propertyId: "summary" },
    { hidden: true, propertyId: "private" },
  ],
  fieldSources: [
    { propertyId: "notes", source: "none", type: "rich_text" },
    { propertyId: "summary", source: "none", type: "rich_text" },
    { propertyId: "reference", source: "none", type: "url" },
    { propertyId: "private", source: "fixed", type: "rich_text" },
  ],
};

const contactSchema: NotionDatabaseSchema = {
  databaseId: schema.databaseId,
  dataSourceId: schema.dataSourceId,
  properties: [
    { id: "title", name: TITLE_COLUMN, type: "title" },
    { id: "count", name: "数量", type: "number" },
    { id: "mail", name: "連絡先メール", type: "email" },
    { id: "tel", name: "電話", type: "phone_number" },
  ],
};

const contactForm: NotionForm = {
  ...form,
  fieldSources: [
    { propertyId: "count", source: "none", type: "number" },
    { propertyId: "mail", source: "none", type: "email" },
    { propertyId: "tel", source: "none", type: "phone_number" },
  ],
};

const imageSchema: NotionDatabaseSchema = {
  databaseId: schema.databaseId,
  dataSourceId: schema.dataSourceId,
  properties: [
    { id: "title", name: TITLE_COLUMN, type: "title" },
    { id: "icon", name: "アイコン", type: "files" },
    { id: "avatar", name: "著者画像", type: "files" },
  ],
};

const imageForm: NotionForm = {
  ...form,
  coverSource: "main-image",
  fieldSources: [
    { propertyId: "icon", source: "site-icon", type: "files" },
    { propertyId: "avatar", source: "author-avatar", type: "files" },
  ],
};

const meta = {
  argTypes: {
    navigate: { control: false },
    notify: { control: false },
    runtime: { control: false },
  },
  component: NotionPane,
  tags: ["test"],
  title: "Popup/Panes/Notion",
} satisfies Meta<typeof NotionPane>;

export default meta;
type Story = StoryObj<typeof meta>;

function storyArgs(scenario: Scenario) {
  return {
    navigate: fn(),
    notify: { error: fn(), info: fn(), success: fn() },
    runtime: createNotionStoryRuntime(scenario),
    surface: "popup" as const,
  };
}

async function expectGearBeside(
  canvas: ReturnType<typeof within>,
  switcher: HTMLElement
): Promise<HTMLElement> {
  const gear = canvas.getByRole("button", { name: EDIT_THIS_FORM });
  const gearBox = gear.getBoundingClientRect();
  const switcherBox = switcher.getBoundingClientRect();
  await expect(switcherBox.right).toBeLessThanOrEqual(gearBox.left);
  await expect(Math.round(gearBox.top)).toBe(Math.round(switcherBox.top));
  await expect(Math.round(gearBox.height)).toBe(Math.round(switcherBox.height));
  await expect(Math.round(gearBox.width)).toBe(Math.round(gearBox.height));
  return gear;
}

async function selectForm(canvas: ReturnType<typeof within>): Promise<void> {
  await userEvent.click(
    await canvas.findByRole("button", {
      name: CHOOSE_ARTICLES,
    })
  );
  await canvas.findByRole("textbox", { name: TITLE_COLUMN });
}

export const Saved: Story = {
  args: storyArgs("success"),
  globals: { theme: "light" },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await selectForm(canvas);
    await expect(
      canvas.getByRole("heading", { name: "記事データベース" })
    ).toHaveFocus();
    await userEvent.tab();
    await expect(
      canvas.getByRole("button", { name: "保存先を切り替え" })
    ).toHaveFocus();
    await userEvent.tab();
    await expect(
      canvas.getByRole("button", { name: EDIT_THIS_FORM })
    ).toHaveFocus();
    await userEvent.tab();
    const title = canvas.getByRole("textbox", { name: TITLE_COLUMN });
    await expect(title).toHaveFocus();
    await expect(title).toHaveValue(STORY_TAB_TITLE);
    await userEvent.clear(title);
    await userEvent.type(title, "保存するタイトル");

    const save = canvas.getByRole("button", { name: SAVE_ARTICLES });
    save.focus();
    await userEvent.keyboard("{Enter}");
    const heading = await canvas.findByRole("heading", {
      name: "Notion に保存しました",
    });
    await expect(heading).toHaveFocus();
    await expect(getComputedStyle(heading).outlineStyle).toBe("none");
    const savedUrl = canvas.getByText(savedPage.url);
    await expect(savedUrl).toBeVisible();
    await expect(getComputedStyle(savedUrl).overflowWrap).toBe("anywhere");
    await expect(args.runtime.openUrl).not.toHaveBeenCalled();
    await userEvent.click(
      canvas.getByRole("button", { name: "Notion で開く" })
    );
    await expect(args.runtime.openUrl).toHaveBeenCalledWith(savedPage.url);
    await expect(canvas.getByText("保存先 記事データベース")).toBeVisible();
    await userEvent.click(
      canvas.getByRole("button", { name: "クリップ画面に戻る" })
    );
    await expect(
      await canvas.findByRole("heading", { name: "記事データベース" })
    ).toHaveFocus();
    await expect(
      canvas.getByRole("textbox", { name: TITLE_COLUMN })
    ).toHaveValue(STORY_TAB_TITLE);
    await expect(
      canvas.getByRole("button", { name: SAVE_ARTICLES })
    ).toBeVisible();
  },
};

export const TokenMissing: Story = {
  args: storyArgs("unconfigured"),
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      await canvas.findByText("Notion の連携トークンを設定してください。")
    ).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: "設定を開く" }));
    await expect(args.navigate).toHaveBeenCalledWith("pane-notion", {
      focus: "notion-token",
      surface: "options",
    });
  },
};

export const NoForms: Story = {
  args: storyArgs("empty"),
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      await canvas.findByRole("button", { name: "フォームを作成" })
    );
    await expect(args.navigate).toHaveBeenCalledWith("pane-notion", {
      focus: "notion-new-form",
      surface: "options",
    });
  },
};

export const Forbidden: Story = {
  args: storyArgs("forbidden"),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await selectForm(canvas);
    const title = canvas.getByRole("textbox", { name: TITLE_COLUMN });
    await userEvent.clear(title);
    await userEvent.type(title, "残る入力");
    await userEvent.click(canvas.getByRole("button", { name: SAVE_ARTICLES }));
    const alert = await canvas.findByRole("alert");
    await expect(alert).toHaveTextContent(
      "Notion の権限と保存先の共有設定を確認してください。"
    );
    await expect(title).toHaveValue("残る入力");
    await expect(
      canvas.getByRole("button", { name: SAVE_ARTICLES })
    ).toHaveFocus();
  },
};

export const SavingDark: Story = {
  args: storyArgs("pending"),
  globals: { theme: "dark" },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await selectForm(canvas);
    const title = canvas.getByRole("textbox", { name: TITLE_COLUMN });
    const save = canvas.getByRole("button", { name: SAVE_ARTICLES });
    const before = save.getBoundingClientRect();
    await userEvent.click(save);
    const status = await canvas.findByRole("status");
    await expect(status).toHaveTextContent("保存中");
    await expect(
      canvas.getByRole("button", { name: "保存中" })
    ).toHaveAttribute("aria-disabled", "true");
    await expect(
      canvas.getByRole("button", { name: "保存先を切り替え" })
    ).toBeDisabled();
    await expect(title).toHaveValue(STORY_TAB_TITLE);
    await expect(save.getBoundingClientRect().top).toBe(before.top);
    const elapsed = status.querySelector(".mbu-overlay-status-elapsed");
    await expect(elapsed).toHaveAttribute("aria-hidden", "true");
    await expect(
      status.querySelector(".mbu-overlay-loader-grid")
    ).toHaveAttribute("aria-hidden", "true");
    await waitFor(() => {
      expect(elapsed?.textContent).not.toBe("0.0秒");
    });
    await expect(canvasElement.ownerDocument.documentElement).toHaveAttribute(
      "data-theme",
      "dark"
    );
  },
};

export const ManyFields: Story = {
  args: {
    navigate: fn(),
    notify: { error: fn(), info: fn(), success: fn() },
    runtime: createNotionStoryRuntime(
      "success",
      manyFieldsSchema,
      manyFieldsForm
    ),
    surface: "popup" as const,
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await selectForm(canvas);
    await expect(
      canvas
        .getByText("メモ")
        .closest(".notion-field-label")
        ?.querySelector("svg[aria-hidden='true']")
    ).toBeInTheDocument();
    await expect(
      canvas.getByRole("button", { name: "さらに2件のフィールド" })
    ).not.toHaveClass("btn");
    await expect(canvas.getByRole("textbox", { name: "出典" })).toBeVisible();
    await expect(
      canvas.queryByRole("textbox", { name: "感想" })
    ).not.toBeInTheDocument();
    await userEvent.click(
      canvas.getByRole("button", { name: "さらに2件のフィールド" })
    );
    await expect(
      canvas.getByRole("textbox", { name: "感想" })
    ).toBeInTheDocument();
  },
};

export const NumberEmailPhoneFields: Story = {
  args: {
    navigate: fn(),
    notify: { error: fn(), info: fn(), success: fn() },
    runtime: createNotionStoryRuntime("success", contactSchema, contactForm),
    surface: "popup" as const,
  },
  globals: { theme: "light" },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await selectForm(canvas);
    await expect(
      canvas
        .getByText("数量")
        .closest(".notion-field-label")
        ?.querySelector("svg.lucide-hash")
    ).toBeInTheDocument();
    await expect(
      canvas
        .getByText("連絡先メール")
        .closest(".notion-field-label")
        ?.querySelector("svg.lucide-at-sign")
    ).toBeInTheDocument();
    await expect(
      canvas
        .getByText("電話")
        .closest(".notion-field-label")
        ?.querySelector("svg.lucide-phone")
    ).toBeInTheDocument();
    const count = canvas.getByRole("textbox", { name: "数量" });
    await expect(count).toHaveAttribute("type", "text");
    await expect(count).toHaveAttribute("inputmode", "decimal");
    await expect(
      canvas.getByRole("textbox", { name: "連絡先メール" })
    ).toHaveAttribute("type", "email");
    await expect(canvas.getByRole("textbox", { name: "電話" })).toHaveAttribute(
      "type",
      "tel"
    );

    await userEvent.type(count, "1e3");
    await userEvent.click(canvas.getByRole("button", { name: SAVE_ARTICLES }));
    await expect(
      await canvas.findByText("半角の数値で入力してください。")
    ).toBeVisible();
    await expect(count).toHaveAttribute("aria-invalid", "true");
    await expect(count).toHaveValue("1e3");
  },
};

export const ImageSourceFields: Story = {
  args: {
    navigate: fn(),
    notify: { error: fn(), info: fn(), success: fn() },
    runtime: {
      ...createNotionStoryRuntime("success", imageSchema, imageForm),
      readNotionArticle: async () => Result.succeed({ images: storyImages }),
    },
    surface: "popup" as const,
  },
  globals: { theme: "light" },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await selectForm(canvas);
    await findCoverChangeButton(canvas);
    const thumb = await waitFor(() =>
      required(coverImage(canvasElement), "cover image")
    );
    await expect(thumb).toHaveAttribute("referrerpolicy", "no-referrer");
    await expect(getComputedStyle(thumb).objectFit).toBe("cover");
    const change = canvas.getByRole("button", { name: "アイコンを変更" });
    const avatar = canvas.getByRole("button", { name: "著者画像を変更" });
    const row = required(change.closest(".field"), "icon row");
    const frame = required(
      row.querySelector(".notion-image-url-thumb"),
      "icon frame"
    );
    await expect(frame).toHaveAttribute("aria-hidden", "true");
    await expect(frame).toHaveAttribute("tabindex", "-1");
    const iconImage = required(frame.querySelector("img"), "icon thumbnail");
    await expect(iconImage).toHaveAttribute("referrerpolicy", "no-referrer");
    await waitFor(async () => {
      await expect(change).toHaveAccessibleDescription(
        "画像を表示しています。"
      );
      await expect(avatar).toHaveAccessibleDescription(
        "画像を表示しています。"
      );
    });
    const avatarImage = required(
      avatar.closest(".field")?.querySelector("img"),
      "avatar thumbnail"
    );
    await expect(
      [iconImage, avatarImage].map((image) => getComputedStyle(image).objectFit)
    ).toEqual(["contain", "contain"]);
    await expect(
      canvas.queryByRole("textbox", { name: "アイコン" })
    ).toBeNull();
    await tabTo(coverChangeButton(canvas));
    await expect(coverChangeButton(canvas)).toHaveFocus();
    await userEvent.tab();
    await expect(change).toHaveFocus();
    await expect(change.matches(":focus-visible")).toBe(true);
    await userEvent.keyboard("{Enter}");
    const icon = canvas.getByRole("textbox", { name: "アイコン" });
    await expect(icon).toHaveFocus();
    await expect(icon).toHaveValue(storyImages["site-icon"]);
    await expect(icon).toHaveAttribute("type", "url");
    await userEvent.clear(icon);
    await userEvent.type(icon, storyImages["author-avatar"]);
    await userEvent.keyboard("{Escape}");
    await expect(
      canvas.getByRole("button", { name: "アイコンを変更" })
    ).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    await expect(canvas.getByRole("textbox", { name: "アイコン" })).toHaveValue(
      storyImages["author-avatar"]
    );
    await userEvent.tab();
    await expect(
      canvas.getByRole("button", { name: "完了（アイコン）" })
    ).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    await expect(
      canvas.getByRole("button", { name: "アイコンを変更" })
    ).toHaveFocus();
    await userEvent.click(avatar);
    await expect(canvas.getByRole("textbox", { name: "著者画像" })).toHaveValue(
      storyImages["author-avatar"]
    );
    await expect(
      canvas
        .getByText("アイコン")
        .closest(".notion-field-label")
        ?.querySelector("svg.lucide-paperclip")
    ).toBeInTheDocument();
    await userEvent.click(
      canvas.getByRole("button", { name: "アイコンを変更" })
    );
    const iconDone = canvas.getByRole("button", { name: "完了（アイコン）" });
    const avatarDone = canvas.getByRole("button", { name: "完了（著者画像）" });
    await expect(iconDone).toHaveTextContent("完了");
    await expect(avatarDone).toHaveTextContent("完了");
    await userEvent.click(avatarDone);
    await expect(iconDone).toBeVisible();
    await userEvent.click(iconDone);
  },
};

async function expectClipFocusRing(
  control: HTMLElement,
  ring: HTMLElement = control
) {
  await expect(control).toHaveFocus();
  await expect(control.matches(":focus-visible")).toBe(true);
  const { outlineStyle, outlineWidth, outlineOffset } = getComputedStyle(ring);
  await expect(outlineStyle).toBe("solid");
  await expect(outlineWidth).toBe("2px");
  await expect(outlineOffset).toBe("2px");
  await expect(outlineContrast(ring)).toBeGreaterThanOrEqual(3);
}

export const ClipFieldFocus: Story = {
  args: storyArgs("success"),
  globals: { theme: "light" },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await selectForm(canvas);
    const gear = canvas.getByRole("button", { name: EDIT_THIS_FORM });
    await tabTo(gear);
    await expectClipFocusRing(gear);
    await userEvent.tab();
    await expectClipFocusRing(
      canvas.getByRole("textbox", { name: TITLE_COLUMN })
    );
  },
};

export const ClipFieldFocusDark: Story = {
  ...ClipFieldFocus,
  globals: { theme: "dark" },
};

export const ImageUrlFieldFocus: Story = {
  args: ImageSourceFields.args,
  globals: { theme: "light" },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await selectForm(canvas);
    const change = await canvas.findByRole("button", {
      name: "アイコンを変更",
    });
    await tabTo(change);
    await expectClipFocusRing(change);
    await userEvent.keyboard("{Enter}");
    const url = canvas.getByRole("textbox", { name: "アイコン" });
    await userEvent.tab();
    await expectClipFocusRing(
      canvas.getByRole("button", { name: "完了（アイコン）" })
    );
    await userEvent.tab({ shift: true });
    await expectClipFocusRing(url);
  },
};

export const ImageUrlFieldFocusDark: Story = {
  ...ImageUrlFieldFocus,
  globals: { theme: "dark" },
};

export const ImageSourceFieldLoadFailed: Story = {
  args: {
    ...ImageSourceFields.args,
    runtime: {
      ...createNotionStoryRuntime("success", imageSchema, imageForm),
      readNotionArticle: async () =>
        Result.succeed({
          images: { ...storyImages, "site-icon": STORY_BROKEN_IMAGE },
        }),
    },
  },
  globals: { theme: "dark" },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await selectForm(canvas);
    const change = canvas.getByRole("button", { name: "アイコンを変更" });
    const row = required(change.closest<HTMLElement>(".field"), "icon row");
    const failed = await within(row).findByText("表示不可");
    await expect(failed).toBeVisible();
    const file = within(row).getByText(NO_FILE_PREVIEW);
    await expect(file).toBeVisible();
    await expect(file).toHaveAttribute("title", STORY_BROKEN_IMAGE);
    const { offsetLeft, offsetTop } = change;
    await expect(change).toHaveAccessibleDescription(IMAGE_LOAD_FAILED);
    await userEvent.click(change);
    const input = canvas.getByRole("textbox", { name: "アイコン" });
    await expect(input).toHaveValue(STORY_BROKEN_IMAGE);
    await userEvent.clear(input);
    await userEvent.type(input, storyImages["site-icon"]);
    await userEvent.click(
      canvas.getByRole("button", { name: "完了（アイコン）" })
    );
    await waitFor(async () => {
      await expect(
        canvas.getByRole("button", { name: "アイコンを変更" })
      ).toHaveAccessibleDescription("画像を表示しています。");
    });
    await expect(within(row).queryByText(NO_FILE_PREVIEW)).toBeNull();
    const loadedChange = canvas.getByRole("button", { name: "アイコンを変更" });
    await expect(loadedChange.offsetLeft).toBe(offsetLeft);
    await expect(loadedChange.offsetTop).toBe(offsetTop);
  },
};

export const FileNamedCover: Story = {
  args: {
    ...ImageSourceFields.args,
    runtime: createNotionStoryRuntime(
      "success",
      {
        ...imageSchema,
        properties: imageSchema.properties.map((property) =>
          property.id === "icon" ? { ...property, name: "表紙" } : property
        ),
      },
      imageForm
    ),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await selectForm(canvas);
    const cover = canvas.getByRole("button", {
      name: "表紙を変更",
    });
    const file = canvas.getByRole("button", {
      name: "変更（表紙・ファイル欄）",
    });
    await expect(file).toHaveTextContent("変更");
    await userEvent.click(cover);
    await userEvent.click(file);
    await expect(
      canvas.getByRole("button", { name: "完了（表紙）" })
    ).toBeVisible();
    await expect(
      canvas.getByRole("button", {
        name: "完了（表紙・ファイル欄）",
      })
    ).toHaveTextContent("完了");
  },
};

export const FieldSettings: Story = {
  args: {
    navigate: fn(),
    notify: { error: fn(), info: fn(), success: fn() },
    runtime: createNotionStoryRuntime(
      "success",
      fieldSettingsSchema,
      fieldSettingsForm
    ),
    surface: "popup" as const,
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await selectForm(canvas);
    const labels = [
      ...canvasElement.querySelectorAll(".notion-fields label"),
    ].map((label) => label.textContent?.trim());
    await expect(labels).toEqual([
      TITLE_COLUMN,
      TITLE_LINK,
      "出典 *",
      "要約",
      "メモ",
    ]);
    await expect(
      canvas.queryByRole("textbox", { name: "社内メモ" })
    ).not.toBeInTheDocument();
    await expect(
      canvas.getByRole("button", { name: "さらに1件のフィールド" })
    ).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: SAVE_ARTICLES }));
    await expect(
      await canvas.findByText("必須のフィールドです。値を入力してください。")
    ).toBeVisible();
    await userEvent.type(
      canvas.getByRole("textbox", { name: "出典 *" }),
      "https://example.test/source"
    );
    await userEvent.click(canvas.getByRole("button", { name: SAVE_ARTICLES }));
    await expect(
      await canvas.findByRole("heading", { name: "Notion に保存しました" })
    ).toBeVisible();
  },
};

const choiceSchema: NotionDatabaseSchema = {
  ...schema,
  properties: [
    { id: "title", name: TITLE_COLUMN, type: "title" },
    {
      id: "tags",
      name: "Tags",
      options: Array.from({ length: 32 }, (_, index) => ({
        color: NOTION_OPTION_COLORS[index % NOTION_OPTION_COLORS.length],
        id: String(index + 1),
        name: `Tag ${index + 1}`,
      })),
      type: "multi_select",
    },
    {
      groups: [
        { id: "active", name: "In progress", option_ids: ["review", "draft"] },
        { id: "done", name: "Complete", option_ids: ["published"] },
      ],
      id: "status",
      name: "Status",
      options: [
        { color: "gray", id: "draft", name: "Draft" },
        { color: "blue", id: "review", name: "Review" },
        { color: "green", id: "published", name: "Published" },
        { color: "orange", id: "later", name: "Later" },
      ],
      type: "status",
    },
    { id: "pinned", name: "Pinned", type: "checkbox" },
  ],
};

const choiceForm: NotionForm = {
  ...form,
  fieldSources: [
    { propertyId: "tags", source: "none", type: "multi_select" },
    { propertyId: "status", source: "none", type: "status" },
    { propertyId: "pinned", source: "none", type: "checkbox" },
  ],
};

export const MultiSelectClipFocus: Story = {
  args: {
    ...storyArgs("success"),
    runtime: createNotionStoryRuntime("success", choiceSchema, choiceForm),
  },
  globals: { theme: "light" },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await selectForm(canvas);
    const title = canvas.getByRole("textbox", { name: TITLE_COLUMN });
    await tabTo(title);
    await expectClipFocusRing(title);
    const tags = canvas.getByRole("combobox", { name: "Tags" });
    await tabTo(tags);
    const frame = required(
      tags.closest<HTMLElement>(".mbu-choice-select-chips"),
      "multi-select frame"
    );
    await expectClipFocusRing(tags, frame);
  },
};

export const MultiSelectClipFocusDark: Story = {
  ...MultiSelectClipFocus,
  globals: { theme: "dark" },
};

export const SearchableTags: Story = {
  args: {
    ...storyArgs("success"),
    runtime: createNotionStoryRuntime("success", choiceSchema, choiceForm),
  },
  globals: { theme: "dark" },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const page = within(canvasElement.ownerDocument.body);
    await selectForm(canvas);
    const tags = canvas.getByRole("combobox", { name: "Tags" });
    await expect(page.queryByRole("listbox")).not.toBeInTheDocument();
    tags.focus();
    await userEvent.keyboard("{ArrowDown}");
    const list = await page.findByRole("listbox");
    await expect(list.scrollHeight).toBeGreaterThan(list.clientHeight);
    await userEvent.type(tags, "Tag 32");
    await userEvent.keyboard("{Enter}");
    const remove = canvas.getByRole("button", { name: "「Tag 32」を解除" });
    await expect(remove).toBeVisible();

    await userEvent.type(tags, "Tag 21");
    await userEvent.keyboard("{Enter}");
    await expect(
      canvas.getByRole("button", { name: "「Tag 21」を解除" })
    ).toBeVisible();
    await expect(remove).toBeVisible();
    const tagsRect = tags.getBoundingClientRect();
    const chipRect = remove.getBoundingClientRect();
    await expect(chipRect.bottom).toBeGreaterThan(tagsRect.top);
    await expect(chipRect.top).toBeLessThan(tagsRect.bottom);

    await userEvent.type(tags, "missing");
    await expect(await page.findByText("「missing」を追加")).toBeVisible();
    await userEvent.keyboard("{Escape}");
    await waitFor(() =>
      expect(page.queryByRole("listbox")).not.toBeInTheDocument()
    );
    await expect(tags).toHaveFocus();

    await userEvent.tab({ shift: true });
    await expect(
      canvas.getByRole("button", { name: "「Tag 21」を解除" })
    ).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    await expect(
      canvas.queryByRole("button", { name: "「Tag 21」を解除" })
    ).not.toBeInTheDocument();
    await expect(tags).toHaveFocus();
    await userEvent.click(remove);
    await expect(remove).not.toBeInTheDocument();
  },
};

export const OptionCreateConfirm: Story = {
  args: {
    ...storyArgs("success"),
    runtime: createNotionStoryRuntime("success", choiceSchema, choiceForm),
  },
  globals: { theme: "dark" },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await selectForm(canvas);
    const tags = canvas.getByRole("combobox", { name: "Tags" });
    await userEvent.type(tags, "新しいタグ");
    await userEvent.keyboard("{Enter}");
    await expect(
      await canvas.findByText(
        "「新しいタグ」を選択肢として Notion に追加します。"
      )
    ).toBeVisible();
    await waitFor(() =>
      expect(canvas.getByRole("button", { name: "追加する" })).toHaveFocus()
    );
    await expect(
      canvas.queryByRole("button", { name: "「新しいタグ」を解除" })
    ).not.toBeInTheDocument();
  },
};

export const OptionCreated: Story = {
  args: {
    ...storyArgs("success"),
    runtime: createNotionStoryRuntime("success", choiceSchema, choiceForm),
  },
  globals: { theme: "light" },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await selectForm(canvas);
    const tags = canvas.getByRole("combobox", { name: "Tags" });
    await userEvent.type(tags, "新しいタグ");
    await userEvent.keyboard("{Enter}");
    await userEvent.click(
      await canvas.findByRole("button", { name: "追加する" })
    );
    await expect(
      await canvas.findByRole("button", { name: "「新しいタグ」を解除" })
    ).toBeVisible();
    await expect(
      canvas.queryByRole("button", { name: "追加する" })
    ).not.toBeInTheDocument();
    await waitFor(() => expect(tags).toHaveFocus());
  },
};

export const OptionCreateFailed: Story = {
  args: {
    ...storyArgs("optionForbidden"),
    runtime: createNotionStoryRuntime(
      "optionForbidden",
      choiceSchema,
      choiceForm
    ),
  },
  globals: { theme: "light" },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await selectForm(canvas);
    const tags = canvas.getByRole("combobox", { name: "Tags" });
    await userEvent.type(tags, "新しいタグ");
    await userEvent.keyboard("{Enter}");
    await userEvent.click(
      await canvas.findByRole("button", { name: "追加する" })
    );
    await expect(
      await canvas.findByText(
        "Notion の権限と保存先の共有設定を確認してください。"
      )
    ).toBeVisible();
    await expect(
      canvas.getByRole("button", { name: "追加する" })
    ).toBeVisible();
    await expect(
      canvas.queryByRole("button", { name: "「新しいタグ」を解除" })
    ).not.toBeInTheDocument();
  },
};

export const GroupedStatus: Story = {
  args: {
    ...storyArgs("success"),
    runtime: createNotionStoryRuntime("success", choiceSchema, choiceForm),
  },
  globals: { theme: "light" },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const page = within(canvasElement.ownerDocument.body);
    await selectForm(canvas);
    const status = canvas.getByRole("combobox", { name: "Status" });

    await userEvent.click(status);
    const list = within(await page.findByRole("listbox"));
    const active = within(list.getByRole("group", { name: "In progress" }));
    await expect(
      active.getAllByRole("option").map((option) => option.textContent)
    ).toEqual(["Review", "Draft"]);
    await userEvent.click(active.getByRole("option", { name: "Draft" }));
    await expect(status).toHaveValue("Draft");
    await userEvent.click(status);
    const ungrouped = within(
      await page.findByRole("group", { name: "グループなし" })
    );
    await userEvent.click(ungrouped.getByRole("option", { name: "Later" }));
    await expect(status).toHaveValue("Later");
    await userEvent.click(
      canvas.getByRole("button", { name: "Status の選択を解除" })
    );
    await expect(status).toHaveValue("");
  },
};

export const FormList: Story = {
  args: storyArgs("success"),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      await canvas.findByRole("button", { name: CHOOSE_ARTICLES })
    ).toBeVisible();
  },
};

const READING_DESTINATION = {
  databaseId: "6f1e0a52-3c1d-4b5a-8d77-2f0f5f4c9a10",
  dataSourceId: "9c3b7d21-5e8a-4f6b-a1c4-7d2e0b8f3a55",
  label: "読書メモ",
};

const sharedBookmarkForm: NotionForm = {
  ...form,
  id: "2f6b1c3e-8a4d-4e0b-9c15-3a7d5e9f1b20",
};

const sharedWebpageForm: NotionForm = {
  ...form,
  clipAction: "webpage-content",
  defaults: [
    { propertyId: "summary", type: "rich_text", value: "要約" },
    { propertyId: "source", type: "rich_text", value: "出典" },
  ],
  fieldSources: ["notes", "summary", "source", "impression", "quote"].map(
    (propertyId) => ({
      propertyId,
      source: ["summary", "source"].includes(propertyId) ? "fixed" : "none",
      type: "rich_text",
    })
  ),
  id: "7d4a9e1b-2c6f-4b83-a5d0-1e8c3f7b9a64",
};

const readingForm: NotionForm = {
  ...form,
  databaseId: READING_DESTINATION.databaseId,
  dataSourceId: READING_DESTINATION.dataSourceId,
  id: "c1e5f8a3-6b2d-4a97-8e04-5d9b3c7a1f82",
};

const SHARED_BOOKMARK = /^「記事データベース · リンクのみ · .*」を選択$/u;
const SHARED_WEBPAGE = /^「記事データベース · Web ページ · .*」を選択$/u;
const CHOOSE_READING = /^「読書メモ · .*」を選択$/u;
const FIELD_COUNT = /フィールド/u;
const WEBPAGE_SUMMARY = /^Web ページ · /u;

export const SharedDestinationForms: Story = {
  args: {
    ...storyArgs("success"),
    runtime: createNotionStoryRuntime("success", manyFieldsSchema, form, {
      destinations: [
        {
          databaseId: schema.databaseId,
          dataSourceId: schema.dataSourceId,
          label: "記事データベース",
        },
        READING_DESTINATION,
      ],
      forms: [sharedBookmarkForm, sharedWebpageForm, readingForm],
    }),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const bookmark = await canvas.findByRole("button", {
      name: SHARED_BOOKMARK,
    });
    const webpage = canvas.getByRole("button", { name: SHARED_WEBPAGE });
    const reading = canvas.getByRole("button", { name: CHOOSE_READING });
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
    await expect(reading).not.toHaveAttribute("aria-describedby");
    const readingRow = reading.closest(".notion-form-row");
    if (!(readingRow instanceof HTMLElement)) {
      throw new Error("Reading form row is missing");
    }
    await expect(within(readingRow).queryByText(FIELD_COUNT)).toBeNull();
  },
};

export const SavedPage: Story = {
  args: storyArgs("success"),
  globals: { theme: "dark" },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await selectForm(canvas);
    await userEvent.click(canvas.getByRole("button", { name: SAVE_ARTICLES }));
    await expect(
      await canvas.findByRole("heading", { name: "Notion に保存しました" })
    ).toBeVisible();
  },
};

const SAVE_UNKNOWN =
  "保存結果は不明です。再度保存する前に Notion で確認してください。";
const OVERWRITE_UNKNOWN =
  "上書き結果は不明です。既存ページを開いて確認してください。";
const REFUSAL_LEAD = "今回は再送できませんでした。";
const RESEND_AFTER_CHECK = "未作成を確認して再送";
const OUTCOME_ACTIONS =
  /^(Notion で保存先を確認|保存済みとして戻る|未作成を確認して再送)$/u;
const UNBROKEN_DESTINATION = "UnbrokenDestinationName".repeat(5);

export const UnknownOutcome: Story = {
  args: {
    ...storyArgs("unknown"),
    runtime: createNotionStoryRuntime("unknown", schema, form, {
      destinationLabel: UNBROKEN_DESTINATION,
    }),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const restoreWidth = setNarrowOutcomeWidth(canvasElement.ownerDocument);
    try {
      await userEvent.click(
        await canvas.findByRole("button", { name: CHOOSE_ANY })
      );
      const title = "UnbrokenArticleTitle".repeat(6);
      const titleInput = await canvas.findByRole("textbox", {
        name: TITLE_COLUMN,
      });
      await userEvent.clear(titleInput);
      await userEvent.click(titleInput);
      await userEvent.paste(title);
      await userEvent.click(
        canvas.getByRole("button", { name: SAVE_ARTICLES })
      );
      const alert = await canvas.findByRole("alert");
      const warning = within(alert).getByText(SAVE_UNKNOWN);
      await expect(warning).toBeVisible();
      const destination = canvas.getByText(`保存先 ${UNBROKEN_DESTINATION}`);
      const article = canvas.getByText(`記事タイトル ${title}`);
      const instructions = canvas.getByText(
        "Notion で保存先を検索し、この記事があるか確認してください。"
      );
      const rightEdges = [alert, destination, article, instructions].flatMap(
        (element) => {
          const range = element.ownerDocument.createRange();
          range.selectNodeContents(element);
          return [
            element.getBoundingClientRect().right,
            range.getBoundingClientRect().right,
          ];
        }
      );
      await expect(Math.max(...rightEdges)).toBeLessThanOrEqual(NARROW_WIDTH);
      await expect(textLineCount(warning)).toBeLessThanOrEqual(2);
      await expect(destination).toHaveFocus();
      await expect(instructions).toBeVisible();
      await expect(
        canvas.getByText(
          "別タブで確認するとポップアップが閉じます。二重保存を避けるため、記事がない場合だけ元の記事から保存し直してください。"
        )
      ).toBeVisible();
      await expect(canvas.queryByRole("button", { name: RESEND })).toBeNull();
    } finally {
      restoreWidth();
    }
  },
};

const refusedSaveSequence = {
  errors: [
    { kind: "unknown-outcome" },
    { kind: "overloaded", status: 529 },
  ] satisfies NotionError[],
  sent: 0,
};

export const UnknownOutcomeResendRefused: Story = {
  args: {
    ...storyArgs("success"),
    runtime: createNotionStoryRuntime(
      "success",
      { ...schema, databaseUrl: "https://www.notion.so/story-database" },
      form,
      { createSequence: refusedSaveSequence }
    ),
    surface: "options",
  },
  beforeEach: () => {
    refusedSaveSequence.sent = 0;
  },
  globals: { theme: "dark" },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await selectForm(canvas);
    await userEvent.click(canvas.getByRole("button", { name: SAVE_ARTICLES }));
    const alert = await canvas.findByRole("alert");
    await expect(alert.textContent).toBe(SAVE_UNKNOWN);
    await expect(canvas.getByText("保存先 記事データベース")).toHaveFocus();
    const instructions = canvas.getByText(
      "見つかったら「保存済みとして戻る」を選んでください。重複防止のため、なければ再送できます。"
    );
    await expect(instructions).toBeVisible();
    const actions = canvas.getAllByRole("button", {
      name: OUTCOME_ACTIONS,
    });
    await expect(actions.map((button) => button.textContent)).toEqual([
      "Notion で保存先を確認",
      "保存済みとして戻る",
      RESEND_AFTER_CHECK,
    ]);
    const resend = canvas.getByRole("button", { name: RESEND_AFTER_CHECK });
    const restoreWidth = setNarrowOutcomeWidth(canvasElement.ownerDocument);
    try {
      await expect(textLineCount(instructions)).toBeLessThanOrEqual(2);
      await userEvent.click(resend);
      const reason = await within(alert).findByText(
        "Notion が混み合っています。"
      );
      const lead = within(alert).getByText(REFUSAL_LEAD);
      await expect(reason).toBeVisible();
      await expect(lead).toBeVisible();
      await expect(textLineCount(lead, reason)).toBeLessThanOrEqual(2);
    } finally {
      restoreWidth();
    }
    await expect(within(alert).getByText(SAVE_UNKNOWN)).toBeVisible();
    await expect(canvas.getAllByRole("alert")).toEqual([alert]);
    await expect(within(alert).queryByRole("status")).toBeNull();
    await expect(resend).toBeEnabled();
  },
};

const detectingSchema: NotionDatabaseSchema = {
  ...schema,
  databaseUrl: "https://www.notion.so/story-database",
  properties: [
    ...schema.properties,
    { id: "source", name: "出典", type: "url" },
  ],
};

const detectingForm: NotionForm = {
  ...form,
  detectExistingPages: true,
  urlPropertyId: "source",
};

const existingPage = {
  pageId: "5d2c8f0e-4f4b-4c0f-9a53-1c0f6f1f3a11",
  title: "保存済みの記事",
  url: "https://www.notion.so/story-existing-page",
};

function detectionArgs(
  existingPages: NotionExistingPages,
  scenario: Scenario = "success",
  extras: StoryExtras = {}
) {
  return {
    ...storyArgs(scenario),
    runtime: createNotionStoryRuntime(
      scenario,
      detectingSchema,
      detectingForm,
      {
        ...extras,
        existingPages,
      }
    ),
  };
}

async function saveDetectingClip(
  canvas: ReturnType<typeof within>
): Promise<void> {
  await selectForm(canvas);
  await userEvent.click(canvas.getByRole("button", { name: SAVE_ARTICLES }));
}

const OTHER_MATCHES =
  "ほかに一致するページがあります。上書きするのは、最後に編集した 1 件です。";
const LONG_EXISTING_TITLE =
  "とても長いタイトルの保存済み記事が折り返されても操作ボタンと重ならないことを確かめる";
const OVERWRITE_PROMPT = "重複しています。上書きしますか？";
const OVERWRITE = "上書きする";
const OPEN_EXISTING_PAGE = "既存ページを開く";
const BACK_TO_INPUT = "入力に戻る";
const singleMatch: NotionExistingPages = {
  existing: [existingPage],
  more: false,
};
const overwriteRequests: RequestLog = fn();

function overwrites(requests: RequestLog) {
  return requests.mock.calls.flatMap(([request]) =>
    request.action === "notionOverwritePage" ? [request] : []
  );
}

export const ExistingPageFound: Story = {
  args: detectionArgs(singleMatch),
  globals: { theme: "light" },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await saveDetectingClip(canvas);
    const notice = await canvas.findByText(OVERWRITE_PROMPT);
    await expect(notice).toHaveFocus();
    await expect(getComputedStyle(notice).outlineStyle).toBe("none");
    const title = canvas.getByText(existingPage.title);
    await expect(title).toBeVisible();
    await expect(title).toHaveAttribute(
      "title",
      `${existingPage.title}\n${existingPage.url}`
    );
    await expect(canvas.queryByText(existingPage.url)).toBeNull();
    await expect(canvasElement.textContent).not.toContain(STORY_TAB_URL);
    await expect(canvasElement.textContent).not.toContain(
      "まだ保存していません"
    );
    await expect(canvas.queryByRole("radiogroup", { name: "内容" })).toBeNull();
    await expect(
      canvas.queryByRole("button", { name: "新規に保存" })
    ).toBeNull();
    await expect(canvas.queryByText(OTHER_MATCHES)).toBeNull();
    const overwrite = canvas.getByRole("button", { name: OVERWRITE });
    const open = canvas.getByRole("button", { name: "既存ページを開く" });
    await expect(overwrite).toHaveClass("btn-primary");
    await expect(open).toHaveClass("btn-outline");
    await expect(
      canvas
        .getAllByRole("button")
        .filter((button) => button === overwrite || button === open)
    ).toEqual([overwrite, open]);
    await expect(args.runtime.openUrl).not.toHaveBeenCalled();
    await userEvent.click(open);
    await expect(args.runtime.openUrl).toHaveBeenCalledWith(existingPage.url);
  },
};

async function expectBackToEditor(canvas: ReturnType<typeof within>) {
  await expect(
    await canvas.findByRole("heading", { name: "記事データベース" })
  ).toHaveFocus();
  await expect(canvas.getByRole("textbox", { name: TITLE_COLUMN })).toHaveValue(
    "残す入力"
  );
  await expect(canvas.queryByText(OVERWRITE_PROMPT)).toBeNull();
}

async function typeKeptTitle(canvas: ReturnType<typeof within>) {
  await selectForm(canvas);
  const title = canvas.getByRole("textbox", { name: TITLE_COLUMN });
  await userEvent.clear(title);
  await userEvent.type(title, "残す入力");
  await userEvent.click(canvas.getByRole("button", { name: SAVE_ARTICLES }));
}

export const ExistingPageBackWithClose: Story = {
  args: detectionArgs(singleMatch),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await typeKeptTitle(canvas);
    const close = await canvas.findByRole("button", { name: BACK_TO_INPUT });
    await expect(close).toHaveClass("btn-ghost");
    await userEvent.click(close);
    await expectBackToEditor(canvas);
  },
};

export const ExistingPageBackWithEscape: Story = {
  args: detectionArgs(singleMatch),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await typeKeptTitle(canvas);
    await canvas.findByText(OVERWRITE_PROMPT);
    await userEvent.keyboard("{Escape}");
    await expectBackToEditor(canvas);
  },
};

export const ExistingPageCloseByKeyboard: Story = {
  args: detectionArgs(singleMatch),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await typeKeptTitle(canvas);
    await expect(await canvas.findByText(OVERWRITE_PROMPT)).toHaveFocus();
    await userEvent.tab();
    await expect(
      canvas.getByRole("button", { name: BACK_TO_INPUT })
    ).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    await expectBackToEditor(canvas);
  },
};

const TOOLTIP_VIEWPORT_MARGIN = 8;

export const ExistingPageCloseTooltipInViewport: Story = {
  args: detectionArgs(singleMatch),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const { body, documentElement } = canvasElement.ownerDocument;
    const surface =
      canvasElement.ownerDocument.querySelector<HTMLElement>(".mbu-surface");
    const narrowed = [body, surface].filter(
      (element): element is HTMLElement => element !== null
    );
    const original = narrowed.map((element) => element.style.cssText);
    const viewportWidth = documentElement.clientWidth;
    for (const element of narrowed) {
      element.style.boxSizing = "border-box";
      element.style.minWidth = "0";
      element.style.width = `${viewportWidth}px`;
    }
    if (surface) {
      surface.style.padding = "0";
    }
    try {
      await typeKeptTitle(canvas);
      await expect(await canvas.findByText(OVERWRITE_PROMPT)).toHaveFocus();
      await userEvent.tab();
      const tooltip = await within(body).findByText(BACK_TO_INPUT, {
        selector: ".mbu-tooltip",
      });

      await waitFor(() => {
        const { left, right } = tooltip.getBoundingClientRect();
        expect(left).toBeGreaterThanOrEqual(TOOLTIP_VIEWPORT_MARGIN);
        expect(right).toBeLessThanOrEqual(
          documentElement.clientWidth - TOOLTIP_VIEWPORT_MARGIN
        );
      });
      await expect(documentElement.scrollWidth).toBeLessThanOrEqual(
        documentElement.clientWidth
      );
    } finally {
      narrowed.forEach((element, index) => {
        element.style.cssText = original[index] ?? "";
      });
    }
  },
};

export const ExistingPagesManyDark: Story = {
  args: detectionArgs({
    existing: [
      {
        ...existingPage,
        title: LONG_EXISTING_TITLE,
        url: "https://www.notion.so/workspace/a-very-long-existing-page-slug-that-has-to-wrap-inside-the-popup-0ea6f42eb94240dc839207b79563c2b0",
      },
      {
        pageId: "9b6d3a52-0b1d-4f6e-8d7c-2a1e5c4b7f22",
        title: "",
        url: "https://www.notion.so/story-existing-untitled",
      },
      {
        pageId: "3c1f7d84-6a2e-4b9d-8f05-7e2a9c4d1b33",
        title: "三件目の記事",
        url: "https://www.notion.so/story-existing-third",
      },
    ],
    more: true,
  }),
  globals: { theme: "dark" },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await saveDetectingClip(canvas);
    await expect(
      await canvas.findByRole("button", { name: "既存ページを開く" })
    ).toBeVisible();
    await expect(canvas.getByText(LONG_EXISTING_TITLE)).toBeVisible();
    await expect(canvas.queryByText("三件目の記事")).toBeNull();
    await expect(canvas.queryByText("無題")).toBeNull();
    await expect(canvas.getByText(OTHER_MATCHES)).toBeVisible();
    const destinationLink = canvas.getByRole("button", {
      name: "Notion の保存先を開く",
    });
    const question = required(
      canvasElement.querySelector<HTMLElement>(
        ".notion-existing-header > .notion-outcome-context"
      ),
      "duplicate question"
    );
    await expect(
      Math.abs(textLeft(destinationLink) - textLeft(question))
    ).toBeLessThan(0.5);
    const destinationName = required(
      canvasElement.querySelector<HTMLElement>(
        ".notion-clip-heading .pane-title"
      ),
      "destination name"
    );
    const questionStyle = getComputedStyle(question);
    const nameStyle = getComputedStyle(destinationName);
    await expect(
      Number.parseFloat(questionStyle.fontSize)
    ).toBeGreaterThanOrEqual(Number.parseFloat(nameStyle.fontSize));
    await expect(questionStyle.fontWeight).toBe(nameStyle.fontWeight);
    await expect(questionStyle.getPropertyValue("text-wrap")).toBe("balance");
    await expect(Number.parseFloat(questionStyle.fontSize)).toBeGreaterThan(
      Number.parseFloat(
        getComputedStyle(
          required(
            canvasElement.querySelector<HTMLElement>(".notion-existing-title"),
            "existing title"
          )
        ).fontSize
      )
    );
    await tabTo(destinationLink);
    await expect(destinationLink.matches(":focus-visible")).toBe(true);
    await expect(
      Number.parseFloat(getComputedStyle(destinationLink).outlineWidth)
    ).toBeGreaterThan(0);
    await expect(focusRingLeft(destinationLink)).toBeGreaterThanOrEqual(
      clipLeft(destinationLink)
    );
    await userEvent.click(destinationLink);
    await expect(args.runtime.openUrl).toHaveBeenCalledWith(
      detectingSchema.databaseUrl
    );
    await expect(canvasElement.scrollWidth).toBeLessThanOrEqual(
      canvasElement.clientWidth
    );
    await expect(canvasElement.ownerDocument.documentElement).toHaveAttribute(
      "data-theme",
      "dark"
    );
  },
};

export const ExistingPageOverwrite: Story = {
  args: detectionArgs(singleMatch, "success", {
    onRequest: overwriteRequests,
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await saveDetectingClip(canvas);
    await userEvent.click(
      await canvas.findByRole("button", { name: OVERWRITE })
    );
    await expect(
      await canvas.findByRole("heading", { name: "上書きしました" })
    ).toHaveFocus();
    await expect(canvasElement.textContent).not.toContain("本文はそのまま");
    const [request] = overwrites(overwriteRequests);
    await expect(request).toMatchObject({
      action: "notionOverwritePage",
      pageId: existingPage.pageId,
      url: STORY_TAB_URL,
    });
  },
};

export const ExistingPageOverwriteKeepsBody: Story = {
  args: {
    ...storyArgs("success"),
    runtime: {
      ...createNotionStoryRuntime(
        "success",
        detectingSchema,
        {
          ...detectingForm,
          clipAction: "webpage-content",
          content: { imageSource: "main-image" },
        },
        {
          existingPages: singleMatch,
          readContent: async () => Result.succeed(storyBody),
        }
      ),
      readNotionArticle: async () => Result.succeed({ images: storyImages }),
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await selectForm(canvas);
    await bodyRead(canvas);
    await userEvent.click(canvas.getByRole("button", { name: SAVE_ARTICLES }));
    await expect(
      await canvas.findByText("重複しています。本文を残して上書きしますか？")
    ).toHaveFocus();
    await userEvent.click(
      await canvas.findByRole("button", { name: OVERWRITE })
    );
    await expect(
      await canvas.findByRole("heading", {
        name: "上書きしました（本文はそのまま）",
      })
    ).toHaveFocus();
  },
};

export const ExistingPageOverwriting: Story = {
  args: detectionArgs({ existing: [existingPage], more: true }, "success", {
    onRequest: overwriteRequests,
    overwritePending: true,
  }),
  globals: { theme: "dark" },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await saveDetectingClip(canvas);
    const busy = await canvas.findByRole("button", { name: OVERWRITE });
    const widthBefore = busy.getBoundingClientRect().width;
    await userEvent.click(busy);
    await expect(busy).toHaveAttribute("aria-disabled", "true");
    await expect(await canvas.findByRole("status")).toHaveTextContent(
      "上書き中"
    );
    await expect(canvasElement.textContent?.split("上書き中")).toHaveLength(2);
    await expect(busy.getBoundingClientRect().width).toBe(widthBefore);
    await expect(
      canvas.getByRole("button", { name: BACK_TO_INPUT })
    ).toBeDisabled();
    const open = canvas.getByRole("button", { name: "既存ページを開く" });
    const destination = canvas.getByRole("button", {
      name: "Notion の保存先を開く",
    });
    await expect(open).toBeDisabled();
    await expect(destination).toBeDisabled();
    await userEvent.click(open);
    await userEvent.click(destination);
    await expect(args.runtime.openUrl).not.toHaveBeenCalled();
    const before = overwrites(overwriteRequests).length;
    await userEvent.click(busy);
    await userEvent.keyboard("{Escape}");
    await expect(busy).toHaveFocus();
    await expect(overwrites(overwriteRequests)).toHaveLength(before);
    await expect(canvas.getByText(OVERWRITE_PROMPT)).toBeVisible();
  },
};

const storageListeners: ((
  changes: Record<string, unknown>,
  area: string
) => void)[] = [];

const stubbedStorage = {
  storage: {
    onChanged: {
      addListener: (listener: (typeof storageListeners)[number]) => {
        storageListeners.push(listener);
      },
      removeListener: (listener: (typeof storageListeners)[number]) => {
        const index = storageListeners.indexOf(listener);
        if (index >= 0) {
          storageListeners.splice(index, 1);
        }
      },
    },
  },
};

const blockedForms: NotionForm[] = [detectingForm];

function blockedArgs() {
  const { runtime, ...rest } = detectionArgs(singleMatch, "success", {
    forms: blockedForms,
  });
  return { ...rest, runtime: { ...runtime, isExtensionPage: true } };
}

function stubChromeStorage() {
  blockedForms.splice(0, blockedForms.length, detectingForm);
  Object.defineProperty(globalThis, "chrome", {
    configurable: true,
    value: stubbedStorage,
  });
  return () => {
    Reflect.deleteProperty(globalThis, "chrome");
  };
}

function changeForm() {
  const latest = { ...detectingForm, revision: 2 };
  blockedForms.splice(0, blockedForms.length, latest);
  for (const listener of storageListeners) {
    listener({ notionForms: { newValue: [latest] } }, "local");
  }
}

async function overwriteBlockedByFormChange(canvas: ReturnType<typeof within>) {
  await saveDetectingClip(canvas);
  await canvas.findByText(OVERWRITE_PROMPT);
  changeForm();
  await expect(
    await canvas.findByText(
      "フォームが変更されました。再読み込みしてください。"
    )
  ).toBeVisible();
  await expect(canvas.getByRole("button", { name: OVERWRITE })).toHaveAttribute(
    "aria-disabled",
    "true"
  );
  await expect(
    canvas.getByRole("button", { name: "フォームを再読み込み" })
  ).toBeVisible();
  await expect(canvas.getByText(existingPage.title)).toBeVisible();
}

export const ExistingPageOverwriteBlocked: Story = {
  args: blockedArgs(),
  beforeEach: stubChromeStorage,
  globals: { theme: "light" },
  play: ({ canvasElement }) =>
    overwriteBlockedByFormChange(within(canvasElement)),
};

export const ExistingPageOverwriteBlockedDark: Story = {
  args: blockedArgs(),
  beforeEach: stubChromeStorage,
  globals: { theme: "dark" },
  play: ({ canvasElement }) =>
    overwriteBlockedByFormChange(within(canvasElement)),
};

const overwriteFailures: {
  error: NotionError;
  message: string;
  story: string;
}[] = [
  {
    error: { kind: "update-forbidden", status: 403 },
    message:
      "上書きには、Notion の連携に「コンテンツを更新」の権限が要ります。",
    story: "UpdateForbidden",
  },
  {
    error: { kind: "unknown-outcome" },
    message: OVERWRITE_UNKNOWN,
    story: "UnknownOutcome",
  },
  {
    error: { kind: "conflict", status: 409 },
    message: "変更が競合しました。再読み込みしてからお試しください。",
    story: "Conflict",
  },
];

async function overwriteFails(
  canvas: ReturnType<typeof within>,
  message: string
) {
  await saveDetectingClip(canvas);
  await userEvent.click(await canvas.findByRole("button", { name: OVERWRITE }));
  const alert = await canvas.findByRole("alert");
  await expect(alert).toHaveTextContent(message);
  await expect(canvas.getByText(OVERWRITE_PROMPT)).toBeVisible();
  await expect(canvas.getByText(existingPage.title)).toBeVisible();
  return alert;
}

export const ExistingPageUpdateForbidden: Story = {
  args: detectionArgs(singleMatch, "success", {
    overwriteError: overwriteFailures[0].error,
  }),
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await overwriteFails(canvas, overwriteFailures[0].message);
    await expect(canvas.getByRole("button", { name: OVERWRITE })).toHaveFocus();
    await userEvent.click(canvas.getByRole("button", { name: "設定を開く" }));
    await expect(args.navigate).toHaveBeenCalledWith("pane-notion", {
      focus: "notion-token",
      surface: "options",
    });
  },
};

const unknownOverwriteRequests: RequestLog = fn();

export const ExistingPageOverwriteUnknownOutcome: Story = {
  args: detectionArgs(singleMatch, "success", {
    onRequest: unknownOverwriteRequests,
    overwriteError: overwriteFailures[1].error,
  }),
  beforeEach: () => {
    unknownOverwriteRequests.mockClear();
  },
  globals: { theme: "dark" },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const focusedAfterWarning: EventTarget[] = [];
    const recordFocus = (event: FocusEvent) => {
      if (event.target && canvas.queryByText(OVERWRITE_UNKNOWN)) {
        focusedAfterWarning.push(event.target);
      }
    };
    canvasElement.addEventListener("focusin", recordFocus);
    try {
      await overwriteFails(canvas, OVERWRITE_UNKNOWN);
    } finally {
      canvasElement.removeEventListener("focusin", recordFocus);
    }
    const alert = canvas.getByRole("alert");
    const open = canvas.getByRole("button", { name: OPEN_EXISTING_PAGE });
    const overwrite = canvas.getByRole("button", { name: OVERWRITE });
    await expect(alert.compareDocumentPosition(open)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING
    );
    await expect(open.compareDocumentPosition(overwrite)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING
    );
    await expect(open).toBeEnabled();
    await expect(open).toHaveClass("btn-primary");
    await expect(overwrite).toHaveClass("btn-outline");
    await expect(overwrite).not.toHaveClass("btn-primary");
    await expect(open).toHaveFocus();
    await expect(focusedAfterWarning).toEqual([open]);
    await expect(canvasElement.textContent).not.toContain(
      "保存結果は不明です。"
    );
    await expect(args.runtime.openUrl).not.toHaveBeenCalled();
    await userEvent.keyboard("{Enter}");
    await expect(args.runtime.openUrl).toHaveBeenCalledWith(existingPage.url);
    await expect(overwrites(unknownOverwriteRequests)).toHaveLength(1);
    await userEvent.tab();
    await expectClipFocusRing(overwrite);
    await userEvent.tab({ shift: true });
    await expectClipFocusRing(open);
  },
};

export const ExistingPageOverwriteUnknownOutcomeLight: Story = {
  ...ExistingPageOverwriteUnknownOutcome,
  globals: { theme: "light" },
};

const refusedResendSequence = {
  errors: [
    { kind: "unknown-outcome" },
    { kind: "rate-limited", status: 429 },
  ] satisfies NotionError[],
  sent: 0,
};

const RATE_LIMITED_NOTICE = "Notion の利用上限に達しました。";
const NARROW_WIDTH = 350;
const WORKSPACE_LIMIT_NOTICE =
  "ワークスペース全体で利用上限に達しました。各連携の利用分は合算されます。";

function setNarrowOutcomeWidth(document: Document): () => void {
  const surface = document.querySelector<HTMLElement>(".mbu-surface");
  const narrowed = surface ? [document.body, surface] : [document.body];
  const original = narrowed.map((element) => element.style.cssText);
  for (const element of narrowed) {
    element.style.boxSizing = "border-box";
    element.style.minWidth = "0";
    element.style.width = `${NARROW_WIDTH}px`;
  }
  return () => {
    narrowed.forEach((element, index) => {
      element.style.cssText = original[index] ?? "";
    });
  };
}

function textLineCount(...elements: HTMLElement[]): number {
  const tops = elements.flatMap((element) => {
    const range = element.ownerDocument.createRange();
    range.selectNodeContents(element);
    return Array.from(range.getClientRects(), (rect) => rect.top);
  });
  return new Set(tops).size;
}

const narrowRefusalSequence = {
  errors: [
    { kind: "unknown-outcome" },
    {
      kind: "rate-limited",
      rateLimitReason: "public_api_space_request_rate_limit",
      retryAt: new Date(Date.now() + 3_600_000).toISOString(),
      status: 429,
    },
  ] satisfies NotionError[],
  sent: 0,
};

export const ExistingPageOverwriteResendRefused: Story = {
  args: detectionArgs(singleMatch, "success", {
    overwriteSequence: refusedResendSequence,
  }),
  beforeEach: () => {
    refusedResendSequence.sent = 0;
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await overwriteFails(canvas, OVERWRITE_UNKNOWN);
    await userEvent.click(canvas.getByRole("button", { name: OVERWRITE }));
    await expect(await canvas.findByText(RATE_LIMITED_NOTICE)).toBeVisible();
    await expect(canvas.getByText(OVERWRITE_UNKNOWN)).toBeVisible();
    await expect(canvas.getByText(REFUSAL_LEAD)).toBeVisible();
    const alerts = canvas.getAllByRole("alert");
    await expect(alerts).toHaveLength(1);
    await expect(alerts[0]).toHaveTextContent(OVERWRITE_UNKNOWN);
    await expect(alerts[0]).toHaveTextContent(RATE_LIMITED_NOTICE);
    await expect(canvas.queryByRole("button", { name: "再試行" })).toBeNull();
    const overwrite = canvas.getByRole("button", { name: OVERWRITE });
    const open = canvas.getByRole("button", { name: OPEN_EXISTING_PAGE });
    await expect(overwrite).toHaveAttribute("aria-disabled", "false");
    await expect(overwrite).toHaveClass("btn-primary");
    await expect(overwrite).toHaveFocus();
    await expect(overwrite.compareDocumentPosition(open)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING
    );
    await expect(open.compareDocumentPosition(alerts[0])).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING
    );
  },
};

export const ExistingPageOverwriteResendRefusedNarrow: Story = {
  args: detectionArgs(singleMatch, "success", {
    overwriteSequence: narrowRefusalSequence,
  }),
  beforeEach: () => {
    narrowRefusalSequence.sent = 0;
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const { documentElement } = canvasElement.ownerDocument;
    const restoreWidth = setNarrowOutcomeWidth(canvasElement.ownerDocument);
    try {
      await overwriteFails(canvas, OVERWRITE_UNKNOWN);
      await userEvent.click(canvas.getByRole("button", { name: OVERWRITE }));
      const reason = await canvas.findByText(WORKSPACE_LIMIT_NOTICE);
      await expect(reason).toBeVisible();
      const alert = canvas.getByRole("alert");
      const notice = within(alert);
      const warning = notice.getByText(OVERWRITE_UNKNOWN);
      const lead = notice.getByText(REFUSAL_LEAD);
      await expect(
        textLineCount(warning),
        "unknown outcome"
      ).toBeLessThanOrEqual(2);
      await expect(
        textLineCount(lead, reason),
        `resend refusal at ${lead.parentElement?.clientWidth}px`
      ).toBeLessThanOrEqual(3);
      await expect(alert.scrollWidth).toBeLessThanOrEqual(alert.clientWidth);
      await expect(documentElement.scrollWidth).toBeLessThanOrEqual(
        documentElement.clientWidth
      );
    } finally {
      restoreWidth();
    }
  },
};

export const ExistingPageOverwriteResendRefusedDark: Story = {
  ...ExistingPageOverwriteResendRefused,
  globals: { theme: "dark" },
};

export const ExistingPageOverwriteConflict: Story = {
  args: detectionArgs(singleMatch, "success", {
    overwriteError: overwriteFailures[2].error,
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await overwriteFails(canvas, overwriteFailures[2].message);
    await expect(canvas.getByRole("button", { name: OVERWRITE })).toHaveFocus();
    await expect(
      canvas.getByRole("button", { name: "フォームを再読み込み" })
    ).toBeVisible();
    await expect(canvas.queryByRole("button", { name: "再試行" })).toBeNull();
    await expect(
      canvas.getByRole("button", { name: OVERWRITE })
    ).toHaveAttribute("aria-disabled", "false");
  },
};

async function overwriteVanishes(canvas: ReturnType<typeof within>) {
  await typeKeptTitle(canvas);
  await userEvent.click(await canvas.findByRole("button", { name: OVERWRITE }));
  await expect(await canvas.findByRole("alert")).toHaveTextContent(
    "既存ページが見つかりません。もう一度保存してください。"
  );
  await expect(canvas.queryByText(OVERWRITE_PROMPT)).toBeNull();
  await expect(canvas.getByRole("textbox", { name: TITLE_COLUMN })).toHaveValue(
    "残す入力"
  );
  await expect(
    await canvas.findByRole("heading", { name: "記事データベース" })
  ).toHaveFocus();
}

export const ExistingPageOverwritePageNotFound: Story = {
  args: detectionArgs(singleMatch, "success", {
    overwriteError: { kind: "page-not-found", status: 404 },
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await overwriteVanishes(canvas);
    await userEvent.click(canvas.getByRole("button", { name: SAVE_ARTICLES }));
    await expect(await canvas.findByText(OVERWRITE_PROMPT)).toBeVisible();
  },
};

export const ExistingPageOverwritePageNotFoundEditor: Story = {
  args: detectionArgs(singleMatch, "success", {
    overwriteError: { kind: "page-not-found", status: 404 },
  }),
  play: ({ canvasElement }) => overwriteVanishes(within(canvasElement)),
};

export const ExistingPageLookupFailed: Story = {
  args: {
    ...storyArgs("lookupFailed"),
    runtime: createNotionStoryRuntime(
      "lookupFailed",
      detectingSchema,
      detectingForm
    ),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await selectForm(canvas);
    const title = canvas.getByRole("textbox", { name: TITLE_COLUMN });
    await userEvent.clear(title);
    await userEvent.type(title, "残る入力");
    await userEvent.click(canvas.getByRole("button", { name: SAVE_ARTICLES }));
    const alert = await canvas.findByRole("alert");
    await expect(alert).toHaveTextContent("Notion に接続できませんでした。");
    await expect(alert).toHaveTextContent(
      "既存ページを確認できなかったため、保存していません。もう一度保存すると確認し直します。"
    );
    await expect(title).toHaveValue("残る入力");
    await expect(
      canvas.getByRole("button", { name: SAVE_ARTICLES })
    ).toHaveFocus();
  },
};

type RequestLog = Mock<(request: NotionRequest) => void>;

const readyRequests: RequestLog = fn();
const emptyRequests: RequestLog = fn();
const switchRequests: RequestLog = fn();
const enterOnRadioRequests: RequestLog = fn();
const switchRead = fn<PopupRuntime["readNotionArticleContent"]>(async () =>
  Result.succeed(storyBody)
);

async function bodyRead(canvas: ReturnType<typeof within>): Promise<void> {
  const save = canvas.getByRole("button", { name: SAVE_ARTICLES });
  await waitFor(() => expect(save).toHaveAttribute("aria-disabled", "false"));
  await expect(await canvas.findByText(BODY_LOADED)).toBeInTheDocument();
}

function createdPages(requests: RequestLog) {
  return requests.mock.calls.flatMap(([request]) =>
    request.action === "notionCreatePage" ? [request] : []
  );
}

export const ReselectEditedClip: Story = {
  args: {
    ...storyArgs("success"),
    runtime: webpageRuntime(webpageForm, {
      readContent: async () => Result.fail("tab-changed"),
    }),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await selectForm(canvas);
    const title = canvas.getByRole("textbox", { name: TITLE_COLUMN });
    await userEvent.clear(title);
    await userEvent.type(title, "編集中のタイトル");
    const reselect = await canvas.findByRole("button", {
      name: "対象を選び直す",
    });
    await userEvent.click(reselect);
    const dialog = await within(canvasElement.ownerDocument.body).findByRole(
      "dialog",
      { name: "未保存の変更を破棄しますか？" }
    );
    const cancel = within(dialog).getByRole("button", {
      name: "操作を取り消す",
    });
    await expect(cancel).toHaveClass("btn-outline");
    await expect(cancel).toHaveFocus();
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(reselect).toHaveFocus());
    await expect(title).toHaveValue("編集中のタイトル");
  },
};

export const SaveWebpageReady: Story = {
  args: {
    ...storyArgs("success"),
    runtime: webpageRuntime(webpageForm, {
      onRequest: readyRequests,
      readContent: async () =>
        Result.succeed({ ...storyBody, truncated: true }),
    }),
  },
  globals: { theme: "light" },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await selectForm(canvas);
    await expect(
      canvas.getByRole("radio", { name: "Web ページ" })
    ).toBeChecked();
    await bodyRead(canvas);
    await expect(
      canvas.getByText("本文が長いため、途中までを保存します。")
    ).toBeVisible();
    const excerpt = required(
      canvasElement.querySelector<HTMLElement>(".notion-clip-excerpt-text"),
      "excerpt"
    );
    await waitFor(() => expect(excerpt).toBeVisible());
    await expect(excerpt).toHaveTextContent("一段落目");
    await expect(excerpt.closest(".notion-clip-excerpt")).toHaveTextContent(
      "保存する本文の抜粋：一段落目"
    );
    await expect(
      getComputedStyle(excerpt).getPropertyValue("-webkit-line-clamp")
    ).toBe("3");
    await expect(canvasElement.textContent).not.toContain("件のブロックを保存");
    await userEvent.click(canvas.getByRole("button", { name: SAVE_ARTICLES }));
    await expect(
      await canvas.findByText("本文が長いため、途中までを保存しました。")
    ).toBeVisible();
    const [created] = createdPages(readyRequests);
    await expect(created.blocks?.[0]).toEqual(storyImageBlock);
    await expect(created.blocks?.slice(1, 3)).toEqual(storyBody.blocks);
    await expect(created.blocks).toHaveLength(4);
  },
};

const addedBlocksRequests: RequestLog = fn();

export const SaveWebpageAddedBlocks: Story = {
  args: {
    ...storyArgs("success"),
    runtime: webpageRuntime(
      {
        ...webpageForm,
        content: {
          blocks: [
            { position: "before", type: "divider" },
            { position: "after", text: "出典メモ", type: "paragraph" },
            { position: "after", source: "url", type: "bookmark" },
            {
              position: "after",
              source: "fixed",
              type: "image",
              url: "https://images.example.com/banner.png",
            },
          ],
        },
      },
      {
        onRequest: addedBlocksRequests,
        readContent: async () => Result.succeed(storyBody),
      }
    ),
  },
  globals: { theme: "light" },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await selectForm(canvas);
    await bodyRead(canvas);
    await userEvent.click(canvas.getByRole("button", { name: SAVE_ARTICLES }));
    await canvas.findByRole("button", { name: "クリップ画面に戻る" });
    const [created] = createdPages(addedBlocksRequests);
    await expect(created.blocks?.map(({ type }) => type)).toEqual([
      "divider",
      "paragraph",
      "paragraph",
      "paragraph",
      "bookmark",
      "image",
    ]);
    await expect(created.blocks?.[4]).toEqual({
      bookmark: { url: created.url },
      type: "bookmark",
    });
  },
};

export const SaveWebpageBlockOmitted: Story = {
  args: {
    ...storyArgs("success"),
    runtime: {
      ...webpageRuntime(
        {
          ...webpageForm,
          content: {
            blocks: [
              { position: "before", source: "site-icon", type: "image" },
              { position: "after", type: "divider" },
            ],
          },
        },
        { readContent: async () => Result.succeed(storyBody) }
      ),
      readNotionArticle: async () => Result.succeed({ images: {} }),
    },
  },
  globals: { theme: "dark" },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await selectForm(canvas);
    await bodyRead(canvas);
    await expect(
      canvas.getByText(
        "追加したブロックのうち 1 件を省いて保存します。画像や URL を取得できませんでした。"
      )
    ).toBeVisible();
  },
};

export const SaveWebpageEmpty: Story = {
  args: {
    ...storyArgs("success"),
    runtime: webpageRuntime(webpageForm, {
      onRequest: emptyRequests,
      readContent: async () => Result.fail("empty"),
    }),
  },
  globals: { theme: "dark" },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const requests = emptyRequests;
    await selectForm(canvas);
    await expect(await canvas.findByRole("alert")).toHaveTextContent(
      "このページから本文を取り出せませんでした。"
    );
    await expect(
      canvasElement.querySelector(".notion-clip-excerpt")
    ).toBeNull();
    await expect(
      canvasElement.querySelector(".notion-clip-body-frame")
    ).toBeNull();
    await userEvent.click(canvas.getByRole("button", { name: SAVE_ARTICLES }));
    await expect(createdPages(requests)).toHaveLength(0);
    await userEvent.click(
      canvas.getByRole("button", { name: "今回は「リンクのみ」に切り替える" })
    );
    await expect(createdPages(requests)).toHaveLength(0);
    const bookmark = canvas.getByRole("radio", { name: "リンクのみ" });
    await expect(bookmark).toBeChecked();
    await expect(bookmark).toHaveFocus();
    await expect(
      canvas.getByRole("radiogroup", { name: "内容" })
    ).not.toHaveAccessibleDescription(BLOCK_COUNT_NOTICE);
    await userEvent.click(canvas.getByRole("button", { name: SAVE_ARTICLES }));
    await expect(
      await canvas.findByRole("heading", { name: "Notion に保存しました" })
    ).toBeVisible();
    await expect(createdPages(requests)).toHaveLength(1);
    await expect(createdPages(requests)[0]).not.toHaveProperty("blocks");
  },
};

export const ClipActionSwitch: Story = {
  args: {
    ...storyArgs("success"),
    runtime: webpageRuntime(form, {
      onRequest: switchRequests,
      readContent: switchRead,
    }),
  },
  globals: { theme: "light" },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const requests = switchRequests;
    await selectForm(canvas);
    await expect(
      canvas.getByRole("radio", { name: "リンクのみ" })
    ).toBeChecked();
    await expect(switchRead).not.toHaveBeenCalled();
    await userEvent.click(canvas.getByRole("radio", { name: "Web ページ" }));
    await bodyRead(canvas);
    await userEvent.click(canvas.getByRole("button", { name: SAVE_ARTICLES }));
    await expect(
      await canvas.findByRole("heading", { name: "Notion に保存しました" })
    ).toBeVisible();
    const [created] = createdPages(requests);
    await expect(created.blocks).toEqual(storyBody.blocks);
    await expect(
      requests.mock.calls.some(
        ([request]) => request.action === "notionMutateForm"
      )
    ).toBe(false);
    await userEvent.click(
      canvas.getByRole("button", { name: "クリップ画面に戻る" })
    );
    await expect(
      await canvas.findByRole("radio", { name: "リンクのみ" })
    ).toBeChecked();
  },
};

const LONG_DESTINATION =
  "とても長い名前のデータベース 2026年度 個人ナレッジ 読書メモ 記事クリップ 保管庫 アーカイブ 共有用 まとめ 一覧";

export const ClipActionLongDestination: Story = {
  args: {
    ...storyArgs("success"),
    runtime: createNotionStoryRuntime("success", schema, form, {
      destinationLabel:
        "とても長い名前のデータベース 2026年度 個人ナレッジ 読書メモ 記事クリップ 保管庫",
    }),
  },
  globals: { theme: "light" },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      await canvas.findByRole("button", { name: CHOOSE_ANY })
    );
    const action = await canvas.findByRole("radiogroup", { name: "内容" });
    const root = canvasElement.getBoundingClientRect();
    const rect = action.getBoundingClientRect();
    await expect(rect.left).toBeGreaterThanOrEqual(root.left);
    await expect(rect.right).toBeLessThanOrEqual(root.right);
    await expect(
      canvasElement.ownerDocument.documentElement.scrollWidth
    ).toBeLessThanOrEqual(
      canvasElement.ownerDocument.documentElement.clientWidth
    );
  },
};

export const ClipScreen: Story = {
  args: { ...storyArgs("success"), direct: true },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const title = await canvas.findByRole("textbox", { name: TITLE_COLUMN });
    await waitFor(() => expect(title).toHaveFocus());
    if (!(title instanceof HTMLInputElement)) {
      throw new Error("Title field is not an input");
    }
    await expect(title.selectionStart).toBe(title.value.length);
    await expect(canvas.queryByText("保存先")).not.toBeInTheDocument();
    const heading = canvas.getByRole("heading", { name: "記事データベース" });
    const switcher = canvas.getByRole("button", { name: "保存先を切り替え" });
    await expect(switcher).toHaveTextContent("切り替え");
    await expect(heading.getBoundingClientRect().right).toBeLessThanOrEqual(
      switcher.getBoundingClientRect().left
    );
    await expectGearBeside(canvas, switcher);
    const method = canvas.getByRole("radiogroup", { name: "内容" });
    await expect(method.getBoundingClientRect().top).toBeGreaterThan(
      title.getBoundingClientRect().bottom
    );
    const footer = required(
      canvasElement.querySelector(".notion-editor-footer"),
      "footer"
    );
    await expect(method.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      footer.getBoundingClientRect().top
    );
    const bookmark = canvas.getByRole("radio", { name: "リンクのみ" });
    await expect(bookmark).toBeChecked();
    await expect(bookmark).not.toHaveAccessibleDescription();
    await expect(
      canvas.getByRole("button", { name: SAVE_ARTICLES })
    ).toHaveTextContent("保存");
  },
};

export const ClipCoverMissing: Story = {
  args: {
    ...storyArgs("success"),
    direct: true,
    runtime: {
      ...createNotionStoryRuntime("success", schema, {
        ...form,
        coverSource: "main-image",
      }),
      readNotionArticle: async () => Result.succeed({ images: {} }),
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const cover = await findCoverChangeButton(canvas);
    await expect(canvas.queryByRole("textbox", { name: "表紙" })).toBeNull();
    const frame = required(
      canvasElement.querySelector<HTMLElement>(".notion-image-url-thumb"),
      "cover frame"
    );
    await expect(frame).toHaveTextContent("表紙なし");
    await expect(frame).toHaveAttribute("title", COVER_ABSENT_REASON);
    await expect(cover).toHaveAccessibleDescription(COVER_ABSENT_REASON);
    const footer = required(
      canvasElement.querySelector(".notion-editor-footer"),
      "footer"
    );
    await expect(cover.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      footer.getBoundingClientRect().top
    );
    await userEvent.click(cover);
    const input = canvas.getByRole("textbox", { name: "表紙" });
    await expect(input).toHaveFocus();
    await expect(input).toHaveValue("");
    await expect(input).toHaveAttribute(
      "placeholder",
      "画像 URL を貼ると表紙になります"
    );
    await userEvent.keyboard("{Escape}");
    await expect(coverChangeButton(canvas)).toHaveFocus();
  },
};

export const ClipCoverMissingDark: Story = {
  ...ClipCoverMissing,
  globals: { theme: "dark" },
};

function coverChangeButton(canvas: ReturnType<typeof within>): HTMLElement {
  return required(
    canvas.getAllByRole("button", { name: "表紙を変更" }).at(-1),
    "change button"
  );
}

async function findCoverChangeButton(
  canvas: ReturnType<typeof within>
): Promise<HTMLElement> {
  await canvas.findAllByRole("button", { name: "表紙を変更" });
  return coverChangeButton(canvas);
}

function coverImage(canvasElement: HTMLElement): HTMLElement | null {
  return canvasElement.querySelector(".notion-image-url-thumb img");
}

function clipCoverArgs(cover: string): Story["args"] {
  return {
    ...storyArgs("success"),
    direct: true,
    runtime: {
      ...createNotionStoryRuntime("success", schema, {
        ...form,
        coverSource: "main-image",
      }),
      readNotionArticle: async () =>
        Result.succeed({ images: { "main-image": cover } }),
    },
  };
}

export const ClipCoverUnavailable: Story = {
  args: {
    ...storyArgs("success"),
    direct: true,
    runtime: {
      ...createNotionStoryRuntime("success", schema, {
        ...form,
        coverSource: "main-image",
      }),
      readNotionArticle: async () => Result.fail("unavailable"),
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await findCoverChangeButton(canvas);
    const frame = required(
      canvasElement.querySelector<HTMLElement>(".notion-image-url-thumb"),
      "cover frame"
    );
    await expect(frame).toHaveTextContent("取得不可");
    await expect(frame).toHaveAttribute(
      "title",
      "表紙なしで保存します。元ページの情報を取得できませんでした。"
    );
  },
};

export const ClipCoverThumbnail: Story = {
  args: clipCoverArgs(storyImages["main-image"]),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const thumb = await waitFor(() =>
      required(coverImage(canvasElement), "cover image")
    );
    await expect(thumb).toHaveAttribute("referrerpolicy", "no-referrer");
    await waitFor(() => expect(thumb).toBeVisible());
    if (!(thumb instanceof HTMLImageElement)) {
      throw new Error("Cover thumbnail is not an image");
    }
    await waitFor(() => expect(thumb.naturalWidth).toBeGreaterThan(0));
    const frame = required(thumb.parentElement, "cover frame");
    await expect(Math.round(frame.getBoundingClientRect().height)).toBe(48);
    await expect(canvas.queryByRole("textbox", { name: "表紙" })).toBeNull();
    await expect(coverChangeButton(canvas)).toHaveTextContent("変更");
    await expect(thumb).toHaveAttribute("alt", "");
  },
};

export const ClipCoverThumbnailDark: Story = {
  ...ClipCoverThumbnail,
  globals: { theme: "dark" },
};

export const ClipCoverLoadFailed: Story = {
  args: clipCoverArgs(STORY_BROKEN_IMAGE),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const frame = required(
      await waitFor(() => {
        const found = canvasElement.querySelector<HTMLElement>(
          ".notion-image-url-thumb[data-state='empty']"
        );
        if (!found) {
          throw new Error("cover frame is still loading");
        }
        return found;
      }),
      "cover frame"
    );
    await expect(frame).toHaveTextContent("表示不可");
    await expect(frame.scrollHeight).toBeLessThanOrEqual(frame.clientHeight);
    await expect(frame.getClientRects()).toHaveLength(1);
    await expect(frame).toHaveAttribute(
      "title",
      "この URL の画像を読み込めませんでした。保存する URL は変わりません。"
    );
    await expect(coverImage(canvasElement)).toBeNull();
    await userEvent.click(coverChangeButton(canvas));
    await expect(canvas.getByRole("textbox", { name: "表紙" })).toHaveValue(
      STORY_BROKEN_IMAGE
    );
  },
};

export const ClipCoverLoadFailedDark: Story = {
  ...ClipCoverLoadFailed,
  globals: { theme: "dark" },
};

export const ClipCoverEditing: Story = {
  args: clipCoverArgs(storyImages["main-image"]),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const change = await findCoverChangeButton(canvas);
    const footer = required(
      canvasElement.querySelector(".notion-editor-footer"),
      "footer"
    );
    const row = required(
      canvasElement.querySelector(".notion-image-url"),
      "row"
    );
    const closedHeight = row.getBoundingClientRect().height;
    const closedFooterTop = footer.getBoundingClientRect().top;
    await userEvent.click(change);
    const edit = required(
      canvasElement.querySelector(".notion-image-url-edit"),
      "editor row"
    );
    await expect(edit.getBoundingClientRect().height).toBe(closedHeight);
    await expect(footer.getBoundingClientRect().top).toBe(closedFooterTop);
    const input = canvas.getByRole("textbox", { name: "表紙" });
    await expect(input).toHaveFocus();
    const done = canvas.getByRole("button", { name: "完了（表紙）" });
    await expect(done).toBeVisible();
    await expect(input.getBoundingClientRect().right).toBeLessThanOrEqual(
      done.getBoundingClientRect().left
    );
    await expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(
      document.documentElement.clientWidth
    );
    await userEvent.tab();
    await expect(done).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    await expect(await findCoverChangeButton(canvas)).toHaveFocus();
    await expect(
      canvasElement.querySelector(".notion-image-url")?.getBoundingClientRect()
        .height
    ).toBe(closedHeight);
    await expect(footer.getBoundingClientRect().top).toBe(closedFooterTop);
  },
};

export const ClipCoverEditingDark: Story = {
  ...ClipCoverEditing,
  globals: { theme: "dark" },
};

export const ClipScreenDark: Story = {
  ...ClipScreen,
  globals: { theme: "dark" },
};

export const ClipEditGearDark: Story = {
  args: { ...storyArgs("success"), direct: true },
  globals: { theme: "dark" },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const page = within(canvasElement.ownerDocument.body);
    const title = await canvas.findByRole("textbox", { name: TITLE_COLUMN });
    await waitFor(() => expect(title).toHaveFocus());
    const switcher = canvas.getByRole("button", { name: "保存先を切り替え" });
    const gear = await expectGearBeside(canvas, switcher);

    switcher.focus();
    await userEvent.tab();
    await expect(gear).toHaveFocus();
    await expect(
      await page.findByText(EDIT_THIS_FORM, { selector: ".mbu-tooltip" })
    ).toBeVisible();

    await userEvent.keyboard("{Enter}");
    await expect(args.navigate).toHaveBeenCalledWith("pane-notion", {
      focus: "notion-edit-form",
      formId: form.id,
      surface: "options",
    });
  },
};

export const ClipEnterSaves: Story = {
  args: { ...storyArgs("success"), direct: true },
  globals: { theme: "light" },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const title = await canvas.findByRole("textbox", { name: TITLE_COLUMN });
    await waitFor(() => expect(title).toHaveFocus());
    await userEvent.keyboard("{Enter}");
    await expect(
      await canvas.findByRole("heading", { name: "Notion に保存しました" })
    ).toBeVisible();
  },
};

export const ClipEnterOnRadioDoesNotSave: Story = {
  args: {
    ...storyArgs("success"),
    direct: true,
    runtime: createNotionStoryRuntime("success", schema, form, {
      onRequest: enterOnRadioRequests,
    }),
  },
  globals: { theme: "light" },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const title = await canvas.findByRole("textbox", { name: TITLE_COLUMN });
    await waitFor(() => expect(title).toHaveFocus());
    const bookmark = canvas.getByRole("radio", { name: "リンクのみ" });
    bookmark.focus();
    await userEvent.keyboard("{Enter}");
    await expect(
      canvas.queryByRole("heading", { name: "Notion に保存しました" })
    ).not.toBeInTheDocument();
    await expect(createdPages(enterOnRadioRequests)).toHaveLength(0);
    await expect(bookmark).toBeChecked();
    title.focus();
    await userEvent.keyboard("{Enter}");
    await expect(
      await canvas.findByRole("heading", { name: "Notion に保存しました" })
    ).toBeVisible();
    await expect(createdPages(enterOnRadioRequests)).toHaveLength(1);
    await expect(createdPages(enterOnRadioRequests)[0]).not.toHaveProperty(
      "blocks"
    );
  },
};

export const ClipLongDestination: Story = {
  args: {
    ...storyArgs("success"),
    direct: true,
    runtime: createNotionStoryRuntime("success", schema, form, {
      destinationLabel: LONG_DESTINATION,
    }),
  },
  decorators: [
    (Story) => (
      <div style={{ maxWidth: 360 }}>
        <Story />
      </div>
    ),
  ],
  globals: { theme: "light" },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const heading = await canvas.findByRole("heading", {
      name: LONG_DESTINATION,
    });
    const switcher = canvas.getByRole("button", { name: "保存先を切り替え" });
    const fontSize = Number.parseFloat(getComputedStyle(heading).fontSize);
    await expect(heading.getBoundingClientRect().height).toBeGreaterThan(
      fontSize * 2
    );
    await expect(switcher.getBoundingClientRect().height).toBeLessThan(
      fontSize * 2.5
    );
    await expect(heading.getBoundingClientRect().right).toBeLessThanOrEqual(
      switcher.getBoundingClientRect().left
    );
    const gear = await expectGearBeside(canvas, switcher);
    await expect(gear.getBoundingClientRect().right).toBeLessThanOrEqual(
      canvasElement.getBoundingClientRect().right
    );

    const save = canvas.getByRole("button", { name: SAVE_ARTICLES });
    const footer = save.closest(".notion-editor-footer");
    if (!footer) {
      throw new Error("Editor footer is missing");
    }
    await expect(save.getBoundingClientRect().right).toBeLessThanOrEqual(
      footer.getBoundingClientRect().right
    );
    await expect(
      canvasElement.ownerDocument.documentElement.scrollWidth
    ).toBeLessThanOrEqual(
      canvasElement.ownerDocument.documentElement.clientWidth
    );
  },
};

const SWEEP_FROM = 440;
const SWEEP_TO = 200;
const HEADING_LINE_HEIGHT = 1.5;

export const ClipLongDestinationHeightIsContinuous: Story = {
  ...ClipLongDestination,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const heading = await canvas.findByRole("heading", {
      name: LONG_DESTINATION,
    });
    const frame = required(
      [...canvasElement.children].find(
        (child): child is HTMLElement => child instanceof HTMLElement
      ),
      "decorator frame"
    );
    const destination = required(
      heading.closest<HTMLElement>(".notion-clip-destination"),
      "destination block"
    );
    const line =
      Number.parseFloat(getComputedStyle(heading).fontSize) *
      HEADING_LINE_HEIGHT;
    const heights = Array.from(
      { length: SWEEP_FROM - SWEEP_TO + 1 },
      (_, index) => {
        frame.style.maxWidth = `${SWEEP_FROM - index}px`;
        return destination.getBoundingClientRect().height;
      }
    );
    const steps = heights
      .slice(1)
      .map((height, index) => Math.abs(height - heights[index]));
    await expect(Math.max(...steps)).toBeLessThanOrEqual(line + 1);
  },
};

export const ClipUnsavedWarning: Story = {
  args: { ...storyArgs("success"), direct: true },
  globals: { theme: "light" },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const title = await canvas.findByRole("textbox", { name: TITLE_COLUMN });
    await waitFor(() => expect(title).toHaveFocus());
    await expect(canvasElement.querySelector(".notion-close-note")).toBeNull();
    const method = canvas.getByRole("radiogroup", { name: "内容" });
    const titleTop = title.getBoundingClientRect().top;
    const methodTop = method.getBoundingClientRect().top;
    await userEvent.type(title, "追記");
    const note = required(
      canvasElement.querySelector(".notion-editor-status .notion-close-note"),
      "close note in the footer"
    );
    await expect(note).toHaveTextContent(
      "ポップアップを閉じると、編集中の入力が消えます。"
    );
    await expect(title.getBoundingClientRect().top).toBe(titleTop);
    await expect(method.getBoundingClientRect().top).toBe(methodTop);
  },
};

export const ClipActionOptions: Story = {
  args: { ...storyArgs("success"), direct: true },
  globals: { theme: "light" },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const bookmark = await canvas.findByRole("radio", { name: "リンクのみ" });
    const webpage = canvas.getByRole("radio", { name: "Web ページ" });
    await expect(bookmark).not.toHaveAccessibleDescription();
    await expect(webpage).not.toHaveAccessibleDescription();
    await expect(bookmark.getBoundingClientRect().top).toBeCloseTo(
      webpage.getBoundingClientRect().top,
      0
    );
  },
};

export const ClipSharedDestinationAssignment: Story = {
  args: {
    ...storyArgs("success"),
    runtime: createNotionStoryRuntime("success", manyFieldsSchema, form, {
      forms: [sharedBookmarkForm, sharedWebpageForm],
    }),
  },
  globals: { theme: "light" },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      await canvas.findByRole("button", { name: SHARED_WEBPAGE })
    );
    const title = await canvas.findByRole("textbox", { name: TITLE_COLUMN });
    const top = title
      .closest(".pane-surface")
      ?.querySelector(".notion-clip-destination");
    if (!(top instanceof HTMLElement)) {
      throw new Error("Destination block is missing");
    }
    await expect(within(top).getByText(WEBPAGE_SUMMARY)).toBeVisible();
    const footer = canvasElement.querySelector(".notion-editor-footer");
    await expect(footer?.textContent).not.toMatch(WEBPAGE_SUMMARY);
  },
};

export const SaveWebpagePartiallySaved: Story = {
  args: {
    ...storyArgs("success"),
    runtime: webpageRuntime(webpageForm, {
      createdPage: {
        ...savedPage,
        content: { error: { kind: "rate-limited" }, saved: 100, total: 250 },
      },
      readContent: async () => Result.succeed(storyBody),
    }),
  },
  globals: { theme: "dark" },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await selectForm(canvas);
    await userEvent.click(
      await canvas.findByRole("button", { name: SAVE_ARTICLES })
    );
    await expect(
      await canvas.findByRole("heading", {
        name: "ページを作成しました（本文は途中まで）",
      })
    ).toBeVisible();
    await expect(canvas.getByRole("alert")).toHaveTextContent(
      "本文は 250 件中 100 件までしか保存できていません。"
    );
    await expect(
      canvas.queryByRole("button", { name: RESEND })
    ).not.toBeInTheDocument();
    await userEvent.click(
      canvas.getByRole("button", { name: "Notion で開く" })
    );
    await expect(args.runtime.openUrl).toHaveBeenCalledWith(savedPage.url);
  },
};
