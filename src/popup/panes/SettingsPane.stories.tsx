import { Result } from "@praha/byethrow";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent, waitFor, within } from "storybook/test";
import { SettingsPane } from "@/popup/panes/SettingsPane";
import type { PopupPaneBaseProps } from "@/popup/panes/types";
import type { ChatGptAuthState, PopupRuntime } from "@/popup/runtime";
import { createStoryPopupRuntime } from "@/popup/storybook/createStoryPopupRuntime";
import { PROVIDER_CONFIGS } from "@/schemas/provider";

const meta = {
  argTypes: {
    notify: { control: false },
    runtime: { control: false },
  },
  component: SettingsPane,
  tags: ["test"],
  title: "Popup/Panes/Settings",
} satisfies Meta<typeof SettingsPane>;

export default meta;
type Story = StoryObj<typeof meta>;

const RESTORED_OPENAI = /OpenAIに戻しました/;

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

    const prompt = canvas.getByTestId("custom-prompt");
    const save = canvas.getByTestId("prompt-save");
    const clear = canvas.getByTestId("prompt-clear");

    await waitFor(() => {
      expect(getComputedStyle(prompt).borderRadius).toBe("12px");
      expect(getComputedStyle(prompt).padding).toBe("10px 12px");
      expect(getComputedStyle(save).borderRadius).toBe("12px");
      expect(getComputedStyle(save).padding).toBe("10px 14px");
      expect(getComputedStyle(clear).borderRadius).toBe("12px");
      expect(getComputedStyle(clear).padding).toBe("10px 14px");
      expect(getComputedStyle(clear).backgroundColor).toBe(
        "rgb(240, 113, 120)"
      );
      const saveHeight = save.getBoundingClientRect().height;
      const clearHeight = clear.getBoundingClientRect().height;
      expect(saveHeight).toBeGreaterThan(0);
      expect(saveHeight).toBe(clearHeight);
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

function providerSwitchStory(
  theme: "light" | "dark",
  failSave: boolean
): Story {
  const base = createStoryPopupRuntime({
    local: { openaiApiToken: "dummy-openai", theme },
  });
  const pending = new Promise<
    Awaited<ReturnType<PopupRuntime["storageLocalGet"]>>
  >(() => undefined);
  const runtime: PopupRuntime = {
    ...base,
    storageLocalGet: (keys) =>
      !failSave && keys.length === 1 && keys[0] === "anthropicApiToken"
        ? pending
        : base.storageLocalGet(keys),
    storageLocalSet: async () => Result.fail("dummy write failure"),
  };
  return {
    args: { notify: { error: fn(), info: fn(), success: fn() }, runtime },
    decorators: [
      (StoryComponent) => (
        <div style={{ maxInlineSize: 350 }}>
          <StoryComponent />
        </div>
      ),
    ],
    play: async ({ canvasElement }) => {
      const canvas = within(canvasElement);
      const anthropic = canvas.getByRole("radio", {
        name: "Anthropic (Claude)",
      });
      await waitFor(() =>
        expect(anthropic).not.toHaveAttribute("aria-disabled", "true")
      );
      await userEvent.click(anthropic);
      if (failSave) {
        await canvas.findByText(RESTORED_OPENAI);
        const openai = canvas.getByRole("radio", { name: "OpenAI" });
        await expect(openai).toBeChecked();
        await expect(openai).toHaveFocus();
        await expect(canvas.getByTestId("ai-token")).toHaveValue(
          "dummy-openai"
        );
      } else {
        await canvas.findByText("切替先のトークンを読み込み中");
        await expect(canvas.getByTestId("ai-token")).toHaveValue("");
        await expect(canvas.getByTestId("token-test")).toBeDisabled();
      }
    },
  };
}

export const ProviderSwitchingLight: Story = providerSwitchStory(
  "light",
  false
);
export const ProviderSwitchingDark: Story = providerSwitchStory("dark", false);
export const ProviderSaveFailureLight: Story = providerSwitchStory(
  "light",
  true
);
export const ProviderSaveFailureDark: Story = providerSwitchStory("dark", true);
