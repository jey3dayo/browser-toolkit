import { Result } from "@praha/byethrow";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { useRef } from "react";
import { expect, fn, userEvent, waitFor, within } from "storybook/test";
import { safeParse } from "valibot";
import { SettingsPane } from "@/popup/panes/SettingsPane";
import type { PopupPaneBaseProps } from "@/popup/panes/types";
import type { ChatGptAuthState, PopupRuntime } from "@/popup/runtime";
import { createStoryPopupRuntime } from "@/popup/storybook/createStoryPopupRuntime";
import { NotionRequestSchema } from "@/schemas/notion";
import { PROVIDER_CONFIGS } from "@/schemas/provider";

function SettingsPaneStory(props: PopupPaneBaseProps): React.JSX.Element {
  const tokenInputRef = useRef<HTMLInputElement | null>(null);
  return (
    <SettingsPane
      notify={props.notify}
      runtime={props.runtime}
      tokenInputRef={tokenInputRef}
    />
  );
}

const meta = {
  argTypes: {
    notify: { control: false },
    runtime: { control: false },
  },
  component: SettingsPaneStory,
  tags: ["test"],
  title: "Popup/Panes/Settings",
} satisfies Meta<typeof SettingsPaneStory>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Basic: Story = {
  args: {
    notify: { error: fn(), info: fn(), success: fn() },
    runtime: createStoryPopupRuntime(),
  },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);

    const tokenInput = canvas.getByTestId("ai-token");
    await userEvent.clear(tokenInput);
    await userEvent.type(tokenInput, "sk-test");

    await userEvent.click(canvas.getByTestId("token-save"));
    await waitFor(() => {
      expect(args.notify.success).toHaveBeenCalledWith("保存しました");
    });

    await userEvent.click(canvas.getByTestId("token-visible"));
    await userEvent.click(canvas.getByTestId("token-visible"));
  },
};

export const Populated: Story = {
  args: {
    notify: { error: fn(), info: fn(), success: fn() },
    runtime: createStoryPopupRuntime({
      local: {
        aiCustomPrompt: "日本語で要点を整理してください",
        aiModel: PROVIDER_CONFIGS.anthropic.defaultModel,
        aiProvider: "anthropic",
        anthropicApiToken: "sk-ant-story",
        theme: "dark",
      },
    }),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await waitFor(() => {
      expect(canvas.getByTestId("settings-overview")).toBeTruthy();
      expect(canvas.getByTestId("settings-overview").textContent).toContain(
        "AI設定はこの端末のみ"
      );
      const token = canvas.getByTestId("ai-token") as HTMLInputElement;
      const prompt = canvas.getByTestId("custom-prompt") as HTMLTextAreaElement;
      expect(token).toBeTruthy();
      expect(token.value).toBe("sk-ant-story");
      expect(prompt.value).toBe("日本語で要点を整理してください");
      expect(canvas.getByTestId("theme-primary-options").textContent).toContain(
        "ダーク"
      );
      expect(canvas.getByTestId("theme-primary-options").textContent).toContain(
        "ライト"
      );
      expect(canvas.getByTestId("theme-auto-option").textContent).toContain(
        "自動"
      );
    });
  },
};

function createChatGptRuntime(state: ChatGptAuthState): PopupRuntime {
  const base = createStoryPopupRuntime({
    local: { aiProvider: "chatgpt" },
  });

  function sendMessageToBackground<TRequest, TResponse>(
    message: TRequest
  ): Promise<Result.Result<TResponse, string>>;
  function sendMessageToBackground(
    message: unknown
  ): Promise<Result.Result<unknown, string>> {
    const action =
      typeof message === "object" && message !== null && "action" in message
        ? message.action
        : null;
    if (action === "chatgptAuthState") {
      return Promise.resolve(Result.succeed(Result.succeed(state)));
    }
    if (action === "chatgptSignIn") {
      return Promise.resolve(Result.succeed(Result.succeed({})));
    }
    if (action === "chatgptSignOut") {
      return Promise.resolve(
        Result.succeed(Result.succeed({ revokeConfirmed: true }))
      );
    }
    return base.sendMessageToBackground(message);
  }

  return { ...base, sendMessageToBackground };
}

function chatGptStory(state: ChatGptAuthState, expected: string): Story {
  return {
    args: {
      notify: { error: fn(), info: fn(), success: fn() },
      runtime: createChatGptRuntime(state),
    },
    play: async ({ canvasElement }) => {
      const canvas = within(canvasElement);
      await waitFor(() => {
        expect(canvas.getByTestId("chatgpt-status").textContent).toContain(
          expected
        );
        expect(canvas.queryByTestId("ai-token")).toBeNull();
      });
    },
  };
}

export const ChatGptSignedOut: Story = chatGptStory(
  { email: null, errorMessage: null, status: "signedOut" },
  "ChatGPT（Plus / Pro）の利用枠"
);

export const ChatGptPending: Story = chatGptStory(
  { email: null, errorMessage: null, status: "pending" },
  "ブラウザでサインインを続けてください"
);

export const ChatGptSignedIn: Story = chatGptStory(
  { email: "user@example.com", errorMessage: null, status: "signedIn" },
  "user@example.com"
);

export const ChatGptFailed: Story = chatGptStory(
  { email: null, errorMessage: "認可に失敗しました", status: "failed" },
  "認可に失敗しました"
);

const notionDestination = {
  databaseId: "4e51a10d-bce0-4b9f-9f09-2b5f0965ac0e",
  dataSourceId: "93d2ca1e-d2a7-4a11-9486-c8e8471a4b42",
  label: "記事一覧",
};

function createNotionSettingsRuntime(): PopupRuntime {
  const base = createStoryPopupRuntime({
    local: { notionApiToken: "ntn_story_dummy" },
  });
  let firstSchema = true;

  function sendMessageToBackground<TRequest, TResponse>(
    message: TRequest
  ): Promise<Result.Result<TResponse, string>>;
  async function sendMessageToBackground(
    message: unknown
  ): Promise<Result.Result<unknown, string>> {
    const parsed = safeParse(NotionRequestSchema, message);
    if (!parsed.success) {
      return base.sendMessageToBackground(message);
    }
    const request = parsed.output;
    switch (request.action) {
      case "notionTestConnection":
        return Result.succeed(
          Result.succeed({
            botId: "55ebfb63-8350-4f6a-ae53-f9a35a07c42e",
            name: "Story Bot",
          })
        );
      case "notionListDatabases":
        return Result.succeed(Result.succeed([notionDestination]));
      case "notionGetDatabaseSchema": {
        const notes = firstSchema
          ? [{ id: "notes", name: "メモ", type: "rich_text" }]
          : [];
        firstSchema = false;
        return Result.succeed(
          Result.succeed({
            databaseId: notionDestination.databaseId,
            dataSourceId: notionDestination.dataSourceId,
            properties: [
              { id: "title", name: "記事タイトル", type: "title" },
              ...notes,
            ],
          })
        );
      }
      case "notionMutateForm": {
        const { mutation } = request;
        const stored = await base.storageLocalGet(["notionForms"]);
        if (Result.isFailure(stored)) {
          return stored;
        }
        const next = stored.value.notionForms ?? [];
        if (mutation.operation === "create") {
          next.push({ ...mutation.form, revision: 1 });
        }
        const forms =
          mutation.operation === "delete"
            ? next.filter(({ id }) => id !== mutation.formId)
            : next;
        await base.storageLocalSet({ notionForms: forms });
        return Result.succeed(Result.succeed(forms));
      }
      default:
        return Result.fail("Unexpected Notion story request");
    }
  }

  return { ...base, sendMessageToBackground };
}

export const NotionForms: Story = {
  args: {
    notify: { error: fn(), info: fn(), success: fn() },
    runtime: createNotionSettingsRuntime(),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const page = within(canvasElement.ownerDocument.body);
    await userEvent.click(
      await canvas.findByRole("button", { name: "接続テスト" })
    );
    await canvas.findByText("Story Bot に接続できました。");

    const newForm = canvas.getByRole("button", { name: "新規フォーム" });
    await userEvent.click(newForm);
    const name = canvas.getByRole("textbox", { name: "フォーム名" });
    await expect(name).toHaveFocus();
    await userEvent.type(name, "読み物");
    const destination = canvas.getByRole("combobox", { name: "保存先" });
    await waitFor(() => expect(destination).toBeEnabled());
    await userEvent.click(destination);
    await userEvent.click(
      await page.findByRole("option", { name: "記事一覧" })
    );
    await canvas.findByText("この保存先ではタイトルにリンクを付けます。");
    await userEvent.type(
      canvas.getByRole("textbox", { name: "元ページの URL" }),
      "https://example.test/bookmark"
    );
    await userEvent.type(
      canvas.getByRole("textbox", { name: "メモ" }),
      "Old note"
    );
    await userEvent.click(canvas.getByRole("button", { name: "再取得" }));
    await canvas.findByText(
      "保存先で変更された項目の初期値を見直してください。"
    );
    await expect(canvas.queryByRole("textbox", { name: "メモ" })).toBeNull();
    await expect(
      canvas.getByRole("textbox", { name: "元ページの URL" })
    ).toHaveValue("https://example.test/bookmark");
    const editor = canvas.getByRole("form", { name: "新規フォーム" });
    await userEvent.click(within(editor).getByRole("button", { name: "保存" }));

    const edit = await canvas.findByRole("button", {
      name: "「読み物」を編集",
    });
    await expect(edit).toHaveFocus();
    await userEvent.click(edit);
    await expect(
      await canvas.findByRole("textbox", { name: "元ページの URL" })
    ).toHaveValue("https://example.test/bookmark");
    await userEvent.click(canvas.getByRole("button", { name: "キャンセル" }));

    await userEvent.click(
      canvas.getByRole("button", { name: "「読み物」を削除" })
    );
    const forms = canvas.getByRole("region", { name: "フォーム" });
    await within(forms).findByText("「読み物」を削除しますか？");
    await userEvent.click(within(forms).getByRole("button", { name: "削除" }));
    await within(forms).findByText("フォームはまだありません。");
    await expect(
      within(forms).getByRole("button", { name: "新規フォーム" })
    ).toHaveFocus();
  },
};
