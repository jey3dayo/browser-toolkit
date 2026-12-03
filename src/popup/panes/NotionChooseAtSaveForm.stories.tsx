import "@/styles/tokens/primitives.css";
import "@/styles/tokens/semantic.css";
import "@/styles/base.css";
import "@/styles/layout.css";
import "@/styles/utilities.css";
import "@/styles/tokens/components.css";

import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, userEvent, within } from "storybook/test";
import type { NotionForm } from "@/schemas/notion";
import { sakeProperties } from "./notionChooseAtSaveStoryFixtures";
import { fixedChoiceForm, storyRuntime } from "./notionOptionsStoryFixtures";
import {
  OptionsSurface,
  openEditor,
  optionsStoryArgs,
  optionsViewports,
} from "./notionOptionsStorySurface";

const sakeForm: NotionForm = {
  ...fixedChoiceForm,
  defaults: [],
  fieldSettings: [{ hidden: true, propertyId: "category" }],
  fieldSources: [
    { propertyId: "rank", source: "none", type: "select" },
    { propertyId: "category", source: "none", type: "select" },
    { propertyId: "tags", source: "none", type: "multi_select" },
  ],
  urlPropertyId: undefined,
};

const meta = {
  args: optionsStoryArgs(storyRuntime(sakeForm, sakeProperties)),
  component: OptionsSurface,
  globals: { theme: "light", viewport: { value: "optionsWide" } },
  parameters: {
    layout: "fullscreen",
    viewport: { options: optionsViewports },
  },
  tags: ["test"],
  title: "Popup/Panes/Notion Choose At Save Form",
} satisfies Meta<typeof OptionsSurface>;

export default meta;
type Story = StoryObj<typeof meta>;

const optionLabels = (page: ReturnType<typeof within>) =>
  page.getAllByRole("option").map((option: HTMLElement) => ({
    disabled: option.getAttribute("aria-disabled") === "true",
    label: option.textContent?.replace("✓", "").trim(),
  }));

export const SourceChoices: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const page = within(canvasElement.ownerDocument.body);
    await openEditor(canvas);
    await userEvent.click(
      await canvas.findByRole("button", { name: "「rank」の値の編集" })
    );
    await userEvent.click(canvas.getByLabelText("「rank」の値の取得元"));
    await expect(optionLabels(page)).toEqual([
      { disabled: false, label: "なし" },
      { disabled: false, label: "固定値" },
      { disabled: false, label: "保存時に選択する" },
    ]);
    await userEvent.click(
      page.getByRole("option", { name: "保存時に選択する" })
    );
    await expect(
      canvas.getByLabelText("「rank」の値の取得元")
    ).toHaveTextContent("保存時に選択する");
    await userEvent.click(
      canvas.getByRole("button", { name: "「rank」の編集欄" })
    );
    await expect(canvas.getByText("保存時に選択")).toBeVisible();
  },
};

export const HiddenColumnCannotChoose: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const page = within(canvasElement.ownerDocument.body);
    await openEditor(canvas);
    await userEvent.click(
      await canvas.findByRole("button", { name: "「カテゴリ」の値の編集" })
    );
    await userEvent.click(canvas.getByLabelText("「カテゴリ」の値の取得元"));
    await expect(optionLabels(page).at(-1)).toEqual({
      disabled: true,
      label: "保存時に選択する",
    });
  },
};
