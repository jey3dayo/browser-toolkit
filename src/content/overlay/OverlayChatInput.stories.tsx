import type { Meta, StoryObj } from "@storybook/react-vite";
import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { expect, fireEvent, fn, userEvent, waitFor } from "storybook/test";
import type { ChatMessage } from "@/background/runtime_types";
import { ensureShadowUiBaseStyles } from "@/ui/styles";
import { applyTheme, isTheme, type Theme } from "@/ui/theme";
import { OverlayChatInput } from "./OverlayChatInput";

const HISTORY_MESSAGES: ChatMessage[] = [
  { content: "この要約をもう少し短くできますか？", role: "user" },
  {
    content: "はい、要点を3行にまとめました。必要なら箇条書きにもできます。",
    role: "assistant",
  },
];

type OverlayChatInputStoryArgs = {
  chatError?: string;
  chatMessages: ChatMessage[];
  draft?: string;
  isChatting: boolean;
  onSend: (text: string) => void;
};

function OverlayChatInputStory(
  args: OverlayChatInputStoryArgs
): React.JSX.Element {
  const [draft, setDraft] = useState(args.draft ?? "");
  const hostRef = useRef<HTMLDivElement | null>(null);
  const [mount, setMount] = useState<{
    shadow: ShadowRoot;
    root: HTMLDivElement;
  } | null>(null);
  const handleSend = useCallback(
    () => args.onSend(draft),
    [args.onSend, draft]
  );

  const docTheme = document.documentElement.getAttribute("data-theme");
  const resolvedTheme: Theme = isTheme(docTheme) ? docTheme : "auto";

  useLayoutEffect(() => {
    const host = hostRef.current;
    if (host === null) {
      return;
    }

    host.id = "overlay-chat-input-story";
    host.style.position = "relative";
    host.style.width = "min(560px, calc(100vw - 32px))";

    const shadow = host.shadowRoot ?? host.attachShadow({ mode: "open" });
    ensureShadowUiBaseStyles(shadow);

    const existingRoot = shadow.getElementById("browser-toolkit-overlay-root");
    const rootEl =
      existingRoot instanceof HTMLDivElement
        ? existingRoot
        : document.createElement("div");
    rootEl.id = "browser-toolkit-overlay-root";
    rootEl.className = "mbu-overlay-panel";
    if (rootEl !== existingRoot) {
      shadow.appendChild(rootEl);
    }

    setMount({ root: rootEl, shadow });

    return () => {
      setMount(null);
    };
  }, []);

  useLayoutEffect(() => {
    if (!mount) {
      return;
    }

    applyTheme(resolvedTheme, mount.shadow);
  }, [mount, resolvedTheme]);

  return (
    <>
      <div ref={hostRef} />
      {mount
        ? createPortal(
            <OverlayChatInput
              chatError={args.chatError}
              chatMessages={args.chatMessages}
              draft={draft}
              isChatting={args.isChatting}
              onDraftChange={setDraft}
              onSend={handleSend}
            />,
            mount.root
          )
        : null}
    </>
  );
}

const meta = {
  argTypes: {
    chatMessages: { control: false },
    isChatting: { control: false },
    onSend: { control: false },
  },
  component: OverlayChatInputStory,
  tags: ["test"],
  title: "Content/Overlay/App/フォローアップチャット",
} satisfies Meta<typeof OverlayChatInputStory>;

export default meta;
type Story = StoryObj<typeof meta>;

export const WithHistoryThinking: Story = {
  args: {
    chatMessages: HISTORY_MESSAGES,
    isChatting: true,
    onSend: fn(),
  },
  play: async ({ canvasElement }) => {
    await waitFor(() => {
      const shadow =
        canvasElement.querySelector<HTMLDivElement>("#overlay-chat-input-story")
          ?.shadowRoot ?? null;
      expect(shadow?.querySelector(".mbu-overlay-loader-grid")).toBeTruthy();
    });

    const shadow =
      canvasElement.querySelector<HTMLDivElement>("#overlay-chat-input-story")
        ?.shadowRoot ?? null;
    expect(shadow?.querySelectorAll(".mbu-overlay-loader-grid").length).toBe(1);
    const sendButton = shadow?.querySelector(
      ".mbu-overlay-chat-input-row button"
    );
    expect(sendButton).toBeTruthy();
  },
};

export const WithHistoryIdle: Story = {
  args: {
    chatMessages: HISTORY_MESSAGES,
    isChatting: false,
    onSend: fn(),
  },
  play: async ({ canvasElement }) => {
    await waitFor(() => {
      const shadow =
        canvasElement.querySelector<HTMLDivElement>("#overlay-chat-input-story")
          ?.shadowRoot ?? null;
      expect(shadow?.querySelector(".mbu-overlay-chat-input-row")).toBeTruthy();
    });

    const shadow =
      canvasElement.querySelector<HTMLDivElement>("#overlay-chat-input-story")
        ?.shadowRoot ?? null;
    expect(shadow?.querySelector(".mbu-overlay-loader-grid")).toBeNull();
    const chatRow = shadow?.querySelector(".mbu-overlay-chat-input-row");
    const sendButton = shadow?.querySelector(
      ".mbu-overlay-chat-input-row button"
    );
    expect(sendButton).toBeTruthy();
    if (!(chatRow && sendButton)) {
      throw new Error("chat composer controls not found");
    }
    const chatRowRect = chatRow.getBoundingClientRect();
    const sendRect = sendButton.getBoundingClientRect();
    expect(sendRect.right).toBeLessThanOrEqual(chatRowRect.right);
    expect(sendRect.left).toBeGreaterThanOrEqual(chatRowRect.left);

    const userBubble = shadow?.querySelector(".mbu-overlay-chat-message--user");
    const userItem = userBubble?.parentElement;
    if (!(userBubble && userItem)) {
      throw new Error("user message bubble not found");
    }
    const bubbleRect = userBubble.getBoundingClientRect();
    const itemRect = userItem.getBoundingClientRect();
    expect(bubbleRect.right).toBeCloseTo(itemRect.right, 0);
    expect(bubbleRect.left).toBeGreaterThan(itemRect.left);
  },
};

export const FailedQuestion: Story = {
  args: {
    chatError: "応答の取得に失敗しました",
    chatMessages: HISTORY_MESSAGES,
    draft: "箇条書きにしてください",
    isChatting: false,
    onSend: fn(),
  },
  play: async ({ args, canvasElement }) => {
    const { shadow, textarea, error } = await waitFor(() => {
      const root = canvasElement.querySelector(
        "#overlay-chat-input-story"
      )?.shadowRoot;
      const input = root?.querySelector("textarea");
      const notice = root?.querySelector('[role="alert"]');
      if (!(root && input && notice)) {
        throw new Error("chat composer or error notice not found");
      }
      return { error: notice, shadow: root, textarea: input };
    });

    expect(textarea.getAttribute("aria-describedby")).toBe(error.id);
    expect(error.textContent).toContain(args.chatError);
    expect(error.closest('[role="log"]')).toBeNull();
    const currentTheme = shadow.host.getAttribute("data-theme");
    for (const theme of ["light", "dark"] as const) {
      applyTheme(theme, shadow);
      expect(getComputedStyle(error).color).not.toBe(
        getComputedStyle(textarea).color
      );
    }
    applyTheme(isTheme(currentTheme) ? currentTheme : "auto", shadow);

    await userEvent.click(textarea);
    await userEvent.keyboard("{End}{Shift>}{Enter}{/Shift}");
    expect(textarea).toHaveValue(`${args.draft}\n`);
    expect(args.onSend).not.toHaveBeenCalled();
    await fireEvent.input(textarea, {
      target: { value: `${textarea.value}3行で` },
    });
    await userEvent.keyboard("{Enter}");
    expect(args.onSend).toHaveBeenCalledWith(`${args.draft}\n3行で`);
    expect(shadow.activeElement).toBe(textarea);
  },
};
