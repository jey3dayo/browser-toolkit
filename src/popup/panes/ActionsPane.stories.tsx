import { Result } from "@praha/byethrow";
import type { Meta, StoryObj } from "@storybook/react-vite";

import { expect, fn, userEvent, waitFor, within } from "storybook/test";
import { ActionsPane, type ActionsPaneProps } from "@/popup/panes/ActionsPane";
import type { RunContextActionRequest } from "@/popup/runtime";
import { createStoryPopupRuntime } from "@/popup/storybook/createStoryPopupRuntime";

function ActionsPaneStory(props: ActionsPaneProps): React.JSX.Element {
  return <ActionsPane {...props} />;
}

const meta = {
  argTypes: {
    navigate: { control: false },
    notify: { control: false },
    runtime: { control: false },
  },
  component: ActionsPaneStory,
  tags: ["test"],
  title: "Popup/Panes/Actions",
} satisfies Meta<typeof ActionsPaneStory>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Basic: Story = {
  args: {
    navigate: fn(),
    notify: { error: fn(), info: fn(), success: fn() },
    runtime: createStoryPopupRuntime({
      background: {
        runContextAction: (message: RunContextActionRequest) => {
          if (message.actionId === "builtin:summarize") {
            return Result.succeed({
              resultType: "text" as const,
              source: "selection" as const,
              text: "要約結果（storybook）",
            });
          }
          return Result.fail("storybook: unknown action");
        },
      },
      local: { openaiApiToken: "sk-storybook" },
    }),
  },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);

    await waitFor(() => {
      expect(canvas.getByRole("button", { name: "要約" })).toBeTruthy();
    });

    const titleInput = canvas.getByTestId("action-editor-title");
    await userEvent.click(titleInput);
    await userEvent.tab({ shift: true });
    await userEvent.tab();
    await expect(titleInput).toHaveFocus();
    expect(titleInput.matches(":focus-visible")).toBe(true);
    const titleFocusStyle = window.getComputedStyle(titleInput);
    expect(titleFocusStyle.outlineStyle).not.toBe("none");
    expect(Number.parseFloat(titleFocusStyle.outlineWidth)).toBeGreaterThan(0);

    await userEvent.click(canvas.getByRole("button", { name: "要約" }));
    await waitFor(() => {
      expect(args.notify.success).toHaveBeenCalledWith("完了しました");
      expect(
        (canvas.getByTestId("action-output") as HTMLTextAreaElement).value
      ).toContain("要約結果（storybook）");
      expect(canvas.getByTestId("action-source").textContent).toContain(
        "選択範囲"
      );
    });

    await userEvent.click(canvas.getByTestId("action-editor-select"));
    const listbox = await within(canvasElement.ownerDocument.body).findByRole(
      "listbox"
    );
    await userEvent.click(
      within(listbox).getByRole("option", { name: "要約" })
    );
    await userEvent.clear(canvas.getByTestId("action-editor-title"));
    await userEvent.type(
      canvas.getByTestId("action-editor-title"),
      "要約（編集テスト）"
    );
    await userEvent.click(canvas.getByTestId("action-editor-save"));

    await waitFor(() => {
      expect(args.notify.success).toHaveBeenCalledWith("保存しました");
      expect(
        canvas.getByRole("button", { name: "要約（編集テスト）" })
      ).toBeTruthy();
    });
  },
};
