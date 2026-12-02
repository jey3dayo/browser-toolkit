import "@/styles/tokens/primitives.css";
import "@/styles/tokens/semantic.css";
import "@/styles/tokens/components.css";

import { Result } from "@praha/byethrow";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent, waitFor, within } from "storybook/test";
import { safeParse } from "valibot";
import { NotionPane } from "@/popup/panes/NotionPane";
import type { PopupRuntime } from "@/popup/runtime";
import { createStoryPopupRuntime } from "@/popup/storybook/createStoryPopupRuntime";
import {
  type NotionDatabaseSchema,
  type NotionExistingPages,
  type NotionForm,
  type NotionRequest,
  NotionRequestSchema,
} from "@/schemas/notion";
import type { NotionBlock } from "@/schemas/notion_blocks";

const CHOOSE_ANY = /を選択$/u;
const RESEND = /再送/u;
const CHOOSE_ARTICLES = /^「記事データベース · .*」を選択$/u;
const SAVE_ARTICLES = "記事データベース に保存";
const EDIT_THIS_FORM = "このフォームを編集";

const schema: NotionDatabaseSchema = {
  databaseId: "83e076b0-c28d-43e7-9d5c-ca09aa784a8d",
  dataSourceId: "45f3a1c2-76c0-4b39-9cdb-98da2334757b",
  properties: [
    { id: "title", name: "記事タイトル", type: "title" },
    { id: "notes", name: "メモ", type: "rich_text" },
    { id: "done", name: "確認済み", type: "checkbox" },
  ],
};

const form: NotionForm = {
  clipAction: "bookmark",
  databaseId: schema.databaseId,
  dataSourceId: schema.dataSourceId,
  defaults: [],
  defaultUrl: "https://example.test/default",
  detectExistingPages: false,
  id: "cab599e2-fed0-4506-84fa-9b00ada50792",
  revision: 1,
  schemaVersion: 1,
};

const CREATED_OPTION_ID = "created-option";

const savedPage = {
  pageId: "0ea6f42e-b942-40dc-8392-07b79563c2b0",
  url: "https://www.notion.so/story-page",
};

const manyFieldsSchema: NotionDatabaseSchema = {
  databaseId: schema.databaseId,
  dataSourceId: schema.dataSourceId,
  properties: [
    { id: "title", name: "記事タイトル", type: "title" },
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
    { id: "title", name: "記事タイトル", type: "title" },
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
    { id: "title", name: "記事タイトル", type: "title" },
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
    { id: "title", name: "記事タイトル", type: "title" },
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

const storyImages = {
  "author-avatar": "https://images.example.com/authors/writer.jpg",
  "main-image": "https://images.example.com/cover.jpg",
  "site-icon": "https://images.example.com/favicon.ico",
};

type Scenario =
  | "success"
  | "unconfigured"
  | "empty"
  | "forbidden"
  | "pending"
  | "optionForbidden"
  | "lookupFailed"
  | "unknown";

type StoryDestination = Pick<
  NotionDatabaseSchema,
  "databaseId" | "dataSourceId"
> & { label: string };

type StoryExtras = {
  createdPage?: unknown;
  destinationLabel?: string;
  destinations?: StoryDestination[];
  forms?: NotionForm[];
  existingPages?: NotionExistingPages;
  onRequest?: (request: NotionRequest) => void;
  readContent?: PopupRuntime["readNotionArticleContent"];
};

function createPageResult(
  scenario: Scenario,
  { createdPage, existingPages }: StoryExtras,
  allowDuplicate: boolean
) {
  if (existingPages && !allowDuplicate) {
    return Result.succeed(existingPages);
  }
  switch (scenario) {
    case "forbidden":
      return Result.fail({ kind: "forbidden", status: 403 });
    case "unknown":
      return Result.fail({ kind: "unknown-outcome" });
    case "lookupFailed":
      return Result.fail({ kind: "network", step: "existing-pages" });
    default:
      return Result.succeed(createdPage ?? savedPage);
  }
}

function createNotionStoryRuntime(
  scenario: Scenario,
  schemaOverride: NotionDatabaseSchema = schema,
  storyForm: NotionForm = form,
  extras: StoryExtras = {}
): PopupRuntime {
  const {
    destinationLabel = "記事データベース",
    destinations = [
      {
        databaseId: schema.databaseId,
        dataSourceId: schema.dataSourceId,
        label: destinationLabel,
      },
    ],
    forms = [storyForm],
    onRequest = () => undefined,
  } = extras;
  const base = createStoryPopupRuntime({
    activeTab: {
      id: 17,
      title: "タブのタイトル",
      url: "https://example.test/article",
    },
    local: {
      notionApiToken:
        scenario === "unconfigured" ? undefined : "ntn_story_dummy",
      notionForms: scenario === "empty" ? [] : forms,
    },
  });
  function sendMessageToBackground<TRequest, TResponse>(
    message: TRequest
  ): Promise<Result.Result<TResponse, string>>;
  function sendMessageToBackground(
    message: unknown
  ): Promise<Result.Result<unknown, string>> {
    const request = safeParse(NotionRequestSchema, message);
    if (!request.success) {
      return base.sendMessageToBackground(message);
    }
    onRequest(request.output);
    if (request.output.action === "notionReadForms") {
      return Promise.resolve(
        Result.succeed(Result.succeed(scenario === "empty" ? [] : forms))
      );
    }
    if (request.output.action === "notionResolveDestinations") {
      return Promise.resolve(
        Result.succeed(
          Result.succeed(
            destinations.map((destination) => ({
              ...destination,
              connectionId: "a".repeat(64),
            }))
          )
        )
      );
    }
    if (request.output.action === "notionGetDatabaseSchema") {
      return Promise.resolve(
        Result.succeed(
          Result.succeed({
            ...schemaOverride,
            databaseId: request.output.databaseId,
            dataSourceId: request.output.dataSourceId,
          })
        )
      );
    }
    if (request.output.action === "notionCreateOption") {
      if (scenario === "optionForbidden") {
        return Promise.resolve(
          Result.succeed(Result.fail({ kind: "forbidden", status: 403 }))
        );
      }
      const { name, propertyId } = request.output;
      return Promise.resolve(
        Result.succeed(
          Result.succeed({
            optionId: CREATED_OPTION_ID,
            properties: schemaOverride.properties.map((property) =>
              property.id === propertyId && "options" in property
                ? {
                    ...property,
                    options: [
                      ...property.options,
                      { id: CREATED_OPTION_ID, name },
                    ],
                  }
                : property
            ),
          })
        )
      );
    }
    if (request.output.action !== "notionCreatePage") {
      return Promise.resolve(Result.fail("Unexpected Notion story request"));
    }
    if (scenario === "pending") {
      return new Promise(() => undefined);
    }
    return Promise.resolve(
      Result.succeed(
        createPageResult(
          scenario,
          extras,
          request.output.allowDuplicate === true
        )
      )
    );
  }
  return {
    ...base,
    openUrl: fn(),
    readNotionArticleContent:
      extras.readContent ?? base.readNotionArticleContent,
    sendMessageToBackground,
  };
}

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
  await canvas.findByRole("textbox", { name: "タイトル" });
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
    await expect(
      canvas.getByRole("combobox", { name: "保存方法" })
    ).toHaveFocus();
    await userEvent.tab();
    const title = canvas.getByRole("textbox", { name: "タイトル" });
    await expect(title).toHaveFocus();
    await expect(title).toHaveValue("タブのタイトル");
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
    await expect(canvas.getByRole("textbox", { name: "タイトル" })).toHaveValue(
      "タブのタイトル"
    );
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
    const title = canvas.getByRole("textbox", { name: "タイトル" });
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
    const title = canvas.getByRole("textbox", { name: "タイトル" });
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
    await expect(title).toHaveValue("タブのタイトル");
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
      canvas.getByText("メモ").querySelector("svg[aria-hidden='true']")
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
      canvas.getByText("数量").querySelector("svg.lucide-hash")
    ).toBeInTheDocument();
    await expect(
      canvas.getByText("連絡先メール").querySelector("svg.lucide-at-sign")
    ).toBeInTheDocument();
    await expect(
      canvas.getByText("電話").querySelector("svg.lucide-phone")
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
    await expect(canvas.getByRole("textbox", { name: "表紙" })).toHaveValue(
      storyImages["main-image"]
    );
    const icon = canvas.getByRole("textbox", { name: "アイコン" });
    await expect(icon).toHaveValue(storyImages["site-icon"]);
    await expect(icon).toHaveAttribute("type", "url");
    await expect(canvas.getByRole("textbox", { name: "著者画像" })).toHaveValue(
      storyImages["author-avatar"]
    );
    await expect(
      canvas.getByText("アイコン").querySelector("svg.lucide-paperclip")
    ).toBeInTheDocument();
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
      ...canvasElement.querySelectorAll(".notion-editor-inputs label"),
    ].map((label) => label.textContent?.trim());
    await expect(labels).toEqual([
      "タイトル",
      "元ページの URL",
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
    { id: "title", name: "記事タイトル", type: "title" },
    {
      id: "tags",
      name: "Tags",
      options: Array.from({ length: 32 }, (_, index) => ({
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
        { id: "draft", name: "Draft" },
        { id: "review", name: "Review" },
        { id: "published", name: "Published" },
        { id: "later", name: "Later" },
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
const WEBPAGE_OPTION = /^Web ページ/u;
const BOOKMARK_OPTION = /^リンクのみ/u;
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

export const UnknownOutcome: Story = {
  args: storyArgs("unknown"),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await selectForm(canvas);
    await userEvent.click(canvas.getByRole("button", { name: SAVE_ARTICLES }));
    await expect(
      await canvas.findByText("保存先 記事データベース")
    ).toBeVisible();
  },
};

const detectingSchema: NotionDatabaseSchema = {
  ...schema,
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
  scenario: Scenario = "success"
) {
  return {
    ...storyArgs(scenario),
    runtime: createNotionStoryRuntime(
      scenario,
      detectingSchema,
      detectingForm,
      {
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

export const ExistingPageFound: Story = {
  args: detectionArgs({ existing: [existingPage], more: false }),
  globals: { theme: "light" },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await saveDetectingClip(canvas);
    const notice = await canvas.findByText(
      "同じ元ページの URL を持つページが、この保存先にすでにあります。まだ保存していません。"
    );
    await expect(notice).toHaveFocus();
    await expect(getComputedStyle(notice).outlineStyle).toBe("none");
    await expect(canvas.getByText(existingPage.title)).toBeVisible();
    await expect(canvas.getByText(existingPage.url)).toBeVisible();
    await expect(
      canvas.getByText("元ページの URL https://example.test/article")
    ).toBeVisible();
    await expect(
      canvas.queryByRole("combobox", { name: "保存方法" })
    ).toBeNull();
    const open = canvas.getByRole("button", { name: "既存ページを開く" });
    const saveNew = canvas.getByRole("button", { name: "新規に保存" });
    await expect(open).toHaveClass("btn-primary");
    await expect(saveNew).toHaveClass("btn-ghost");
    await expect(args.runtime.openUrl).not.toHaveBeenCalled();
    await userEvent.click(open);
    await expect(args.runtime.openUrl).toHaveBeenCalledWith(existingPage.url);
  },
};

export const ExistingPageBackToInput: Story = {
  args: detectionArgs({ existing: [existingPage], more: false }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await saveDetectingClip(canvas);
    await userEvent.click(
      await canvas.findByRole("button", { name: "入力に戻る" })
    );
    await expect(
      await canvas.findByRole("heading", { name: "記事データベース" })
    ).toHaveFocus();
    await expect(canvas.getByRole("textbox", { name: "タイトル" })).toHaveValue(
      "タブのタイトル"
    );
  },
};

export const ExistingPagesManyDark: Story = {
  args: detectionArgs({
    existing: [
      {
        ...existingPage,
        title:
          "とても長いタイトルの保存済み記事が折り返されても操作ボタンと重ならないことを確かめる",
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
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await saveDetectingClip(canvas);
    await expect(
      await canvas.findByRole("button", { name: "既存ページを開く" })
    ).toBeVisible();
    await expect(
      canvas.getByRole("button", { name: "「無題」を開く" })
    ).toHaveClass("btn-ghost");
    await expect(
      canvas.getByRole("button", { name: "「三件目の記事」を開く" })
    ).toBeVisible();
    await expect(
      canvas.getByText(
        "ほかにも一致するページがあります。Notion の保存先で確認してください。"
      )
    ).toBeVisible();
    await expect(canvasElement.scrollWidth).toBeLessThanOrEqual(
      canvasElement.clientWidth
    );
    await expect(canvasElement.ownerDocument.documentElement).toHaveAttribute(
      "data-theme",
      "dark"
    );
  },
};

export const ExistingPageSaveNew: Story = {
  args: detectionArgs({ existing: [existingPage], more: false }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await saveDetectingClip(canvas);
    await userEvent.click(
      await canvas.findByRole("button", { name: "新規に保存" })
    );
    await expect(
      await canvas.findByRole("heading", { name: "Notion に保存しました" })
    ).toHaveFocus();
  },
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
    const title = canvas.getByRole("textbox", { name: "タイトル" });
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

const webpageForm: NotionForm = {
  ...form,
  clipAction: "webpage-content",
  content: { imageSource: "main-image", pageContent: true },
};

const storyParagraph = (text: string): NotionBlock => ({
  paragraph: { rich_text: [{ text: { content: text }, type: "text" }] },
  type: "paragraph",
});

const storyBody = {
  blocks: [storyParagraph("一段落目"), storyParagraph("二段落目")],
  truncated: false,
};

const storyImageBlock: NotionBlock = {
  image: { external: { url: storyImages["main-image"] }, type: "external" },
  type: "image",
};

function webpageRuntime(
  storyForm: NotionForm,
  extras: StoryExtras
): PopupRuntime {
  return {
    ...createNotionStoryRuntime("success", schema, storyForm, extras),
    readNotionArticle: async () => Result.succeed({ images: storyImages }),
  };
}

type RequestLog = ReturnType<typeof fn<(request: NotionRequest) => void>>;

const readyRequests: RequestLog = fn();
const emptyRequests: RequestLog = fn();
const switchRequests: RequestLog = fn();
const switchRead = fn<PopupRuntime["readNotionArticleContent"]>(async () =>
  Result.succeed(storyBody)
);

function createdPages(requests: RequestLog) {
  return requests.mock.calls.flatMap(([request]) =>
    request.action === "notionCreatePage" ? [request] : []
  );
}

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
      canvas.getByRole("combobox", { name: "保存方法" })
    ).toHaveTextContent("Web ページ");
    await expect(
      await canvas.findByText("ページに 4 件のブロックを保存します。")
    ).toBeVisible();
    await expect(
      canvas.getByText("本文が長いため、途中までを保存します。")
    ).toBeVisible();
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
          pageContent: true,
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
    await expect(
      await canvas.findByText("ページに 6 件のブロックを保存します。")
    ).toBeVisible();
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
            pageContent: true,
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
    await expect(
      await canvas.findByText("ページに 3 件のブロックを保存します。")
    ).toBeVisible();
    await expect(
      canvas.getByText(
        "追加したブロックのうち 1 件は、画像や URL を取得できないため省きます。"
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
    await userEvent.click(canvas.getByRole("button", { name: SAVE_ARTICLES }));
    await expect(createdPages(requests)).toHaveLength(0);
    await userEvent.click(
      canvas.getByRole("button", { name: "今回は「リンクのみ」に切り替える" })
    );
    await expect(createdPages(requests)).toHaveLength(0);
    await expect(
      canvas.getByRole("combobox", { name: "保存方法" })
    ).toHaveTextContent("リンクのみ");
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
    const page = within(canvasElement.ownerDocument.body);
    const requests = switchRequests;
    await selectForm(canvas);
    const action = canvas.getByRole("combobox", { name: "保存方法" });
    await expect(action).toHaveTextContent("リンクのみ");
    await expect(switchRead).not.toHaveBeenCalled();
    await userEvent.click(action);
    await userEvent.click(
      await page.findByRole("option", { name: WEBPAGE_OPTION })
    );
    await expect(
      await canvas.findByText("ページに 2 件のブロックを保存します。")
    ).toBeVisible();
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
      await canvas.findByRole("combobox", { name: "保存方法" })
    ).toHaveTextContent("リンクのみ");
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
    const action = await canvas.findByRole("combobox", { name: "保存方法" });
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
  globals: { theme: "light" },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const title = await canvas.findByRole("textbox", { name: "タイトル" });
    await waitFor(() => expect(title).toHaveFocus());
    if (!(title instanceof HTMLInputElement)) {
      throw new Error("Title field is not an input");
    }
    await expect(title.selectionStart).toBe(title.value.length);
    await expect(canvas.getByText("保存先")).toBeVisible();
    const heading = canvas.getByRole("heading", { name: "記事データベース" });
    const switcher = canvas.getByRole("button", { name: "保存先を切り替え" });
    await expect(switcher).toHaveTextContent("切り替え");
    await expect(heading.getBoundingClientRect().right).toBeLessThanOrEqual(
      switcher.getBoundingClientRect().left
    );
    await expectGearBeside(canvas, switcher);
    const method = canvas.getByRole("combobox", { name: "保存方法" });
    await expect(method.getBoundingClientRect().top).toBeGreaterThan(
      switcher.getBoundingClientRect().bottom
    );
    await expect(method).toHaveTextContent("リンクのみ");
    await expect(method).toHaveAccessibleDescription(
      "プロパティだけを保存します。本文は保存しません。"
    );
    await expect(
      canvas.getByRole("button", { name: SAVE_ARTICLES })
    ).toHaveTextContent("記事データベースに保存");
  },
};

export const ClipEditGearDark: Story = {
  args: { ...storyArgs("success"), direct: true },
  globals: { theme: "dark" },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const page = within(canvasElement.ownerDocument.body);
    const title = await canvas.findByRole("textbox", { name: "タイトル" });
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
    const title = await canvas.findByRole("textbox", { name: "タイトル" });
    await waitFor(() => expect(title).toHaveFocus());
    await userEvent.keyboard("{Enter}");
    await expect(
      await canvas.findByRole("heading", { name: "Notion に保存しました" })
    ).toBeVisible();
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

    const save = canvas.getByRole("button", {
      name: `${LONG_DESTINATION} に保存`,
    });
    const footer = save.closest(".notion-editor-footer");
    if (!footer) {
      throw new Error("Editor footer is missing");
    }
    await expect(save.getBoundingClientRect().right).toBeLessThanOrEqual(
      footer.getBoundingClientRect().right
    );
    const name = save.querySelector(".notion-save-name");
    if (!(name instanceof HTMLElement)) {
      throw new Error("Save destination name is missing");
    }
    await expect(name.scrollWidth).toBeGreaterThan(name.clientWidth);
    const suffix = within(save).getByText("に保存");
    await expect(suffix.getBoundingClientRect().right).toBeLessThanOrEqual(
      save.getBoundingClientRect().right
    );
    await expect(
      canvasElement.ownerDocument.documentElement.scrollWidth
    ).toBeLessThanOrEqual(
      canvasElement.ownerDocument.documentElement.clientWidth
    );
  },
};

export const ClipUnsavedWarning: Story = {
  args: { ...storyArgs("success"), direct: true },
  globals: { theme: "light" },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const title = await canvas.findByRole("textbox", { name: "タイトル" });
    await waitFor(() => expect(title).toHaveFocus());
    const note = canvasElement.querySelector(".notion-close-note");
    if (!note) {
      throw new Error("Close note is missing");
    }
    await expect(note).toHaveTextContent("");
    const before = title.getBoundingClientRect().top;
    await userEvent.type(title, "追記");
    await expect(note).toHaveTextContent(
      "ポップアップを閉じると、編集中の入力が消えます。"
    );
    await expect(title.getBoundingClientRect().top).toBe(before);
  },
};

export const ClipActionOptions: Story = {
  args: { ...storyArgs("success"), direct: true },
  globals: { theme: "light" },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const page = within(canvasElement.ownerDocument.body);
    await userEvent.click(
      await canvas.findByRole("combobox", { name: "保存方法" })
    );
    await expect(
      await page.findByRole("option", { name: BOOKMARK_OPTION })
    ).toBeVisible();
    await expect(
      page.getByText("プロパティだけを保存します。本文は保存しません。", {
        selector: ".mbu-select-item-description",
      })
    ).toBeVisible();
    await expect(
      page.getByText("プロパティに加えて、ページの本文も保存します。", {
        selector: ".mbu-select-item-description",
      })
    ).toBeVisible();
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
    const title = await canvas.findByRole("textbox", { name: "タイトル" });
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
