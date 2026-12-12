import { Result } from "@praha/byethrow";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent, waitFor, within } from "storybook/test";
import { OPENAI_MODELS } from "@/constants/models";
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
const LOAD_FAILURE = /端末に保存されたAI設定を読み込めませんでした/;
const narrow: NonNullable<Story["decorators"]> = [
  (StoryComponent) => (
    <div style={{ maxInlineSize: 350 }}>
      <StoryComponent />
    </div>
  ),
];
const TOKEN_FOCUS_REQUEST = { target: "token" } as const;

function createGate() {
  const callbacks: (() => void)[] = [];
  return {
    release: () => callbacks[0]?.(),
    wait: new Promise<void>((resolve) => {
      callbacks.push(resolve);
    }),
  };
}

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

function createChatGptRuntime(
  state: ChatGptAuthState,
  theme?: "light" | "dark"
): PopupRuntime {
  const base = createStoryPopupRuntime({
    local: { aiProvider: "chatgpt", theme },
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
    decorators: narrow,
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
        await canvas.findByText("Anthropic (Claude)のトークンを読み込み中");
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

function retryStory(theme: "light" | "dark"): Story {
  const base = createStoryPopupRuntime({
    local: { openaiApiToken: "dummy-openai", theme },
  });
  const retry = createGate();
  let reads = 0;
  const runtime: PopupRuntime = {
    ...base,
    storageLocalGet: (keys) => {
      if (keys.includes("aiProvider")) {
        reads += 1;
        if (reads === 1) {
          return Promise.resolve(Result.fail("dummy read failure"));
        }
        return retry.wait.then(() => base.storageLocalGet(keys));
      }
      return base.storageLocalGet(keys);
    },
  };
  return {
    args: {
      notify: { error: fn(), info: fn(), success: fn() },
      runtime,
      tokenFocusRequest: TOKEN_FOCUS_REQUEST,
    },
    decorators: narrow,
    play: async ({ canvasElement }) => {
      const canvas = within(canvasElement);
      await canvas.findByText(LOAD_FAILURE);
      const reload = canvas.getByRole("button", { name: "再読み込み" });
      await userEvent.click(reload);
      await expect(reload).toHaveFocus();
      await expect(reload).toHaveAttribute("aria-disabled", "true");
      retry.release();
      await waitFor(() => expect(canvas.getByTestId("ai-token")).toHaveFocus());
      await expect(canvas.getByTestId("ai-token")).toHaveValue("dummy-openai");
    },
  };
}

function keyboardSwitchStory(theme: "light" | "dark"): Story {
  const base = createStoryPopupRuntime({ local: { theme } });
  const save = createGate();
  const runtime: PopupRuntime = {
    ...base,
    storageLocalSet: (items) =>
      save.wait.then(() => base.storageLocalSet(items)),
  };
  return {
    args: { notify: { error: fn(), info: fn(), success: fn() }, runtime },
    decorators: narrow,
    play: async ({ canvasElement }) => {
      const canvas = within(canvasElement);
      const openai = canvas.getByRole("radio", { name: "OpenAI" });
      const chatgpt = canvas.getByRole("radio", { name: "ChatGPT プラン" });
      await waitFor(() => expect(openai).toBeChecked());
      openai.focus();
      await userEvent.keyboard("{ArrowRight}");
      await canvas.findByText("ChatGPT プランへの切替を保存中");
      await expect(chatgpt).toBeChecked();
      await expect(canvas.getByTestId("token-test")).toBeDisabled();
      save.release();
      await canvas.findByTestId("chatgpt-status");
      await expect(chatgpt).toBeChecked();
    },
  };
}

function authFocusStory(theme: "light" | "dark", chatgpt: boolean): Story {
  const runtime = chatgpt
    ? createChatGptRuntime(
        { email: null, errorMessage: null, status: "signedOut" },
        theme
      )
    : createStoryPopupRuntime({ local: { theme } });
  return {
    args: {
      notify: { error: fn(), info: fn(), success: fn() },
      runtime,
      tokenFocusRequest: TOKEN_FOCUS_REQUEST,
    },
    decorators: narrow,
    play: async ({ canvasElement }) => {
      const canvas = within(canvasElement);
      const target = chatgpt ? "chatgpt-sign-in" : "ai-token";
      await waitFor(() => expect(canvas.getByTestId(target)).toHaveFocus());
    },
  };
}

export const ReloadFailureLight: Story = retryStory("light");
export const ReloadFailureDark: Story = retryStory("dark");
export const KeyboardSwitchLight: Story = keyboardSwitchStory("light");
export const KeyboardSwitchDark: Story = keyboardSwitchStory("dark");
export const ApiTokenFocusLight: Story = authFocusStory("light", false);
export const ApiTokenFocusDark: Story = authFocusStory("dark", false);
export const ChatGptAuthFocusLight: Story = authFocusStory("light", true);
export const ChatGptAuthFocusDark: Story = authFocusStory("dark", true);

export const ModelSaveFocus: Story = (() => {
  const base = createStoryPopupRuntime();
  const save = createGate();
  const runtime: PopupRuntime = {
    ...base,
    storageLocalSet: () =>
      save.wait.then(() => Result.fail("dummy model write failure")),
  };
  return {
    args: { notify: { error: fn(), info: fn(), success: fn() }, runtime },
    decorators: narrow,
    play: async ({ canvasElement }) => {
      const canvas = within(canvasElement);
      const model = canvas.getByTestId("ai-model");
      await waitFor(() => expect(model).not.toBeDisabled());
      model.focus();
      await userEvent.keyboard("{Enter}");
      const option = await within(canvasElement.ownerDocument.body).findByRole(
        "option",
        { name: OPENAI_MODELS.GPT_6_1_SOL }
      );
      await userEvent.click(option);
      await canvas.findByText("モデルを保存中");
      await expect(model).toHaveAttribute("aria-disabled", "true");
      await expect(model).toHaveFocus();
      await userEvent.keyboard("{Enter}");
      await expect(model).toHaveAttribute("aria-expanded", "false");
      save.release();
      await canvas.findByText(
        "モデルを保存できなかったため、元の選択に戻しました。もう一度選択してください。"
      );
      await expect(model).toHaveFocus();
    },
  } satisfies Story;
})();
