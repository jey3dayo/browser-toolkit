import { Result } from "@praha/byethrow";
import type { Meta, StoryObj } from "@storybook/react-vite";

import { expect, fn, userEvent, waitFor, within } from "storybook/test";
import {
  CalendarPane,
  type CalendarPaneProps,
} from "@/popup/panes/CalendarPane";
import type { SummarizeEventRequest } from "@/popup/runtime";
import { createStoryPopupRuntime } from "@/popup/storybook/createStoryPopupRuntime";

function CalendarPaneStory(props: CalendarPaneProps): React.JSX.Element {
  return <CalendarPane {...props} />;
}

const meta = {
  argTypes: {
    navigate: { control: false },
    notify: { control: false },
    runtime: { control: false },
  },
  component: CalendarPaneStory,
  tags: ["test"],
  title: "Popup/Panes/Calendar",
} satisfies Meta<typeof CalendarPaneStory>;

export default meta;
type Story = StoryObj<typeof meta>;

const calendarSummary = {
  calendarUrl: "https://calendar.google.com/calendar/render?action=TEMPLATE",
  event: {
    description: "storybook description",
    end: "2025-01-01T11:00:00+09:00",
    location: "オンライン",
    start: "2025-01-01T10:00:00+09:00",
    title: "storybook event",
  },
  eventText: "イベント要約（storybook）",
};

export const Basic: Story = {
  args: {
    navigate: fn(),
    notify: { error: fn(), info: fn(), success: fn() },
    runtime: createStoryPopupRuntime({
      background: {
        summarizeEvent: (_message: SummarizeEventRequest) =>
          Result.succeed(calendarSummary),
      },
      local: { openaiApiToken: "sk-storybook" },
      summaryTarget: {
        source: "selection",
        text: "storybook summary target",
        title: "storybook title",
        url: "https://example.com",
      },
      sync: { calendarTargets: ["google", "ics"] },
    }),
  },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);

    await waitFor(() => {
      expect(canvas.getByRole("button", { name: "抽出する" })).toBeTruthy();
    });

    await userEvent.click(canvas.getByRole("button", { name: "抽出する" }));

    await waitFor(() => {
      expect(args.notify.success).toHaveBeenCalledWith("完了しました");
      expect(
        (canvas.getByTestId("calendar-output") as HTMLTextAreaElement).value
      ).toContain("イベント要約（storybook）");
      expect(canvas.getByTestId("calendar-source").textContent).toContain(
        "選択範囲"
      );
      expect(canvas.getByTestId("calendar-open-google")).toBeEnabled();
      expect(canvas.getByTestId("calendar-download-ics")).toBeEnabled();
    });
  },
};

const pageUrl = `https://example.com/${"event".repeat(180)}`;
const summarizePage = fn(async (_message: SummarizeEventRequest) =>
  Result.succeed(calendarSummary)
);

export const PageConfirmation: Story = {
  args: {
    ...Basic.args,
    runtime: createStoryPopupRuntime({
      activeTab: { id: 1, loading: true, url: pageUrl },
      background: { summarizeEvent: summarizePage },
      local: { openaiApiToken: "sk-storybook" },
      summaryTarget: {
        source: "page",
        text: "イベント詳細",
        title: "イベント",
        url: pageUrl,
      },
      sync: { calendarTargets: ["google", "ics"] },
    }),
  },
  play: async ({ canvasElement }) => {
    summarizePage.mockClear();
    const canvas = within(canvasElement);
    const page = within(canvasElement.ownerDocument.body);
    const trigger = canvas.getByRole("button", { name: "抽出する" });

    await userEvent.click(trigger);
    const dialog = within(
      await page.findByRole("dialog", {
        name: "ページ本文を AI に送信しますか？",
      })
    );
    const cancel = dialog.getByRole("button", { name: "キャンセル" });
    const send = dialog.getByRole("button", { name: "本文を送信" });
    const url = dialog.getByRole("textbox", { name: "対象ページの URL" });
    await waitFor(() => expect(cancel).toHaveFocus());
    await expect(url).toHaveValue(pageUrl);
    expect(url.scrollHeight).toBeGreaterThan(url.clientHeight);
    expect(url.parentElement).toHaveAttribute("data-more", "true");
    await expect(url).toHaveAccessibleDescription(
      "スクロールして URL の全文を確認できます。"
    );
    await expect(send).toBeVisible();
    expect(summarizePage).not.toHaveBeenCalled();
    await userEvent.tab({ shift: true });
    await waitFor(() => expect(url).toHaveFocus());

    let completeSummary: (() => void) | undefined;
    summarizePage.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          completeSummary = () => resolve(Result.succeed(calendarSummary));
        })
    );
    await userEvent.click(send);
    const waiting = await canvas.findByText("結果を待っています。");
    expect(waiting.closest("section")).toHaveAttribute("aria-busy", "true");
    expect(canvas.queryByTestId("calendar-output")).toBeNull();
    completeSummary?.();
    await waitFor(() =>
      expect(canvas.getByTestId("calendar-output")).toHaveValue(
        calendarSummary.eventText
      )
    );
    expect(summarizePage).toHaveBeenCalledTimes(1);

    await userEvent.click(trigger);
    const reopened = within(await page.findByRole("dialog"));
    await waitFor(() =>
      expect(reopened.getByRole("button", { name: "キャンセル" })).toHaveFocus()
    );
    await userEvent.keyboard("{Escape}");

    await waitFor(() => expect(page.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(trigger).toHaveFocus());
    await expect(canvas.getByTestId("calendar-output")).toHaveValue(
      calendarSummary.eventText
    );
    await expect(canvas.getByTestId("calendar-source")).toHaveTextContent(
      "ページ本文"
    );
    await expect(canvas.getByTestId("calendar-copy")).toBeEnabled();
    await expect(canvas.getByTestId("calendar-open-google")).toBeEnabled();
    await expect(canvas.getByTestId("calendar-download-ics")).toBeEnabled();
    expect(summarizePage).toHaveBeenCalledTimes(1);

    await userEvent.click(trigger);
    const cancelled = within(await page.findByRole("dialog"));
    await userEvent.click(
      cancelled.getByRole("button", { name: "キャンセル" })
    );
    await waitFor(() => expect(page.queryByRole("dialog")).toBeNull());
    expect(summarizePage).toHaveBeenCalledTimes(1);
  },
};
