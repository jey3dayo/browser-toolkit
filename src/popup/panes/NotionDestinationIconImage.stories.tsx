import "@/styles/tokens/primitives.css";
import "@/styles/tokens/semantic.css";
import "@/styles/tokens/components.css";

import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, waitFor, within } from "storybook/test";
import { distinct, required } from "@/popup/panes/notionStoryMeasure";
import type { NotionDatabaseOption } from "@/schemas/notion";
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

const WIDE_IMAGE = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 16"><rect width="48" height="16" fill="#0a7e8c"/><path d="M4 8l4 4 8-8" fill="none" stroke="#fff" stroke-width="3"/></svg>'
)}`;
const LOADED_ICON = {
  type: "external",
  url: WIDE_IMAGE,
} satisfies NotionDatabaseOption["icon"];
const FAILED_ICON = {
  type: "external",
  url: "data:image/png;base64,AAAA",
} satisfies NotionDatabaseOption["icon"];
const PENDING_URL = "https://icons.example.test/pending.png";
const PENDING_ICON = {
  type: "external",
  url: PENDING_URL,
} satisfies NotionDatabaseOption["icon"];

function holdPendingImages(): () => void {
  const original = Element.prototype.setAttribute;
  const descriptor = Object.getOwnPropertyDescriptor(
    HTMLImageElement.prototype,
    "src"
  );
  Element.prototype.setAttribute = function setAttribute(
    this: Element,
    name: string,
    value: string
  ) {
    if (
      this instanceof HTMLImageElement &&
      name === "src" &&
      value === PENDING_URL
    ) {
      return;
    }
    original.call(this, name, value);
  };
  if (descriptor?.set) {
    const assign = descriptor.set;
    Object.defineProperty(HTMLImageElement.prototype, "src", {
      ...descriptor,
      set(value: string) {
        if (value !== PENDING_URL) {
          assign.call(this, value);
        }
      },
    });
  }
  return () => {
    Element.prototype.setAttribute = original;
    if (descriptor) {
      Object.defineProperty(HTMLImageElement.prototype, "src", descriptor);
    }
  };
}

const meta = {
  ...chipStoryMeta,
  title: "Popup/Panes/Notion/Destination icon image",
} satisfies Meta<typeof PopupHome>;

export default meta;
type Story = StoryObj<typeof meta>;

async function expectFrame(
  icon: HTMLElement,
  state: "failed" | "loaded" | "loading"
): Promise<void> {
  await waitFor(() => expect(icon).toHaveAttribute("data-state", state));
  const { height, width } = icon.getBoundingClientRect();
  await expect(width).toBeGreaterThan(0);
  await expect(width).toBe(height);
  await expect(icon).toHaveAttribute("aria-hidden", "true");
}

async function chipsOf(canvasElement: HTMLElement): Promise<HTMLElement[]> {
  const group = await within(canvasElement).findByRole("group", {
    name: CHIP_GROUP,
  });
  return within(group).getAllByRole("button");
}

function iconOf(chip: HTMLElement): HTMLElement | null {
  return chip.querySelector<HTMLElement>(ICON);
}

function chipSizes(chips: HTMLElement[]): {
  heights: number[];
  widths: number[];
} {
  const rects = chips.map((chip) => chip.getBoundingClientRect());
  return {
    heights: rects.map(({ height }) => height),
    widths: rects.map(({ width }) => width),
  };
}

export const ExternalIconStates: Story = {
  args: storyArgs(
    createChipRuntime({
      destinations: [
        { ...destination(1, "完了表示"), icon: LOADED_ICON },
        { ...destination(2, "失敗表示"), icon: FAILED_ICON },
        { ...destination(3, "待機表示"), icon: PENDING_ICON },
      ],
      lastFormIndex: 0,
    })
  ),
  beforeEach: holdPendingImages,
  play: async ({ canvasElement }) => {
    const chips = await chipsOf(canvasElement);
    const [loaded, failed, pending] = chips.map((chip) =>
      required(iconOf(chip), "external icon")
    );
    await expectFrame(loaded, "loaded");
    await expectFrame(failed, "failed");
    await expectFrame(pending, "loading");
    const { heights, widths } = chipSizes(chips);
    await expect(distinct(widths)).toHaveLength(1);
    await expect(distinct(heights)).toHaveLength(1);
    const image = required(loaded.querySelector("img"), "loaded image");
    await expect(getComputedStyle(image).objectFit).toBe("contain");
    const bounds = image.getBoundingClientRect();
    const frame = loaded.getBoundingClientRect();
    await expect(bounds.width).toBeLessThanOrEqual(frame.width);
    await expect(bounds.height).toBeLessThanOrEqual(frame.height);
    await expect(failed.querySelector("img")).toBeNull();
    await expect(pending.querySelector("img")).toHaveAttribute(
      "referrerpolicy",
      "no-referrer"
    );
    await waitFor(() =>
      expect(getComputedStyle(pending).backgroundColor).not.toBe(
        getComputedStyle(failed).backgroundColor
      )
    );
    await expect(getComputedStyle(pending).borderStyle).toBe("none");
    await expect(getComputedStyle(loaded).borderStyle).toBe("none");
    await expect(getComputedStyle(failed).borderStyle).toBe("dashed");
  },
};

export const ExternalIconStatesDark: Story = {
  ...ExternalIconStates,
  globals: { theme: "dark" },
};

export const ExternalIconBaselines: Story = {
  args: storyArgs(
    createChipRuntime({
      destinations: [
        { ...destination(1, "絵文字表"), icon: PIN },
        { ...destination(2, "待機表示"), icon: PENDING_ICON },
        destination(3, "無し表示"),
      ],
      lastFormIndex: 1,
    })
  ),
  beforeEach: holdPendingImages,
  play: async ({ canvasElement }) => {
    const chips = await chipsOf(canvasElement);
    const named = (text: string) =>
      required(
        chips.find((chip) => chip.textContent?.includes(text)),
        text
      );
    const emoji = named("絵文字表");
    const pending = named("待機表示");
    const none = named("無し表示");
    await expectFrame(required(iconOf(pending), "pending icon"), "loading");
    const emojiFrame = required(iconOf(emoji), "emoji icon");
    await expect(emojiFrame.getBoundingClientRect().width).toBe(
      required(iconOf(pending), "pending icon").getBoundingClientRect().width
    );
    await expect(iconOf(none)).toBeNull();
    const { heights, widths } = chipSizes([emoji, pending, none]);
    await expect(distinct(widths.slice(0, 2))).toHaveLength(1);
    await expect(widths[2]).toBeLessThan(widths[0]);
    await expect(distinct(heights)).toHaveLength(1);
  },
};

export const ExternalIconBaselinesDark: Story = {
  ...ExternalIconBaselines,
  globals: { theme: "dark" },
};

export const ExternalIconHeading: Story = {
  args: storyArgs(
    createChipRuntime({
      destinations: [{ ...destination(1, "Web Clips"), icon: PENDING_ICON }],
      lastFormIndex: 0,
    })
  ),
  beforeEach: holdPendingImages,
  play: async ({ canvasElement }) => {
    const heading = await within(canvasElement).findByRole("heading", {
      level: 1,
      name: "Web Clips",
    });
    const icon = required(heading.querySelector<HTMLElement>(ICON), "icon");
    await expectFrame(icon, "loading");
    const iconSlot = required(icon.parentElement, "icon slot");
    const headingHeight = heading.getBoundingClientRect().height;
    iconSlot.style.display = "none";
    const textHeight = heading.getBoundingClientRect().height;
    iconSlot.style.removeProperty("display");
    await expect(headingHeight).toBe(textHeight);
  },
};
