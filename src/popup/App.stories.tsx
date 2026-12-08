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

async function expectTabEntersPanelControl(canvasElement: HTMLElement) {
  const canvas = within(canvasElement);
  await userEvent.click(await canvas.findByRole("tab", { name: "アクション" }));
  const panel = await canvas.findByRole("tabpanel", { name: "アクション" });
  await waitFor(() => {
    expect(within(panel).getAllByRole("button").length).toBeGreaterThan(0);
  });
  expect(panel.tabIndex).toBe(-1);

  const [control] = within(panel).getAllByRole("button");
  control.focus();
  await userEvent.tab({ shift: true });
  expect(panel.ownerDocument.activeElement).not.toBe(panel);
  expect(getComputedStyle(panel).outlineStyle).toBe("none");

  await userEvent.tab();
  expect(panel.ownerDocument.activeElement).not.toBe(panel);
  expect(panel.contains(panel.ownerDocument.activeElement)).toBe(true);
  expect(getComputedStyle(panel).outlineStyle).toBe("none");
  expect(getComputedStyle(control).outlineStyle).toBe("solid");
}

async function expectTextOnlyPanelRingInside(canvasElement: HTMLElement) {
  const canvas = within(canvasElement);
  await userEvent.click(
    await canvas.findByRole("tab", { name: "アクション履歴" })
  );
  const panel = await canvas.findByRole("tabpanel", { name: "アクション履歴" });
  await waitFor(() => {
    expect(panel.tabIndex).toBe(0);
  });
  expect(within(panel).queryAllByRole("button")).toHaveLength(0);

  await userEvent.tab();
  panel.focus();
  expect(panel.matches(":focus-visible")).toBe(true);

  const style = getComputedStyle(panel);
  const width = Number.parseFloat(style.outlineWidth);
  const offset = Number.parseFloat(style.outlineOffset);
  expect(style.outlineStyle).toBe("solid");
  expect(width).toBeGreaterThan(0);
  expect(offset).toBeLessThan(0);
  expect(offset + width).toBeLessThanOrEqual(0);
}

export const TabPanelIsNotATabStop: Story = {
  play: async ({ canvasElement }) => {
    await expectTabEntersPanelControl(canvasElement);
  },
};

export const TabPanelIsNotATabStopDark: Story = {
  globals: { theme: "dark" },
  play: async ({ canvasElement }) => {
    await expectTabEntersPanelControl(canvasElement);
  },
};

export const TextOnlyTabPanelFocusRing: Story = {
  args: {
    surface: "options",
  },
  play: async ({ canvasElement }) => {
    await expectTextOnlyPanelRingInside(canvasElement);
  },
};

export const TextOnlyTabPanelFocusRingDark: Story = {
  args: {
    surface: "options",
  },
  globals: { theme: "dark" },
  play: async ({ canvasElement }) => {
    await expectTextOnlyPanelRingInside(canvasElement);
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
