import "@/styles/tokens/primitives.css";
import "@/styles/tokens/semantic.css";
import "@/styles/tokens/components.css";

import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent, waitFor, within } from "storybook/test";
import { NotionPane } from "@/popup/panes/NotionPane";
import type { NotionRequest } from "@/schemas/notion";
import {
  CATEGORY_LABELS,
  chooseAtSaveSources,
  RANK_LABELS,
  STATUS_LABELS,
  sakeProperties,
  TAG_LABELS,
} from "./notionChooseAtSaveStoryFixtures";
import {
  createNotionStoryRuntime,
  form,
  schema,
} from "./notionClipStoryFixtures";

const CHOOSE_ARTICLES = /^「記事データベース · .*」を選択$/u;
const SAVE_ARTICLES = "保存";

const meta = {
  argTypes: {
    navigate: { control: false },
    notify: { control: false },
    runtime: { control: false },
  },
  component: NotionPane,
  globals: { theme: "light" },
  tags: ["test"],
  title: "Popup/Panes/Notion Choose At Save",
} satisfies Meta<typeof NotionPane>;

export default meta;
type Story = StoryObj<typeof meta>;

const createdPages = (sent: NotionRequest[]) =>
  sent.flatMap((request) =>
    request.action === "notionCreatePage" ? [request] : []
  );
const requests: NotionRequest[] = [];

const sakeArgs = {
  navigate: fn(),
  notify: { error: fn(), info: fn(), success: fn() },
  runtime: createNotionStoryRuntime(
    "success",
    { ...schema, properties: sakeProperties },
    { ...form, fieldSources: chooseAtSaveSources },
    { onRequest: (request) => requests.push(request) }
  ),
  surface: "popup" as const,
};

async function expectOptions(
  page: ReturnType<typeof within>,
  combobox: HTMLElement,
  expected: string[]
): Promise<void> {
  combobox.focus();
  await userEvent.keyboard("{ArrowDown}");
  await waitFor(() =>
    expect(
      page
        .queryAllByRole("option")
        .map((option: HTMLElement) =>
          option.textContent?.replace("✓", "").trim()
        )
    ).toEqual(expected)
  );
  await userEvent.keyboard("{Escape}");
  await waitFor(() =>
    expect(page.queryByRole("listbox")).not.toBeInTheDocument()
  );
}

async function expectListFadesAtEnd(
  page: ReturnType<typeof within>,
  combobox: HTMLElement
): Promise<void> {
  combobox.focus();
  await userEvent.keyboard("{ArrowDown}");
  const list = (await page.findAllByRole("option"))[0]?.closest(
    ".mbu-select-list"
  );
  await waitFor(() => {
    expect(list).not.toBeNull();
    expect(list && list.scrollHeight > list.clientHeight).toBe(true);
    expect(
      list && getComputedStyle(list).getPropertyValue("--mbu-select-list-fade")
    ).not.toBe("0px");
    const bottom = list?.getBoundingClientRect().bottom ?? 0;
    expect(
      page.getAllByRole("option").some((option: HTMLElement) => {
        const rect = option.getBoundingClientRect();
        return rect.top < bottom && rect.bottom > bottom;
      })
    ).toBe(true);
  });
  await userEvent.keyboard("{Escape}");
  await waitFor(() =>
    expect(page.queryByRole("listbox")).not.toBeInTheDocument()
  );
}

async function openClip(canvas: ReturnType<typeof within>) {
  requests.length = 0;
  await userEvent.click(
    await canvas.findByRole("button", { name: CHOOSE_ARTICLES })
  );
  await canvas.findByRole("combobox", { name: "rank" });
}

export const SakeColumns: Story = {
  args: sakeArgs,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const page = within(canvasElement.ownerDocument.body);
    await openClip(canvas);
    const comboboxOf = (name: string) => canvas.getByRole("combobox", { name });
    await expectOptions(page, comboboxOf("rank"), RANK_LABELS);
    await expectListFadesAtEnd(page, comboboxOf("rank"));
    await expectOptions(page, comboboxOf("カテゴリ"), CATEGORY_LABELS);
    await expectOptions(page, comboboxOf("タグ"), TAG_LABELS);
    await expectOptions(page, comboboxOf("ステータス"), STATUS_LABELS);
    await expect(
      canvas.queryByText(
        "ページから値を取得できませんでした。空欄のまま保存できます。"
      )
    ).not.toBeInTheDocument();
  },
};

export const SakeSavesChosenValues: Story = {
  args: sakeArgs,
  globals: { theme: "dark" },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const page = within(canvasElement.ownerDocument.body);
    await openClip(canvas);
    const rank = canvas.getByRole("combobox", { name: "rank" });
    rank.focus();
    await userEvent.keyboard("{ArrowDown}");
    await userEvent.click(await page.findByRole("option", { name: "A-" }));
    await waitFor(() => expect(rank).toHaveValue("A-"));
    const tags = canvas.getByRole("combobox", { name: "タグ" });
    await userEvent.type(tags, "大吟醸");
    await userEvent.keyboard("{Enter}");
    await canvas.findByRole("button", { name: "「大吟醸」を解除" });
    await userEvent.click(canvas.getByRole("button", { name: SAVE_ARTICLES }));
    await canvas.findByRole("heading", { name: "Notion に保存しました" });
    const [created] = createdPages(requests);
    await expect(created?.values).toEqual([
      { propertyId: "rank", type: "select", value: "rank-A-" },
      { propertyId: "tags", type: "multi_select", value: ["tag-大吟醸"] },
    ]);
  },
};

export const SakeSavesWithoutChoosing: Story = {
  args: sakeArgs,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await openClip(canvas);
    await userEvent.click(canvas.getByRole("button", { name: SAVE_ARTICLES }));
    await canvas.findByRole("heading", { name: "Notion に保存しました" });
    await expect(createdPages(requests)[0]?.values).toEqual([]);
  },
};

const requiredArgs = {
  ...sakeArgs,
  runtime: createNotionStoryRuntime(
    "success",
    { ...schema, properties: sakeProperties },
    {
      ...form,
      fieldSettings: [{ propertyId: "category", required: true }],
      fieldSources: chooseAtSaveSources,
    },
    { onRequest: (request) => requests.push(request) }
  ),
};

export const SakeRequiredColumn: Story = {
  args: requiredArgs,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await openClip(canvas);
    await canvas.findByRole("combobox", { name: "カテゴリ *" });
    await userEvent.click(canvas.getByRole("button", { name: SAVE_ARTICLES }));
    await expect(
      await canvas.findByText("必須のフィールドです。選択してください。")
    ).toBeVisible();
    await expect(createdPages(requests)).toEqual([]);
  },
};
