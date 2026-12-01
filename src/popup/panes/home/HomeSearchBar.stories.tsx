import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent, within } from "storybook/test";
import { HomeSearchBar } from "@/popup/panes/home/HomeSearchBar";
import { createStoryPopupRuntime } from "@/popup/storybook/createStoryPopupRuntime";

function createRuntime() {
  const base = createStoryPopupRuntime({
    activeTab: {
      id: 17,
      title: "タブのタイトル",
      url: "https://example.test/article",
    },
    sync: {
      searchEngineGroups: [
        {
          enabled: true,
          engineIds: ["engine:beta", "engine:off", "engine:alpha"],
          id: "group:pair",
          name: "ペア",
        },
      ],
      searchEngines: [
        {
          enabled: true,
          id: "engine:alpha",
          name: "Alpha",
          urlTemplate: "https://a.test/?q={query}&t={title}",
        },
        {
          enabled: false,
          id: "engine:off",
          name: "Off",
          urlTemplate: "https://off.test/?q={query}",
        },
        {
          enabled: true,
          id: "engine:beta",
          name: "Beta",
          urlTemplate: "https://b.test/?q={query}",
        },
      ],
    },
  });
  return { ...base, openUrl: fn() };
}

const meta = {
  args: {
    isActive: true,
    notify: { error: fn(), info: fn(), success: fn() },
  },
  argTypes: {
    notify: { control: false },
    runtime: { control: false },
  },
  component: HomeSearchBar,
  tags: ["test"],
  title: "Popup/Panes/Home/SearchBar",
} satisfies Meta<typeof HomeSearchBar>;

export default meta;
type Story = StoryObj<typeof meta>;

export const BlankQueryIsDisabled: Story = {
  args: { runtime: createRuntime() },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const input = canvas.getByRole("searchbox", { name: "検索語" });
    await expect(input).toHaveFocus();
    const alpha = await canvas.findByRole("button", { name: "Alpha" });
    await expect(alpha).toBeDisabled();
    await expect(canvas.getByRole("button", { name: "ペア" })).toBeDisabled();

    await userEvent.type(input, "   {Enter}");
    await expect(args.runtime.openUrl).not.toHaveBeenCalled();
  },
};

export const EnterOpensFirstEngine: Story = {
  args: { runtime: createRuntime() },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await canvas.findByRole("button", { name: "Alpha" });
    await userEvent.type(
      canvas.getByRole("searchbox", { name: "検索語" }),
      "東京{Enter}"
    );
    await expect(args.runtime.openUrl).toHaveBeenCalledTimes(1);
    await expect(args.runtime.openUrl).toHaveBeenCalledWith(
      `https://a.test/?q=${encodeURIComponent("東京")}&t=${encodeURIComponent("タブのタイトル")}`
    );
  },
};

export const GroupOpensEnabledEngines: Story = {
  args: { runtime: createRuntime() },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.type(
      canvas.getByRole("searchbox", { name: "検索語" }),
      "kw"
    );
    await userEvent.click(await canvas.findByRole("button", { name: "ペア" }));
    await expect(args.runtime.openUrl).toHaveBeenCalledTimes(2);
    await expect(args.runtime.openUrl).toHaveBeenNthCalledWith(
      1,
      "https://b.test/?q=kw"
    );
    await expect(args.runtime.openUrl).toHaveBeenNthCalledWith(
      2,
      `https://a.test/?q=kw&t=${encodeURIComponent("タブのタイトル")}`
    );
  },
};
