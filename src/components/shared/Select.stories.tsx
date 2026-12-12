import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { expect, userEvent, waitFor, within } from "storybook/test";
import {
  Select,
  type SelectOption,
  type SelectOptionGroup,
} from "@/components/shared/Select";

const OPTIONS: SelectOption[] = [
  { label: "GPT-4o", value: "gpt-4o" },
  { label: "GPT-4o mini", value: "gpt-4o-mini" },
];

const TRIGGER_TEST_ID = "select-story-trigger";

type SelectStoryProps = {
  variant: "pattern" | "token";
};

function SelectStory({ variant }: SelectStoryProps): React.JSX.Element {
  const [value, setValue] = useState<string | null>(OPTIONS[0].value);

  return (
    <Select
      ariaLabel="モデル"
      name="model"
      onValueChange={setValue}
      options={OPTIONS}
      triggerTestId={TRIGGER_TEST_ID}
      value={value}
      variant={variant}
    />
  );
}

function SelectResizeStory(): React.JSX.Element {
  const [value, setValue] = useState<string | null>(OPTIONS[0].value);

  return (
    <div style={{ paddingBottom: 400, paddingTop: 400 }}>
      <Select
        ariaLabel="モデル"
        name="model"
        onValueChange={setValue}
        options={OPTIONS}
        triggerTestId={TRIGGER_TEST_ID}
        value={value}
        variant="token"
      />
    </div>
  );
}

const DESCRIBED_OPTIONS: SelectOption[] = [
  {
    description: "プロパティだけを保存します。",
    label: "リンクのみ",
    value: "link",
  },
  {
    description: "プロパティに加えて、ページの本文も保存します。",
    label: "Web ページ",
    value: "page",
  },
];

function SelectDescriptionStory(): React.JSX.Element {
  const [value, setValue] = useState<string | null>(DESCRIBED_OPTIONS[0].value);

  return (
    <Select
      ariaLabel="内容"
      onValueChange={setValue}
      options={DESCRIBED_OPTIONS}
      triggerTestId={TRIGGER_TEST_ID}
      value={value}
      variant="token"
    />
  );
}

const GROUPED_OPTIONS: (SelectOption | SelectOptionGroup)[] = [
  {
    label: "ページから取得",
    options: [
      { label: "ページタイトル", value: "page-title" },
      { label: "ページ URL", value: "url" },
    ],
  },
  { label: "固定値", value: "fixed" },
  { label: "なし", value: "none" },
];

const NARROW_TRIGGER_WIDTH = 96;

function SelectGroupStory({
  popupWidth,
}: {
  popupWidth?: "anchor" | "content";
}): React.JSX.Element {
  const [value, setValue] = useState<string | null>("none");

  return (
    <div style={{ width: NARROW_TRIGGER_WIDTH }}>
      <Select
        ariaLabel="取得元"
        onValueChange={setValue}
        options={GROUPED_OPTIONS}
        popupWidth={popupWidth}
        triggerTestId={TRIGGER_TEST_ID}
        value={value}
        variant="pattern"
      />
    </div>
  );
}

function getPopup(): HTMLElement | null {
  return document.body.querySelector<HTMLElement>(".mbu-select-popup");
}

function getItems(): HTMLElement[] {
  return Array.from(
    document.body.querySelectorAll<HTMLElement>(".mbu-select-item")
  );
}

const meta = {
  argTypes: {
    variant: { control: false },
  },
  component: SelectStory,
  tags: ["test"],
  title: "Components/Shared/Select",
} satisfies Meta<typeof SelectStory>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Token: Story = {
  args: {
    variant: "token",
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const trigger = canvas.getByTestId(TRIGGER_TEST_ID);

    expect(trigger.className).toContain("token-input");
    expect(trigger.getAttribute("aria-expanded")).not.toBe("true");
    await waitFor(
      () => {
        expect(getComputedStyle(trigger).borderRadius).toBe("12px");
        expect(getComputedStyle(trigger).padding).toBe("10px 12px");
      },
      { timeout: 5000 }
    );

    await userEvent.click(trigger);

    await waitFor(() => {
      expect(trigger.getAttribute("aria-expanded")).toBe("true");
    });

    const popup = await waitFor(() => {
      const el = getPopup();
      if (!el) {
        throw new Error("select popup not found");
      }
      return el;
    });

    await waitFor(() => {
      expect(getComputedStyle(popup).borderRadius).toBe("12px");
    });

    const rect = popup.getBoundingClientRect();
    expect(rect.width).toBeGreaterThan(0);
    expect(rect.height).toBeGreaterThan(0);

    const items = getItems();
    expect(items).toHaveLength(OPTIONS.length);

    const list = popup.querySelector(".mbu-select-list");
    expect(list && list.scrollHeight <= list.clientHeight).toBe(true);
    expect(
      list && getComputedStyle(list).getPropertyValue("--mbu-select-list-fade")
    ).toBe("0px");

    const secondItem = items.find((item) =>
      item.textContent?.includes("GPT-4o mini")
    );
    if (!secondItem) {
      throw new Error("second option not found");
    }
    await userEvent.click(secondItem);

    await waitFor(() => {
      expect(trigger.getAttribute("aria-expanded")).not.toBe("true");
    });
    expect(trigger.textContent).toContain("GPT-4o mini");
  },
};

export const Pattern: Story = {
  args: {
    variant: "pattern",
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const trigger = canvas.getByTestId(TRIGGER_TEST_ID);

    expect(trigger.className).toContain("pattern-input");

    await userEvent.click(trigger);

    await waitFor(() => {
      expect(trigger.getAttribute("aria-expanded")).toBe("true");
    });

    const popup = await waitFor(() => {
      const el = getPopup();
      if (!el) {
        throw new Error("select popup not found");
      }
      return el;
    });

    const rect = popup.getBoundingClientRect();
    expect(rect.width).toBeGreaterThan(0);
    expect(rect.height).toBeGreaterThan(0);
    expect(getItems()).toHaveLength(OPTIONS.length);
  },
};

export const SurvivesWindowResize: Story = {
  args: {
    variant: "token",
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const trigger = canvas.getByTestId(TRIGGER_TEST_ID);

    await userEvent.click(trigger);

    await waitFor(() => {
      expect(trigger.getAttribute("aria-expanded")).toBe("true");
    });

    await waitFor(() => {
      const el = getPopup();
      if (!el) {
        throw new Error("select popup not found");
      }
      return el;
    });

    window.dispatchEvent(new Event("resize"));

    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    const popup = getPopup();
    if (!popup) {
      throw new Error("select popup closed after window resize");
    }
    const rect = popup.getBoundingClientRect();
    expect(rect.width).toBeGreaterThan(0);
    expect(rect.height).toBeGreaterThan(0);
  },
  render: () => <SelectResizeStory />,
};

export const WithDescription: Story = {
  args: {
    variant: "token",
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const trigger = canvas.getByTestId(TRIGGER_TEST_ID);

    expect(trigger.textContent).toContain("リンクのみ");
    expect(trigger.textContent).not.toContain("プロパティだけを保存します。");

    await userEvent.click(trigger);

    await waitFor(() => {
      expect(getItems()).toHaveLength(DESCRIBED_OPTIONS.length);
    });

    const [selected, other] = getItems();
    const label = selected.querySelector(".mbu-select-item-body > div");
    const description = selected.querySelector(".mbu-select-item-description");
    const indicator = selected.querySelector(".mbu-select-indicator");
    if (!(label && description && indicator)) {
      throw new Error("described option parts not found");
    }
    expect(description.textContent).toBe("プロパティだけを保存します。");
    await waitFor(() => {
      expect(description.getBoundingClientRect().top).toBeGreaterThanOrEqual(
        label.getBoundingClientRect().bottom
      );
      expect(
        Number.parseFloat(getComputedStyle(description).fontSize)
      ).toBeLessThan(Number.parseFloat(getComputedStyle(label).fontSize));
      expect(indicator.getBoundingClientRect().left).toBeGreaterThanOrEqual(
        description.getBoundingClientRect().right
      );
    });
    expect(
      other.querySelector(".mbu-select-item-description")?.textContent
    ).toBe("プロパティに加えて、ページの本文も保存します。");

    await waitFor(() => {
      expect(getComputedStyle(other).pointerEvents).not.toBe("none");
    });
    await userEvent.click(other);
    await waitFor(() => {
      expect(trigger.textContent).toContain("Web ページ");
    });
    expect(trigger.textContent).not.toContain("本文も保存します。");
  },
  render: () => <SelectDescriptionStory />,
};

export const Groups: Story = {
  args: {
    variant: "pattern",
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const trigger = canvas.getByTestId(TRIGGER_TEST_ID);
    expect(trigger.textContent).toContain("なし");

    await userEvent.click(trigger);
    await waitFor(() => {
      expect(getItems()).toHaveLength(4);
    });

    const popup = getPopup();
    const group = popup?.querySelector<HTMLElement>(".mbu-select-group");
    const label = popup?.querySelector(".mbu-select-group-label");
    if (!(popup && group && label)) {
      throw new Error("select group parts not found");
    }
    expect(label.textContent).toBe("ページから取得");
    expect(Number.parseFloat(getComputedStyle(label).fontSize)).toBeLessThan(
      Number.parseFloat(getComputedStyle(getItems()[0]).fontSize)
    );
    const names = (items: Element[]) =>
      items.map((item) => item.textContent?.replace("✓", "").trim());
    expect(names(getItems())).toEqual([
      "ページタイトル",
      "ページ URL",
      "固定値",
      "なし",
    ]);
    expect(
      names(Array.from(group.querySelectorAll(".mbu-select-item")))
    ).toEqual(["ページタイトル", "ページ URL"]);
    expect(
      group.nextElementSibling?.classList.contains("mbu-select-separator")
    ).toBe(true);
    await waitFor(() => {
      expect(Math.round(popup.getBoundingClientRect().width)).toBe(
        Math.round(trigger.getBoundingClientRect().width)
      );
    });

    await userEvent.click(getItems()[1]);
    await waitFor(() => {
      expect(trigger.textContent).toContain("ページ URL");
    });
  },
  render: () => <SelectGroupStory />,
};

export const WidePopupOptIn: Story = {
  args: {
    variant: "pattern",
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const trigger = canvas.getByTestId(TRIGGER_TEST_ID);
    await userEvent.click(trigger);
    await waitFor(() => {
      expect(getPopup()).not.toBeNull();
    });
    const popup = getPopup();
    if (!popup) {
      throw new Error("select popup not found");
    }
    await waitFor(() => {
      expect(popup.getBoundingClientRect().width).toBeGreaterThan(
        trigger.getBoundingClientRect().width
      );
    });
    expect(popup.getBoundingClientRect().right).toBeLessThanOrEqual(
      window.innerWidth
    );
  },
  render: () => <SelectGroupStory popupWidth="content" />,
};
