import type { Meta, StoryObj } from "@storybook/react-vite";
import { useCallback, useMemo, useState } from "react";
import { expect, fn, userEvent, waitFor, within } from "storybook/test";
import { ChoiceSelect } from "@/components/shared/ChoiceSelect";

const OPTIONS = [
  { id: "red", name: "Red" },
  { id: "green", name: "Green" },
  { id: "blue", name: "Blue" },
];

function removeLabel(name: string): string {
  return `${name}を外す`;
}

function createLabel(name: string): string {
  return `「${name}」を追加`;
}

type ChoiceSelectStoryProps = {
  mode: "multiple" | "single";
  onRequest?: (name: string) => void;
  required?: boolean;
};

function ChoiceSelectStory({
  mode,
  onRequest,
  required,
}: ChoiceSelectStoryProps): React.JSX.Element {
  const create = useMemo(
    () => (onRequest ? { getLabel: createLabel, onRequest } : undefined),
    [onRequest]
  );
  const [single, setSingle] = useState("");
  const [multiple, setMultiple] = useState<string[]>([]);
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
        options={OPTIONS}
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
      emptyMessage="候補がありません"
      id="choice-select-story"
      onSelect={selectSingle}
      options={OPTIONS}
      placeholder="選択"
      required={required}
      selected={single}
      showLabel="開く"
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
    mode: { control: false },
    onRequest: { control: false },
    required: { control: "boolean" },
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
