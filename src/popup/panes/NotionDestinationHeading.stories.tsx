import "@/styles/tokens/primitives.css";
import "@/styles/tokens/semantic.css";
import "@/styles/tokens/components.css";

import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, userEvent, waitFor, within } from "storybook/test";
import { required } from "@/popup/panes/notionStoryMeasure";
import {
  CHIP_GROUP,
  chipStoryMeta,
  createChipRuntime,
  destination,
  ICON,
  PIN,
  type PopupHome,
  storyArgs,
} from "./notionDestinationChipsStoryKit";

const OTHER = "その他";
const WEB_CLIPS_ROW = /^「Web Clips/u;
const LONG_NAME =
  "記事を読んだあとに書き残しておく感想とメモをためておく保存先";

const meta = {
  ...chipStoryMeta,
  title: "Popup/Panes/Notion/Destination heading",
} satisfies Meta<typeof PopupHome>;

export default meta;
type Story = StoryObj<typeof meta>;

function headingNameRange(heading: HTMLElement): Range {
  const range = heading.ownerDocument.createRange();
  range.selectNode(required(heading.lastChild, "destination name text"));
  return range;
}

function verticalCenter({ top, height }: DOMRect): number {
  return top + height / 2;
}

export const SingleForm: Story = {
  args: storyArgs(
    createChipRuntime({
      destinations: [{ ...destination(1, "Web Clips"), icon: PIN }],
      lastFormIndex: 0,
    })
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const heading = await canvas.findByRole("heading", {
      level: 1,
      name: "Web Clips",
    });
    await expect(heading).toBeVisible();
    await expect(heading.getBoundingClientRect().width).toBeGreaterThan(1);
    const icon = required(
      heading.querySelector<HTMLElement>(ICON),
      "destination heading emoji"
    );
    await expect(icon).toHaveTextContent(PIN.emoji);
    await expect(icon).toHaveAttribute("aria-hidden", "true");
    const iconSlot = required(
      icon.parentElement,
      "destination heading emoji slot"
    );
    await expect(iconSlot).toBe(heading.firstElementChild);
    await expect(heading).toHaveAccessibleName("Web Clips");
    const nameBounds = headingNameRange(heading).getBoundingClientRect();
    await expect(
      Math.abs(
        verticalCenter(nameBounds) -
          verticalCenter(icon.getBoundingClientRect())
      )
    ).toBeLessThanOrEqual(1);
    const headingHeight = heading.getBoundingClientRect().height;
    iconSlot.style.display = "none";
    const textHeight = heading.getBoundingClientRect().height;
    iconSlot.style.removeProperty("display");
    await expect(headingHeight).toBe(textHeight);
    await expect(
      canvas.queryByRole("group", { name: CHIP_GROUP })
    ).not.toBeInTheDocument();
    await expect(
      canvas.queryByRole("button", { name: OTHER })
    ).not.toBeInTheDocument();
    await expect(canvas.queryByText("保存先")).not.toBeInTheDocument();
    const switchDestination = canvas.getByRole("button", {
      name: "保存先を切り替え",
    });
    await expect(switchDestination).toBeVisible();
    await userEvent.click(switchDestination);
    const row = await canvas.findByRole("button", { name: WEB_CLIPS_ROW });
    await expect(row.querySelector(ICON)).not.toBeInTheDocument();
    await userEvent.click(row);
    const reopened = await canvas.findByRole("heading", {
      level: 1,
      name: "Web Clips",
    });
    await waitFor(() => expect(reopened).toHaveFocus());
  },
};

export const WrappedHeading: Story = {
  args: storyArgs(
    createChipRuntime({
      destinations: [{ ...destination(1, LONG_NAME), icon: PIN }],
      lastFormIndex: 0,
    })
  ),
  play: async ({ canvasElement }) => {
    const heading = await within(canvasElement).findByRole("heading", {
      level: 1,
      name: LONG_NAME,
    });
    heading.style.maxInlineSize = "200px";
    const lines = headingNameRange(heading).getClientRects();
    await expect(lines.length).toBeGreaterThan(1);
    const firstLine = required(lines[0], "first destination name line");
    const icon = required(heading.querySelector(ICON), "destination emoji");
    await expect(
      Math.abs(
        verticalCenter(firstLine) - verticalCenter(icon.getBoundingClientRect())
      )
    ).toBeLessThanOrEqual(2);
  },
};
