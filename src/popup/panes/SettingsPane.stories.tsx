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
    <div data-testid="narrow-frame" style={{ maxInlineSize: 350 }}>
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

const SECRET_WARNING = /第三者と共有しないでください/;
const UNSAVED_WARNING = /編集中の内容も破棄されます。/;
const EXPORT_FILE_NAME = /^browser-toolkit-settings-\d{4}-\d{2}-\d{2}\.json$/;
const POPUP_VIEWPORT: Pick<Story, "globals" | "parameters"> = {
  globals: { viewport: { value: "popup" } },
  parameters: {
    viewport: {
      options: {
        popup: {
          name: "Popup 350×600",
          styles: { height: "600px", width: "350px" },
        },
      },
    },
  },
};
const IMPORTED_PROMPT = "取り込んだ追加指示";
const IMPORT_TITLE = "現在の設定を置き換えますか？";
const IMPORT_CONTENT = JSON.stringify({
  exportedAt: "2027-01-02T00:00:00.000Z",
  local: { aiModel: "dummy-model" },
  schemaVersion: 6,
  sync: { linkFormat: "markdown" },
});

function importFile(content = IMPORT_CONTENT): File {
  return new File(
    [content],
    "browser-toolkit-settings-very-long-file-name-for-wrapping-check-2027-01-02.json",
    { type: "application/json" }
  );
}

async function expectNoHorizontalOverflow(element: HTMLElement) {
  await expect(element.scrollWidth).toBeLessThanOrEqual(element.clientWidth);
}

async function transferControls(canvasElement: HTMLElement) {
  const canvas = within(canvasElement);
  const importButton = await canvas.findByRole("button", {
    name: "インポート",
  });
  return {
    body: within(canvasElement.ownerDocument.body),
    canvas,
    exportButton: canvas.getByRole("button", { name: "エクスポート" }),
    importButton,
    input: canvas.getByTestId<HTMLInputElement>("settings-transfer-file"),
  };
}

function transferStory(
  theme: "light" | "dark",
  play: NonNullable<Story["play"]>,
  background: Parameters<typeof createStoryPopupRuntime>[0] = {}
): Story {
  return {
    args: {
      notify: { error: fn(), info: fn(), success: fn() },
      runtime: createStoryPopupRuntime({ local: { theme }, ...background }),
    },
    decorators: narrow,
    ...POPUP_VIEWPORT,
    play,
  };
}

const transferIdle: NonNullable<Story["play"]> = async ({ canvasElement }) => {
  const { exportButton, importButton, input } =
    await transferControls(canvasElement);
  await expect(input).not.toBeVisible();
  await expect(exportButton).toHaveAccessibleDescription(SECRET_WARNING);
  await expect(importButton).toHaveAccessibleDescription(SECRET_WARNING);
  await expectNoHorizontalOverflow(
    within(canvasElement).getByTestId("narrow-frame")
  );
};

export const TransferIdleLight: Story = transferStory("light", transferIdle);
export const TransferIdleDark: Story = transferStory("dark", transferIdle);

const transferValidating: NonNullable<Story["play"]> = async ({
  canvasElement,
}) => {
  const { canvas, exportButton, importButton, input } =
    await transferControls(canvasElement);
  const read = createGate();
  const file = importFile();
  Object.defineProperty(file, "text", {
    value: () => read.wait.then(() => IMPORT_CONTENT),
  });
  await userEvent.upload(input, file);
  await canvas.findByText("ファイルを確認しています");
  await expect(exportButton).toHaveAttribute("aria-disabled", "true");
  await expect(importButton).toHaveAttribute("aria-disabled", "true");
};

export const TransferValidatingLight: Story = transferStory(
  "light",
  transferValidating
);
export const TransferValidatingDark: Story = transferStory(
  "dark",
  transferValidating
);

const transferConfirm: NonNullable<Story["play"]> = async ({
  canvasElement,
}) => {
  const { body, importButton, input } = await transferControls(canvasElement);
  const file = importFile();
  importButton.focus();
  await userEvent.upload(input, file);
  const dialog = await body.findByRole("dialog", { name: IMPORT_TITLE });
  await expect(dialog).toHaveTextContent(file.name);
  await expect(dialog).toHaveTextContent("取り込み後:");
  await expect(dialog.getBoundingClientRect().width).toBeLessThanOrEqual(350);
  await expectNoHorizontalOverflow(dialog);
  await expectNoHorizontalOverflow(
    within(canvasElement).getByTestId("narrow-frame")
  );
  await waitFor(() =>
    expect(
      within(dialog).getByRole("button", { name: "キャンセル" })
    ).toHaveFocus()
  );
  await userEvent.keyboard("{Escape}");
  await waitFor(() => expect(body.queryByRole("dialog")).toBeNull());
  await waitFor(() => expect(importButton).toHaveFocus());
  await expect(input.value).toBe("");
  await userEvent.upload(input, file);
  await body.findByRole("dialog", { name: IMPORT_TITLE });
};

function transferConfirmStory(theme: "light" | "dark"): Story {
  const importSettings = fn(() => Result.succeed({}));
  return transferStory(
    theme,
    async (context) => {
      await transferConfirm(context);
      await expect(importSettings).not.toHaveBeenCalled();
    },
    { background: { importSettings } }
  );
}

export const TransferConfirmLight: Story = transferConfirmStory("light");
export const TransferConfirmDark: Story = transferConfirmStory("dark");

const transferInvalidFile: NonNullable<Story["play"]> = async ({
  canvasElement,
}) => {
  const { body, canvas, importButton, input } =
    await transferControls(canvasElement);
  await userEvent.upload(input, importFile("not json"));
  await expect(await canvas.findByRole("alert")).toHaveTextContent(
    "JSON ファイルを読み込めませんでした"
  );
  await expect(body.queryByRole("dialog")).toBeNull();
  await expect(importButton).not.toHaveAttribute("aria-disabled");
};

export const TransferFailureLight: Story = transferStory(
  "light",
  transferInvalidFile
);
export const TransferFailureDark: Story = transferStory(
  "dark",
  transferInvalidFile
);

function transferSuccessStory(theme: "light" | "dark"): Story {
  const imported = theme === "light" ? "dark" : "light";
  const write = createGate();
  const runtime = createStoryPopupRuntime({
    background: { importSettings: () => importSettings() },
    local: { theme },
  });
  const importSettings = fn(async () => {
    await write.wait;
    await runtime.storageLocalSet({
      aiCustomPrompt: IMPORTED_PROMPT,
      theme: imported,
    });
    return Result.succeed({});
  });
  return {
    args: { notify: { error: fn(), info: fn(), success: fn() }, runtime },
    decorators: narrow,
    ...POPUP_VIEWPORT,
    play: async ({ args, canvasElement }) => {
      const { body, canvas, importButton, input } =
        await transferControls(canvasElement);
      await userEvent.upload(input, importFile());
      const dialog = await body.findByRole("dialog", { name: IMPORT_TITLE });
      await userEvent.click(
        within(dialog).getByRole("button", { name: "置き換える" })
      );
      await canvas.findByText("設定を取り込んでいます");
      await waitFor(() => expect(importButton).toHaveFocus());
      await userEvent.click(importButton);
      await userEvent.click(
        canvas.getByRole("button", { name: "エクスポート" })
      );
      write.release();
      await waitFor(() =>
        expect(args.notify.success).toHaveBeenCalledWith("設定を取り込みました")
      );
      await waitFor(() =>
        expect(canvas.getByTestId("custom-prompt")).toHaveValue(IMPORTED_PROMPT)
      );
      await expect(canvasElement.ownerDocument.documentElement).toHaveAttribute(
        "data-theme",
        imported
      );
      await expect(importSettings).toHaveBeenCalledTimes(1);
      await expect(
        canvas.queryByText("設定を取り込んでいます")
      ).not.toBeInTheDocument();
    },
  };
}

export const TransferSuccessLight: Story = transferSuccessStory("light");
export const TransferSuccessDark: Story = transferSuccessStory("dark");

async function typeUnsavedToken(canvasElement: HTMLElement) {
  const token = within(canvasElement).getByTestId("ai-token");
  await waitFor(() => expect(token).toHaveValue("dummy-openai"));
  await userEvent.clear(token);
  await userEvent.type(token, "dummy-unsaved");
}

async function openImportDialog(canvasElement: HTMLElement) {
  const { body, input } = await transferControls(canvasElement);
  await userEvent.upload(input, importFile());
  return body.findByRole("dialog", { name: IMPORT_TITLE });
}

const transferUnsaved: NonNullable<Story["play"]> = async ({
  canvasElement,
}) => {
  await typeUnsavedToken(canvasElement);
  const dialog = await openImportDialog(canvasElement);
  await expect(dialog).toHaveAccessibleDescription(UNSAVED_WARNING);
  await expectNoHorizontalOverflow(dialog);
};

function transferUnsavedStory(theme: "light" | "dark"): Story {
  return transferStory(theme, transferUnsaved, {
    local: { openaiApiToken: "dummy-openai", theme },
  });
}

export const TransferUnsavedLight: Story = transferUnsavedStory("light");
export const TransferUnsavedDark: Story = transferUnsavedStory("dark");

function importFailureStory(
  theme: "light" | "dark",
  response: unknown,
  message: string,
  providerChanged = false
): Story {
  const runtime = createStoryPopupRuntime({
    background: {
      importSettings: async () => {
        if (providerChanged) {
          await runtime.storageLocalSet({
            aiProvider: "anthropic",
            anthropicApiToken: "dummy-anthropic",
          });
        }
        return response;
      },
    },
    local: { openaiApiToken: "dummy-openai", theme },
  });
  return {
    args: { notify: { error: fn(), info: fn(), success: fn() }, runtime },
    decorators: narrow,
    ...POPUP_VIEWPORT,
    play: async ({ args, canvasElement }) => {
      const canvas = within(canvasElement);
      await typeUnsavedToken(canvasElement);
      const dialog = await openImportDialog(canvasElement);
      await userEvent.click(
        within(dialog).getByRole("button", { name: "置き換える" })
      );
      await expect(await canvas.findByRole("alert")).toHaveTextContent(message);
      // 別のプロバイダーになった場合は、未保存のトークンを持ち越さない
      await waitFor(() =>
        expect(canvas.getByTestId("ai-token")).toHaveValue(
          providerChanged ? "dummy-anthropic" : "dummy-unsaved"
        )
      );
      await expect(args.notify.error).not.toHaveBeenCalled();
      await expectNoHorizontalOverflow(canvas.getByTestId("narrow-frame"));
    },
  };
}

const ROLLED_BACK = "設定を取り込めませんでした。元の設定に戻しました。";
const RESTORE_FAILED =
  "設定の復元に失敗しました。現在の設定を確認してください。";

export const TransferRolledBackLight: Story = importFailureStory(
  "light",
  Result.fail("rolledBack"),
  ROLLED_BACK
);
export const TransferRolledBackDark: Story = importFailureStory(
  "dark",
  Result.fail("rolledBack"),
  ROLLED_BACK
);
export const TransferRestoreFailedLight: Story = importFailureStory(
  "light",
  Result.fail("restoreFailed"),
  RESTORE_FAILED
);
export const TransferRestoreFailedDark: Story = importFailureStory(
  "dark",
  Result.fail("restoreFailed"),
  RESTORE_FAILED
);
export const TransferRestoreFailedProviderChanged: Story = importFailureStory(
  "light",
  Result.fail("restoreFailed"),
  RESTORE_FAILED,
  true
);
export const TransferUnknownResult: Story = importFailureStory(
  "light",
  undefined,
  "取り込み結果は不明です。現在の設定を確認してください。"
);

const transferTooLarge: NonNullable<Story["play"]> = async ({
  canvasElement,
}) => {
  const { body, canvas, input } = await transferControls(canvasElement);
  await userEvent.upload(input, importFile(" ".repeat(5 * 1024 * 1024 + 1)));
  await expect(await canvas.findByRole("alert")).toHaveTextContent(
    "ファイルが大きすぎます。5 MB 以下の設定ファイルを選んでください。"
  );
  await expect(body.queryByRole("dialog")).toBeNull();
};

export const TransferTooLarge: Story = transferStory("light", transferTooLarge);

const transferExportSuccess: NonNullable<Story["play"]> = async ({
  args,
  canvasElement,
}) => {
  const { exportButton } = await transferControls(canvasElement);
  const downloads: string[] = [];
  const blockDownload = (event: Event) => {
    if (event.target instanceof HTMLAnchorElement) {
      event.preventDefault();
      downloads.push(event.target.download);
    }
  };
  const { ownerDocument } = canvasElement;
  ownerDocument.addEventListener("click", blockDownload, true);
  try {
    await userEvent.click(exportButton);
    await waitFor(() =>
      expect(args.notify.success).toHaveBeenCalledWith(
        "設定のダウンロードを開始しました"
      )
    );
    await expect(downloads).toEqual([expect.stringMatching(EXPORT_FILE_NAME)]);
  } finally {
    ownerDocument.removeEventListener("click", blockDownload, true);
  }
};

function exportSuccessStory(theme: "light" | "dark"): Story {
  return transferStory(theme, transferExportSuccess, {
    background: {
      exportSettings: () => Result.succeed({ content: "{}" }),
    },
  });
}

export const TransferExportSuccessLight: Story = exportSuccessStory("light");
export const TransferExportSuccessDark: Story = exportSuccessStory("dark");

const transferExportFailure: NonNullable<Story["play"]> = async ({
  canvasElement,
}) => {
  const { canvas, exportButton } = await transferControls(canvasElement);
  await userEvent.click(exportButton);
  await expect(await canvas.findByRole("alert")).toHaveTextContent(
    "設定を書き出せませんでした。もう一度お試しください。"
  );
  await expect(exportButton).not.toHaveAttribute("aria-disabled");
};

function exportFailureStory(theme: "light" | "dark"): Story {
  return transferStory(theme, transferExportFailure, {
    background: { exportSettings: () => Result.fail("exportFailed") },
  });
}

export const TransferExportFailureLight: Story = exportFailureStory("light");
export const TransferExportFailureDark: Story = exportFailureStory("dark");

const transferExportInvalidData: NonNullable<Story["play"]> = async ({
  canvasElement,
}) => {
  const { canvas, exportButton } = await transferControls(canvasElement);
  await userEvent.click(exportButton);
  await expect(await canvas.findByRole("alert")).toHaveTextContent(
    "設定データに壊れた項目があるため書き出せませんでした。該当する設定を確認してください。"
  );
  await expect(exportButton).not.toHaveAttribute("aria-disabled");
};

function exportInvalidDataStory(theme: "light" | "dark"): Story {
  return transferStory(theme, transferExportInvalidData, {
    background: { exportSettings: () => Result.fail("invalidData") },
  });
}

export const TransferExportInvalidDataLight: Story =
  exportInvalidDataStory("light");
export const TransferExportInvalidDataDark: Story =
  exportInvalidDataStory("dark");
