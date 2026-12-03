import "@/styles/tokens/primitives.css";
import "@/styles/tokens/semantic.css";
import "@/styles/base.css";
import "@/styles/layout.css";
import "@/styles/utilities.css";
import "@/styles/tokens/components.css";

import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, userEvent, waitFor, within } from "storybook/test";
import type { NotionForm } from "@/schemas/notion";
import { sakeProperties } from "./notionChooseAtSaveStoryFixtures";
import { fixedChoiceForm, storyRuntime } from "./notionOptionsStoryFixtures";
import {
  OptionsSurface,
  openEditor,
  optionsStoryArgs,
  optionsViewports,
} from "./notionOptionsStorySurface";

const AT_SAVE_OPTION = /^保存時に選択する/u;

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
  page.queryAllByRole("option").map((option: HTMLElement) => {
    const reason = option
      .querySelector(".mbu-select-item-description")
      ?.textContent?.trim();
    return {
      disabled: option.getAttribute("aria-disabled") === "true",
      label: option.textContent
        ?.replace("✓", "")
        .replace(reason ?? "", "")
        .trim(),
      reason,
    };
  });

async function openSourceSelect(
  canvas: ReturnType<typeof within>,
  name: string
) {
  await userEvent.click(
    await canvas.findByRole("button", { name: `「${name}」の値の編集` })
  );
  await userEvent.click(
    await canvas.findByLabelText(`「${name}」の値の取得元`)
  );
}

export const SourceChoices: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const page = within(canvasElement.ownerDocument.body);
    await openEditor(canvas);
    await openSourceSelect(canvas, "rank");
    await waitFor(() =>
      expect(optionLabels(page)).toEqual([
        { disabled: false, label: "未選択" },
        { disabled: false, label: "固定値" },
        { disabled: false, label: "保存時に選択する" },
      ])
    );
    await userEvent.click(
      await page.findByRole("option", { name: AT_SAVE_OPTION })
    );
    await waitFor(() =>
      expect(canvas.getByLabelText("「rank」の値の取得元")).toHaveTextContent(
        "保存時に選択する"
      )
    );
    await userEvent.click(
      await canvas.findByRole("button", { name: "「rank」の編集欄" })
    );
    await expect(await canvas.findByText("保存時に選択")).toBeVisible();
  },
};

export const HiddenColumnCannotChoose: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const page = within(canvasElement.ownerDocument.body);
    await openEditor(canvas);
    await openSourceSelect(canvas, "カテゴリ");
    await waitFor(() =>
      expect(optionLabels(page).at(-1)).toEqual({
        disabled: true,
        label: "保存時に選択する",
        reason: "非表示の列では使えません",
      })
    );
    const option = await page.findByRole("option", {
      name: AT_SAVE_OPTION,
    });
    const style = getComputedStyle(option);
    await expect(style.cursor).toBe("not-allowed");
    await expect(style.color).not.toBe(
      getComputedStyle(await page.findByRole("option", { name: "固定値" }))
        .color
    );
  },
};
