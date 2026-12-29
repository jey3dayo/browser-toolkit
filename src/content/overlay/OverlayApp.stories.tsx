import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, userEvent, waitFor } from "storybook/test";

import { APP_NAME } from "@/app_meta";
import {
  OverlayAppFallbackStory,
  OverlayAppStory,
} from "@/content/overlay/OverlayApp.story-helpers";
import { t } from "@/i18n";
import { overlayClassNames } from "./overlayClassNames";

const LONG_PRIMARY_TEXT = [
  "要約結果（storybook）",
  "",
  "これは長文テスト用の本文です。",
  "短文では問題にならない余白/折返し/スクロール/ボタン位置ズレが起きないことを確認します。",
  "",
  "- 箇条書き1: 長文でも読みやすい",
  "- 箇条書き2: コピーボタンが本文と揃う",
  "- 箇条書き3: 横スクロールが発生しない",
  "",
  "本文が長い場合は、Overlay内がスクロールしてもヘッダやアクションが崩れないことを確認してください。",
  "",
  ...Array.from({ length: 18 }, (_, i) => `追加行 ${i + 1}: ダミーテキスト`),
].join("\n");
const READY_SUMMARY_TEXT = [
  "Rust の非同期ランタイムを自作しながら、async/await の仕組みを解説した記事です。",
  "- Future は poll されるたびに Ready か Pending を返す状態機械で、await はその連鎖にあたる",
  "- Waker は、待っていたタスクを再び実行キューに戻すための通知手段",
  "- 数百行の最小ランタイムで、タイマーとチャネルを扱う例を示している",
].join("\n");
const READY_SELECTION_SECONDARY =
  "選択範囲:\nFuture は poll されるたびに Ready か Pending を返す状態機械であり、Waker を通じて再開を通知する。";
const CONTEXT_SELECTION_TEXT =
  "来週の定例ミーティングは2/12(木)10:00-11:00、Google Meetで実施します。";
const CONTEXT_SELECTION_SECONDARY = `選択範囲:\n${CONTEXT_SELECTION_TEXT}`;
const PROMPT_PRIMARY_TEXT = [
  "了解しました。以下の観点で整理します。",
  "",
  "- 日時: 2/12(木) 10:00-11:00",
  "- 場所: Google Meet",
  "- 目的: 進捗共有と課題確認",
].join("\n");
const MARKDOWN_PRIMARY_TEXT = [
  "要約結果（Markdown）",
  "",
  "- ポイントA",
  "- ポイントB",
  "",
  "`inline-code` を含む例です。",
].join("\n");

const meta = {
  argTypes: {
    calendarUrl: { control: false },
    event: { control: false },
    ics: { control: false },
    mode: { control: false },
    primary: {
      control: "text",
    },
    secondary: {
      control: "text",
    },
    source: { control: false },
    status: { control: false },
    title: { control: false },
  },
  component: OverlayAppStory,
  tags: ["test"],
  title: "Content/Overlay/App/要約・プロンプト",
} satisfies Meta<typeof OverlayAppStory>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Loading: Story = {
  args: {
    mode: "text",
    primary: "",
    secondary: "処理に数秒かかることがあります。",
    source: "selection",
    status: "loading",
    title: "要約",
  },
  play: async ({ canvasElement }) => {
    await waitFor(() => {
      const host = canvasElement.querySelector<HTMLDivElement>(
        "#browser-toolkit-overlay"
      );
      expect(host).toBeTruthy();
      expect(host?.shadowRoot).toBeTruthy();
    });

    const host = canvasElement.querySelector<HTMLDivElement>(
      "#browser-toolkit-overlay"
    );
    const shadow = host?.shadowRoot ?? null;
    expect(shadow).not.toBeNull();
    expect(shadow?.textContent).toContain("処理中…");
    expect(shadow?.querySelector('[data-testid="overlay-copy"]')).toBeNull();
  },
};

export const ActionNotFound: Story = {
  args: {
    mode: "text",
    primary: t("background.contextActions.actionMissing"),
    secondary: "",
    source: "page",
    status: "error",
    title: APP_NAME,
  },
};

export const Ready: Story = {
  args: {
    mode: "text",
    primary: READY_SUMMARY_TEXT,
    secondary: READY_SELECTION_SECONDARY,
    source: "selection",
    status: "ready",
    title: "要約",
  },
  play: async ({ canvasElement }) => {
    await waitFor(() => {
      const host = canvasElement.querySelector<HTMLDivElement>(
        "#browser-toolkit-overlay"
      );
      const shadow = host?.shadowRoot ?? null;
      expect(
        shadow?.querySelector('[data-testid="overlay-copy"]')
      ).toBeTruthy();
    });

    const host = canvasElement.querySelector<HTMLDivElement>(
      "#browser-toolkit-overlay"
    );
    const shadow = host?.shadowRoot ?? null;
    const copyButton = shadow?.querySelector<HTMLElement>(
      '[data-testid="overlay-copy"]'
    );
    const closeButton = shadow?.querySelector<HTMLElement>(
      '[data-testid="overlay-close"]'
    );
    const chatRow = shadow?.querySelector<HTMLElement>(
      ".mbu-overlay-chat-input-row"
    );
    const sendButton = shadow?.querySelector<HTMLElement>(
      '[aria-label="フォローアップを送信"]'
    );
    const selectionSummary = shadow?.querySelector<HTMLElement>(
      ".mbu-overlay-aux-summary"
    );
    const primary = shadow?.querySelector<HTMLElement>(
      ".mbu-overlay-primary-text"
    );
    if (!(
      shadow &&
      copyButton &&
      closeButton &&
      chatRow &&
      sendButton &&
      primary
    )) {
      throw new Error("overlay controls not found");
    }

    const copyRect = copyButton.getBoundingClientRect();
    const primaryRect = primary.getBoundingClientRect();
    const chatRowRect = chatRow.getBoundingClientRect();
    const sendRect = sendButton.getBoundingClientRect();
    expect(copyRect.top).toBeLessThanOrEqual(primaryRect.top + 2);
    expect(copyRect.width).toBeCloseTo(32, 1);
    expect(sendRect.width).toBeCloseTo(28, 1);
    expect(sendRect.right).toBeLessThanOrEqual(chatRowRect.right - 1);
    expect(copyButton.querySelector("svg")).toBeTruthy();
    expect(closeButton.querySelector("svg")).toBeTruthy();
    expect(sendButton.getAttribute("title")).toBe("フォローアップを送信");
    expect(sendButton.hasAttribute("disabled")).toBe(true);
    expect(sendRect.top).toBeGreaterThanOrEqual(chatRowRect.top - 1);
    expect(sendRect.bottom).toBeLessThanOrEqual(chatRowRect.bottom + 1);
    if (selectionSummary) {
      const selectionRect = selectionSummary.getBoundingClientRect();
      expect(selectionRect.top).toBeGreaterThanOrEqual(copyRect.bottom + 8);
    }
  },
};

export const PromptReady: Story = {
  args: {
    mode: "text",
    primary: PROMPT_PRIMARY_TEXT,
    secondary: CONTEXT_SELECTION_SECONDARY,
    source: "selection",
    status: "ready",
    title: "プロンプト",
  },
  play: async ({ canvasElement }) => {
    await waitFor(() => {
      const host = canvasElement.querySelector<HTMLDivElement>(
        "#browser-toolkit-overlay"
      );
      const shadow = host?.shadowRoot ?? null;
      expect(
        shadow?.querySelector('[data-testid="overlay-copy"]')
      ).toBeTruthy();
    });

    const host = canvasElement.querySelector<HTMLDivElement>(
      "#browser-toolkit-overlay"
    );
    const shadow = host?.shadowRoot ?? null;
    const title = shadow?.querySelector(`.${overlayClassNames.title}`);
    const chip = shadow?.querySelector(`.${overlayClassNames.chip}`);
    const auxSummary = shadow?.querySelector(".mbu-overlay-aux-summary");
    const quote = shadow?.querySelector(".mbu-overlay-quote");

    expect(title?.textContent).toContain("プロンプト");
    expect(chip?.textContent).toContain("選択範囲");
    expect(auxSummary?.textContent).toContain("選択したテキスト");
    expect(quote?.textContent).toContain("Google Meet");
    expect(shadow?.querySelector(".mbu-overlay-secondary-text")).toBeNull();
  },
};

export const ThemeToggle: Story = {
  args: {
    mode: "text",
    primary: "要約結果（storybook）",
    secondary: "選択範囲:\n引用テキスト",
    source: "selection",
    status: "ready",
    title: "要約",
  },
  play: async ({ canvasElement }) => {
    await waitFor(() => {
      const host = canvasElement.querySelector<HTMLDivElement>(
        "#browser-toolkit-overlay"
      );
      const shadow = host?.shadowRoot ?? null;
      expect(
        shadow?.querySelector('[data-testid="overlay-theme"]')
      ).toBeTruthy();
    });

    const host = canvasElement.querySelector<HTMLDivElement>(
      "#browser-toolkit-overlay"
    );
    const shadow = host?.shadowRoot ?? null;
    const themeButton = shadow?.querySelector<HTMLButtonElement>(
      '[data-testid="overlay-theme"]'
    );
    if (!themeButton) {
      throw new Error("overlay theme button not found");
    }

    expect(themeButton.getAttribute("aria-label")).toContain("自動");

    await userEvent.click(themeButton);
    await waitFor(() => {
      expect(themeButton.getAttribute("aria-label")).toContain("ライト");
    });

    await userEvent.click(themeButton);
    await waitFor(() => {
      expect(themeButton.getAttribute("aria-label")).toContain("ダーク");
    });

    await userEvent.click(themeButton);
    await waitFor(() => {
      expect(themeButton.getAttribute("aria-label")).toContain("自動");
    });
  },
};

export const MarkdownToggle: Story = {
  args: {
    mode: "text",
    primary: MARKDOWN_PRIMARY_TEXT,
    secondary: CONTEXT_SELECTION_SECONDARY,
    source: "selection",
    status: "ready",
    title: "要約",
  },
  play: async ({ canvasElement }) => {
    await waitFor(() => {
      const host = canvasElement.querySelector<HTMLDivElement>(
        "#browser-toolkit-overlay"
      );
      const shadow = host?.shadowRoot ?? null;
      expect(
        shadow?.querySelector('[data-testid="overlay-markdown"]')
      ).toBeTruthy();
    });

    const host = canvasElement.querySelector<HTMLDivElement>(
      "#browser-toolkit-overlay"
    );
    const shadow = host?.shadowRoot ?? null;
    const markdownButton = shadow?.querySelector<HTMLButtonElement>(
      '[data-testid="overlay-markdown"]'
    );
    if (!markdownButton) {
      throw new Error("overlay markdown button not found");
    }

    expect(markdownButton.getAttribute("aria-label")).toContain(
      "Markdown表示に切り替え"
    );
    expect(
      shadow?.querySelector(`.${overlayClassNames.primaryMarkdown}`)
    ).toBeNull();

    await userEvent.click(markdownButton);
    await waitFor(() => {
      expect(markdownButton.getAttribute("aria-label")).toContain(
        "シンプル表示に切り替え"
      );
    });

    const markdownRoot = shadow?.querySelector<HTMLElement>(
      `.${overlayClassNames.primaryMarkdown}`
    );
    expect(markdownRoot).not.toBeNull();
    expect(markdownRoot?.querySelector("ul")).not.toBeNull();
  },
};

export const ReadyLongText: Story = {
  args: {
    mode: "text",
    primary: LONG_PRIMARY_TEXT,
    secondary: "選択範囲:\n引用テキスト",
    source: "selection",
    status: "ready",
    title: "要約",
  },
  play: async ({ canvasElement }) => {
    await waitFor(() => {
      const host = canvasElement.querySelector<HTMLDivElement>(
        "#browser-toolkit-overlay"
      );
      const shadow = host?.shadowRoot ?? null;
      expect(
        shadow?.querySelector('[data-testid="overlay-copy"]')
      ).toBeTruthy();
    });

    const host = canvasElement.querySelector<HTMLDivElement>(
      "#browser-toolkit-overlay"
    );
    const shadow = host?.shadowRoot ?? null;
    const panel = shadow?.querySelector<HTMLElement>(
      `.${overlayClassNames.panel}`
    );
    const body = shadow?.querySelector<HTMLElement>(".mbu-overlay-body");
    const copyButton = shadow?.querySelector<HTMLElement>(
      '[data-testid="overlay-copy"]'
    );
    const primary = shadow?.querySelector<HTMLElement>(
      ".mbu-overlay-primary-text"
    );
    if (!(panel && body && copyButton && primary)) {
      throw new Error("overlay elements not found");
    }

    await waitFor(() => {
      expect(body.scrollHeight).toBeGreaterThan(body.clientHeight);
    });

    const copyRect = copyButton.getBoundingClientRect();
    const primaryRect = primary.getBoundingClientRect();
    expect(copyRect.top).toBeLessThanOrEqual(primaryRect.top + 2);

    expect(panel.scrollWidth).toBeLessThanOrEqual(panel.clientWidth + 1);
  },
};

export const ReadyStylesApplied: Story = {
  args: {
    mode: "text",
    primary: "要約結果（storybook）",
    secondary: "選択範囲:\n引用テキスト",
    source: "selection",
    status: "ready",
    title: "要約",
  },
  play: async ({ canvasElement }) => {
    await waitFor(() => {
      const host = canvasElement.querySelector<HTMLDivElement>(
        "#browser-toolkit-overlay"
      );
      const shadow = host?.shadowRoot ?? null;
      expect(host).toBeTruthy();
      expect(shadow).toBeTruthy();
      expect(shadow?.querySelector(`.${overlayClassNames.panel}`)).toBeTruthy();
    });

    const host = canvasElement.querySelector<HTMLDivElement>(
      "#browser-toolkit-overlay"
    );
    const shadow = host?.shadowRoot ?? null;
    const panel = shadow?.querySelector<HTMLElement>(
      `.${overlayClassNames.panel}`
    );

    if (!(host && shadow && panel)) {
      throw new Error("overlay host/shadow/panel not mounted");
    }

    await waitFor(() => {
      expect(
        getComputedStyle(host).getPropertyValue("--primitive-space-7").trim()
      ).toBe("16px");
    });

    await waitFor(() => {
      expect(
        getComputedStyle(host).getPropertyValue("--mbu-surface").trim()
      ).not.toBe("");
    });

    await waitFor(() => {
      const styles = getComputedStyle(panel);
      expect(styles.display).toBe("grid");
      expect(styles.borderTopStyle).toBe("solid");
      expect(styles.borderTopWidth).toBe("1px");
    });
  },
};

export const ReadyStylesFallbackApplied: Story = {
  args: {
    mode: "text",
    primary: "要約結果（storybook）",
    secondary: "選択範囲:\n引用テキスト",
    source: "selection",
    status: "ready",
    title: "要約",
  },
  play: async ({ canvasElement }) => {
    await waitFor(
      () => {
        const host = canvasElement.querySelector<HTMLDivElement>(
          "#browser-toolkit-overlay-fallback"
        );
        const shadow = host?.shadowRoot ?? null;
        expect(host).toBeTruthy();
        expect(shadow).toBeTruthy();
        expect(
          shadow?.querySelector(`.${overlayClassNames.panel}`)
        ).toBeTruthy();
      },
      { timeout: 5000 }
    );

    const host = canvasElement.querySelector<HTMLDivElement>(
      "#browser-toolkit-overlay-fallback"
    );
    const shadow = host?.shadowRoot ?? null;
    const panel = shadow?.querySelector<HTMLElement>(
      `.${overlayClassNames.panel}`
    );

    if (!(host && shadow && panel)) {
      throw new Error("overlay host/shadow/panel not mounted");
    }

    await waitFor(
      () => {
        expect(
          getComputedStyle(host).getPropertyValue("--primitive-space-7").trim()
        ).toBe("");
      },
      { timeout: 5000 }
    );

    await waitFor(
      () => {
        expect(
          getComputedStyle(host).getPropertyValue("--mbu-surface").trim()
        ).not.toBe("");
      },
      { timeout: 5000 }
    );

    await waitFor(
      () => {
        const styles = getComputedStyle(panel);
        expect(styles.backgroundColor).not.toBe("rgba(0, 0, 0, 0)");
      },
      { timeout: 5000 }
    );
  },
  render: (args) => <OverlayAppFallbackStory {...args} />,
};
