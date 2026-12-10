import type { Meta, StoryObj } from "@storybook/react-vite";
import { useCallback, useMemo, useState } from "react";
import { expect, fn, userEvent, waitFor, within } from "storybook/test";
import { type Choice, ChoiceSelect } from "@/components/shared/ChoiceSelect";
import { NOTION_OPTION_COLORS } from "@/schemas/notion";

const OPTIONS: Choice[] = [
  { color: "red", id: "red", name: "Red" },
  { color: "green", id: "green", name: "Green" },
  { id: "blue", name: "Blue" },
];

const COLOR_OPTIONS = NOTION_OPTION_COLORS.map((color) => ({
  color,
  id: color,
  name: color,
}));

function removeLabel(name: string): string {
  return `${name}を外す`;
}

function createLabel(name: string): string {
  return `「${name}」を追加`;
}

type ChoiceSelectStoryProps = {
  colors?: boolean;
  disabled?: boolean;
  initialSelected?: string;
  mode: "multiple" | "single";
  onRequest?: (name: string) => void;
  required?: boolean;
  valuePill?: boolean;
};

function ChoiceSelectStory({
  colors,
  disabled,
  initialSelected,
  mode,
  onRequest,
  required,
  valuePill,
}: ChoiceSelectStoryProps): React.JSX.Element {
  const options = colors ? COLOR_OPTIONS : OPTIONS;
  const create = useMemo(
    () => (onRequest ? { getLabel: createLabel, onRequest } : undefined),
    [onRequest]
  );
  const [single, setSingle] = useState(initialSelected ?? "");
  const [multiple, setMultiple] = useState<string[]>(
    colors ? COLOR_OPTIONS.map(({ id }) => id) : []
  );
  const selectSingle = useCallback((value: string | null) => {
    setSingle(value ?? "");
  }, []);
  if (mode === "multiple") {
    return (
      <ChoiceSelect
        create={create}
        emptyMessage="候補がありません"
        getRemoveLabel={removeLabel}
        id="choice-select-story"
        multiple
        onSelect={setMultiple}
        options={options}
        placeholder="検索"
        required={required}
        selected={multiple}
      />
    );
  }
  return (
    <ChoiceSelect
      clearLabel="クリア"
      create={create}
      disabled={disabled}
      emptyMessage="候補がありません"
      id="choice-select-story"
      onSelect={selectSingle}
      options={options}
      placeholder="選択"
      required={required}
      selected={single}
      showLabel="開く"
      valuePill={valuePill}
    />
  );
}

function getItems(): HTMLElement[] {
  return Array.from(
    document.body.querySelectorAll<HTMLElement>(".mbu-select-item")
  );
}

const meta = {
  argTypes: {
    colors: { control: "boolean" },
    disabled: { control: "boolean" },
    initialSelected: { control: false },
    mode: { control: false },
    onRequest: { control: false },
    required: { control: "boolean" },
    valuePill: { control: "boolean" },
  },
  component: ChoiceSelectStory,
  tags: ["test"],
  title: "Components/Shared/ChoiceSelect",
} satisfies Meta<typeof ChoiceSelectStory>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Single: Story = {
  args: { mode: "single" },
  play: async ({ canvasElement }) => {
    const input = within(canvasElement).getByRole("combobox");
    expect(input.hasAttribute("aria-required")).toBe(false);
    await userEvent.click(input);
    await waitFor(() => {
      expect(getItems()).toHaveLength(OPTIONS.length);
    });
    await userEvent.click(getItems()[1]);
    await waitFor(() => {
      expect(input).toHaveValue("Green");
    });
  },
};

export const Multiple: Story = {
  args: { mode: "multiple" },
  play: async ({ canvasElement }) => {
    const input = within(canvasElement).getByRole("combobox");
    expect(input.hasAttribute("aria-required")).toBe(false);
    await userEvent.click(input);
    await waitFor(() => {
      expect(getItems()).toHaveLength(OPTIONS.length);
    });
    await userEvent.click(getItems()[0]);
    await waitFor(() => {
      expect(
        within(canvasElement).getByRole("button", { name: "Redを外す" })
      ).toBeTruthy();
    });
  },
};

function colorOf(element: Element | null): string | undefined {
  return element?.getAttribute("data-option-color") ?? undefined;
}

export const ColoredChips: Story = {
  args: { colors: true, mode: "multiple" },
  globals: { theme: "light" },
  play: ({ canvasElement }) => {
    const chips = Array.from(
      canvasElement.querySelectorAll<HTMLElement>(".chip-option")
    );
    expect(chips.map(colorOf)).toEqual([...NOTION_OPTION_COLORS]);
  },
};

export const ColoredChipsDark: Story = {
  args: { colors: true, mode: "multiple" },
  globals: { theme: "dark" },
  play: ({ canvasElement }) => {
    const chips = Array.from(
      canvasElement.querySelectorAll<HTMLElement>(".chip-option")
    );
    expect(chips.map(colorOf)).toEqual([...NOTION_OPTION_COLORS]);
    expect(getComputedStyle(chips[1]).backgroundColor).not.toBe(
      getComputedStyle(chips[0]).backgroundColor
    );
  },
};

export const ColoredCandidates: Story = {
  args: { colors: true, mode: "single" },
  globals: { theme: "light" },
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole("combobox"));
    await waitFor(() => {
      expect(getItems()).toHaveLength(NOTION_OPTION_COLORS.length);
    });
    expect(
      getItems().map((item) => colorOf(item.querySelector(".option-dot")))
    ).toEqual([...NOTION_OPTION_COLORS]);
  },
};

export const StatusPill: Story = {
  args: {
    colors: true,
    initialSelected: "blue",
    mode: "single",
    valuePill: true,
  },
  globals: { theme: "light" },
  play: async ({ canvasElement }) => {
    const input = within(canvasElement).getByRole("combobox");
    expect(input).toHaveValue("blue");
    const pill = canvasElement.querySelector(".mbu-choice-select-pill");
    if (!pill) {
      throw new Error("status pill is missing");
    }
    expect(colorOf(pill)).toBe("blue");
    expect(pill.getAttribute("aria-hidden")).toBe("true");
    expect(getComputedStyle(pill).visibility).toBe("visible");
    const label = pill.querySelector("span");
    if (!label) {
      throw new Error("status pill label is missing");
    }
    const field = getComputedStyle(input);
    const textStart =
      input.getBoundingClientRect().left +
      Number.parseFloat(field.borderLeftWidth) +
      Number.parseFloat(field.paddingLeft);
    expect(
      Math.abs(label.getBoundingClientRect().left - textStart)
    ).toBeLessThanOrEqual(1);
    await userEvent.click(input);
    await waitFor(() => {
      expect(getComputedStyle(pill).visibility).toBe("hidden");
    });
  },
};

function expectPillDimmedLikeInput(canvasElement: HTMLElement) {
  const input = within(canvasElement).getByRole("combobox");
  const pill = canvasElement.querySelector(".mbu-choice-select-pill");
  if (!pill) {
    throw new Error("status pill is missing");
  }
  expect(input).toBeDisabled();
  const dimmed = Number.parseFloat(getComputedStyle(input).opacity);
  expect(dimmed).toBeLessThan(1);
  expect(Number.parseFloat(getComputedStyle(pill).opacity)).toBe(dimmed);
}

export const StatusPillDisabled: Story = {
  args: {
    colors: true,
    disabled: true,
    initialSelected: "blue",
    mode: "single",
    valuePill: true,
  },
  globals: { theme: "light" },
  play: ({ canvasElement }) => expectPillDimmedLikeInput(canvasElement),
};

export const StatusPillDisabledDark: Story = {
  args: {
    colors: true,
    disabled: true,
    initialSelected: "blue",
    mode: "single",
    valuePill: true,
  },
  globals: { theme: "dark" },
  play: ({ canvasElement }) => expectPillDimmedLikeInput(canvasElement),
};

export const RequiredSingle: Story = {
  args: { mode: "single", required: true },
  play: ({ canvasElement }) => {
    const input = within(canvasElement).getByRole("combobox");
    expect(input.getAttribute("aria-required")).toBe("true");
    expect(input.hasAttribute("required")).toBe(false);
  },
};

export const RequiredMultiple: Story = {
  args: { mode: "multiple", required: true },
  play: ({ canvasElement }) => {
    const input = within(canvasElement).getByRole("combobox");
    expect(input.getAttribute("aria-required")).toBe("true");
    expect(input.hasAttribute("required")).toBe(false);
  },
};

export const CreateSingle: Story = {
  args: { mode: "single", onRequest: fn() },
  globals: { theme: "light" },
  play: async ({ args, canvasElement }) => {
    const input = within(canvasElement).getByRole("combobox");
    await userEvent.type(input, "Violet");
    await waitFor(() => {
      expect(getItems().map((item) => item.textContent)).toEqual([
        "「Violet」を追加",
      ]);
    });
    expect(document.body.textContent).not.toContain("候補がありません");
    await userEvent.keyboard("{Enter}");
    await waitFor(() => {
      expect(args.onRequest).toHaveBeenCalledTimes(1);
      expect(args.onRequest).toHaveBeenCalledWith("Violet");
    });
    expect(input).toHaveValue("");
  },
};

export const CreateMultiple: Story = {
  args: { mode: "multiple", onRequest: fn() },
  globals: { theme: "dark" },
  play: async ({ args, canvasElement }) => {
    const input = within(canvasElement).getByRole("combobox");
    await userEvent.type(input, "Gr");
    await waitFor(() => {
      expect(getItems().map((item) => item.textContent)).toEqual([
        "Green",
        "「Gr」を追加",
      ]);
    });
    await userEvent.keyboard("{ArrowDown}{Enter}");
    await waitFor(() => {
      expect(args.onRequest).toHaveBeenCalledTimes(1);
      expect(args.onRequest).toHaveBeenCalledWith("Gr");
    });
    expect(
      within(canvasElement).queryByRole("button", { name: "Greenを外す" })
    ).toBeNull();
  },
};

export const CreateHiddenForExistingName: Story = {
  args: { mode: "single", onRequest: fn() },
  play: async ({ args, canvasElement }) => {
    const input = within(canvasElement).getByRole("combobox");
    await userEvent.type(input, " gREEN ");
    await waitFor(() => {
      expect(getItems().map((item) => item.textContent)).toEqual(["Green"]);
    });
    await userEvent.keyboard("{Enter}");
    expect(args.onRequest).not.toHaveBeenCalled();
  },
};
