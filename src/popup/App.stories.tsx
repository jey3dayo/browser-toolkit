import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, userEvent, waitFor, within } from "storybook/test";
import { PopupApp, type PopupAppProps } from "./App";

function PopupAppStory(props: PopupAppProps): React.JSX.Element {
  return <PopupApp {...props} />;
}

const meta = {
  args: {
    surface: "popup",
  },
  component: PopupAppStory,
  parameters: {
    layout: "fullscreen",
  },
  tags: ["test"],
  title: "Popup/App",
} satisfies Meta<typeof PopupAppStory>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    const home = await canvas.findByRole("tabpanel", {
      name: "Notion 保存",
    });
    expect(home).toBeVisible();
    expect(
      await within(home).findByRole("button", { name: "再試行" })
    ).toBeVisible();
    expect(
      canvas.getByRole("heading", { level: 1, name: "Notion 保存" })
    ).toBeVisible();

    const labels = Array.from(
      canvasElement.querySelectorAll<HTMLElement>(".nav-label")
    );
    expect(labels.length).toBeGreaterThan(0);
    await waitFor(() => {
      for (const label of labels) {
        const lineHeight = Number.parseFloat(
          getComputedStyle(label).lineHeight
        );
        expect(lineHeight).toBeGreaterThan(0);
        expect(label.getBoundingClientRect().height).toBeLessThan(
          lineHeight * 1.5
        );
      }
    });
  },
};

async function expectTabPanelRingInside(canvasElement: HTMLElement) {
  const canvas = within(canvasElement);
  const home = await canvas.findByRole("tabpanel", { name: "Notion 保存" });
  await userEvent.tab();
  home.focus();
  expect(home.ownerDocument.activeElement).toBe(home);
  expect(home.matches(":focus-visible")).toBe(true);

  const style = getComputedStyle(home);
  const width = Number.parseFloat(style.outlineWidth);
  const offset = Number.parseFloat(style.outlineOffset);
  expect(style.outlineStyle).toBe("solid");
  expect(width).toBeGreaterThan(0);
  expect(offset).toBeLessThan(0);
  expect(offset + width).toBeLessThanOrEqual(0);
}

export const TabPanelFocusRing: Story = {
  globals: { theme: "light" },
  play: async ({ canvasElement }) => {
    await expectTabPanelRingInside(canvasElement);
  },
};

export const TabPanelFocusRingDark: Story = {
  globals: { theme: "dark" },
  play: async ({ canvasElement }) => {
    await expectTabPanelRingInside(canvasElement);
  },
};

export const Options: Story = {
  args: {
    surface: "options",
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    expect(canvas.queryByRole("tab", { name: "アクション" })).toBeNull();
    await userEvent.click(canvas.getByRole("tab", { name: "Notion" }));
    expect(canvas.getByRole("tabpanel", { name: "Notion" })).toBeVisible();

    await userEvent.click(canvas.getByRole("tab", { name: "設定" }));
    await waitFor(() => {
      expect(canvas.getByRole("button", { name: "デバッグ" })).toBeTruthy();
    });

    const debugTrigger = canvas.getByRole("button", { name: "デバッグ" });
    expect(debugTrigger.getAttribute("aria-expanded")).toBe("false");

    await userEvent.click(debugTrigger);
    await waitFor(() => {
      expect(debugTrigger.getAttribute("aria-expanded")).toBe("true");
      expect(canvas.getByTestId("debug-mode-switch")).toBeTruthy();
    });
  },
};
