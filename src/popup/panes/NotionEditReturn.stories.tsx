import "@/styles/tokens/primitives.css";
import "@/styles/tokens/semantic.css";
import "@/styles/base.css";
import "@/styles/layout.css";
import "@/styles/utilities.css";
import "@/styles/tokens/components.css";

import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent, waitFor, within } from "storybook/test";
import type { ActiveTabInfo } from "@/popup/runtime";
import {
  editReturnFormId,
  editReturnStoryRuntime,
} from "./notionOptionsStoryFixtures";
import {
  contrast,
  OptionsSurface,
  optionsViewports,
} from "./notionOptionsStorySurface";

const CLIP_WEB_CLIPS = /^「Web Clips · .*」でクリップ$/u;
const EDIT_WEB_CLIPS = /^「Web Clips · .*」を編集$/u;
const EDIT_THIS_FORM = "このフォームを編集";
const TRY_CLIP = "クリップ画面で試す";
const SAVE_WEB_CLIPS = "Web Clips に保存";
const TARGET_LOST =
  "フォームを編集しているあいだに、対象のページが閉じられたか、別のページに変わりました。対象を選び直してください。";
const SAVED_NOTICE =
  "保存しました。元の記事のタブに戻って、ポップアップを開き直してください。";
const FORM_MISSING =
  "編集するフォームが見つかりません。削除された可能性があります。";
const UNKNOWN_FORM_ID = "5f0c2b1a-7d3e-4c9a-8b6f-1e2d3c4b5a69";
const AA_CONTRAST = 4.5;

const ARTICLE_TAB: ActiveTabInfo = {
  id: 31,
  title: "読みかけの記事",
  url: "https://example.test/article",
};
const MOVED_TAB: ActiveTabInfo = {
  id: 31,
  title: "別の記事",
  url: "https://example.test/other",
};

const target: { current: ActiveTabInfo | null } = { current: ARTICLE_TAB };
const readTarget = () => target.current;

const meta = {
  args: {
    focusRequest: null,
    navigate: fn(),
    navigationGuard: { current: null },
    notify: { error: fn(), info: fn(), success: fn() },
    runtime: editReturnStoryRuntime(readTarget),
  },
  beforeEach: () => {
    target.current = ARTICLE_TAB;
  },
  component: OptionsSurface,
  globals: { theme: "light", viewport: { value: "optionsWide" } },
  parameters: {
    layout: "fullscreen",
    viewport: { options: optionsViewports },
  },
  tags: ["test"],
  title: "Popup/Panes/Notion Edit Return",
} satisfies Meta<typeof OptionsSurface>;

export default meta;
type Story = StoryObj<typeof meta>;

type Canvas = ReturnType<typeof within>;

async function openClip(canvas: Canvas): Promise<HTMLElement> {
  await userEvent.click(
    await canvas.findByRole("button", { name: CLIP_WEB_CLIPS })
  );
  return canvas.findByRole("textbox", { name: "タイトル" });
}

async function openEditorFromGear(canvas: Canvas): Promise<void> {
  await userEvent.click(canvas.getByRole("button", { name: EDIT_THIS_FORM }));
  await canvas.findByRole("heading", { name: "フォームを編集" });
}

async function loseTarget(
  canvas: Canvas,
  after: ActiveTabInfo | null
): Promise<HTMLElement> {
  await openClip(canvas);
  await openEditorFromGear(canvas);
  target.current = after;
  await userEvent.click(canvas.getByRole("button", { name: "キャンセル" }));
  const alert = await canvas.findByRole("alert");
  await expect(alert).toHaveTextContent(TARGET_LOST);
  return alert;
}

async function expectNoHorizontalScroll(element: HTMLElement): Promise<void> {
  const root = element.ownerDocument.documentElement;
  await expect(root.scrollWidth).toBeLessThanOrEqual(root.clientWidth);
}

async function expectOnlyDestinationAndRecovery(
  canvas: Canvas,
  notice: HTMLElement
): Promise<void> {
  const heading = canvas.getByRole("heading", { name: "Web Clips" });
  await waitFor(() => expect(heading).toHaveFocus());
  await expect(canvas.queryByRole("textbox")).toBeNull();
  await expect(canvas.queryByRole("combobox")).toBeNull();
  await expect(canvas.queryByRole("radio")).toBeNull();
  await expect(
    canvas.queryByRole("button", { name: SAVE_WEB_CLIPS })
  ).toBeNull();
  await expect(
    canvas.queryByRole("button", { name: EDIT_THIS_FORM })
  ).toBeNull();
  const reselect = canvas.getByRole("button", { name: "対象を選び直す" });
  const back = canvas.getByRole("button", { name: "一覧に戻る" });
  await expect(reselect.getBoundingClientRect().top).toBeGreaterThanOrEqual(
    notice.getBoundingClientRect().bottom
  );
  await expect(reselect.getBoundingClientRect().right).toBeLessThanOrEqual(
    back.getBoundingClientRect().left
  );
  await userEvent.tab();
  await expect(reselect).toHaveFocus();
  await userEvent.tab();
  await expect(back).toHaveFocus();
}

export const TargetLost: Story = {
  args: { runtime: editReturnStoryRuntime(readTarget) },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const alert = await loseTarget(canvas, MOVED_TAB);
    await expectOnlyDestinationAndRecovery(canvas, alert);
    await expectNoHorizontalScroll(canvasElement);
  },
};

export const TargetLostNarrowDark: Story = {
  args: { runtime: editReturnStoryRuntime(readTarget) },
  globals: { theme: "dark", viewport: { value: "optionsNarrow" } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const alert = await loseTarget(canvas, null);
    await expectOnlyDestinationAndRecovery(canvas, alert);
    await expectNoHorizontalScroll(canvasElement);
    await expect(contrast(alert)).toBeGreaterThanOrEqual(AA_CONTRAST);
    await expect(alert.getBoundingClientRect().right).toBeLessThanOrEqual(
      canvasElement.getBoundingClientRect().right
    );
  },
};

export const TargetLostReselect: Story = {
  args: { runtime: editReturnStoryRuntime(readTarget) },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await loseTarget(canvas, MOVED_TAB);

    await userEvent.click(
      canvas.getByRole("button", { name: "対象を選び直す" })
    );

    await expect(
      await canvas.findByRole("textbox", { name: "タイトル" })
    ).toHaveValue(MOVED_TAB.title);
    await expect(
      canvas.getByRole("button", { name: SAVE_WEB_CLIPS })
    ).toBeVisible();
    await expect(
      canvas.getByRole("button", { name: EDIT_THIS_FORM })
    ).toBeVisible();
    await expect(canvas.queryByRole("alert")).toBeNull();
  },
};

export const TargetLostNoWebTab: Story = {
  args: { runtime: editReturnStoryRuntime(readTarget) },
  globals: { viewport: { value: "optionsNarrow" } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await loseTarget(canvas, null);

    await userEvent.click(
      canvas.getByRole("button", { name: "対象を選び直す" })
    );

    await expect(
      await canvas.findByRole("textbox", { name: "タイトル" })
    ).toHaveValue("");
    await expect(canvas.queryByRole("alert")).toBeNull();
    await expectNoHorizontalScroll(canvasElement);
  },
};

export const TargetLostBackToList: Story = {
  args: { runtime: editReturnStoryRuntime(readTarget) },
  globals: { viewport: { value: "popupSize" } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await loseTarget(canvas, MOVED_TAB);
    await expectNoHorizontalScroll(canvasElement);

    await userEvent.click(canvas.getByRole("button", { name: "一覧に戻る" }));

    await waitFor(() =>
      expect(canvas.getByRole("button", { name: EDIT_WEB_CLIPS })).toHaveFocus()
    );
  },
};

export const ReturnReading: Story = {
  args: {
    runtime: {
      ...editReturnStoryRuntime(readTarget),
      getTab: () => new Promise<never>(() => undefined),
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await openClip(canvas);
    await openEditorFromGear(canvas);
    await userEvent.click(canvas.getByRole("button", { name: "キャンセル" }));

    const reading = await canvas.findByText("読み込み中");
    await expect(canvas.queryByRole("alert")).toBeNull();
    await expectOnlyDestinationAndRecovery(canvas, reading);
    await expectNoHorizontalScroll(canvasElement);

    await userEvent.click(
      canvas.getByRole("button", { name: "対象を選び直す" })
    );
    await expect(
      await canvas.findByRole("textbox", { name: "タイトル" })
    ).toHaveValue(ARTICLE_TAB.title);
    await expect(
      canvas.getByRole("button", { name: EDIT_THIS_FORM })
    ).toBeEnabled();
  },
};

export const ReturnToSameTab: Story = {
  args: { runtime: editReturnStoryRuntime(readTarget) },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const page = within(canvasElement.ownerDocument.body);
    const title = await openClip(canvas);
    await expect(title).toHaveValue(ARTICLE_TAB.title);
    const gear = canvas.getByRole("button", { name: EDIT_THIS_FORM });
    const back = canvas.getByRole("button", { name: "一覧に戻る" });
    const gearBox = gear.getBoundingClientRect();
    await expect(Math.round(gearBox.width)).toBe(Math.round(gearBox.height));
    await expect(Math.round(gearBox.height)).toBe(
      Math.round(back.getBoundingClientRect().height)
    );
    await expect(back.getBoundingClientRect().right).toBeLessThanOrEqual(
      gearBox.left
    );

    await userEvent.clear(title);
    await userEvent.type(title, "書きかけ");
    await userEvent.click(gear);
    await userEvent.click(
      await page.findByRole("button", { name: "破棄して移動" })
    );
    await canvas.findByRole("heading", { name: "フォームを編集" });
    await expect(canvas.queryByRole("button", { name: TRY_CLIP })).toBeNull();

    await userEvent.click(
      canvas.getByRole("button", { name: "フォームを保存" })
    );

    await expect(
      await canvas.findByRole("textbox", { name: "タイトル" })
    ).toHaveValue(ARTICLE_TAB.title);
    await expect(canvas.queryByRole("alert")).toBeNull();
    await expect(canvas.queryByText(SAVED_NOTICE)).toBeNull();
  },
};

export const DirectEntrySaved: Story = {
  args: {
    focusRequest: { formId: editReturnFormId, target: "notion-edit-form" },
    runtime: editReturnStoryRuntime(readTarget),
  },
  globals: { theme: "dark", viewport: { value: "popupSize" } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const heading = await canvas.findByRole("heading", {
      name: "フォームを編集",
    });
    const tryClip = await canvas.findByRole("button", { name: TRY_CLIP });
    await waitFor(() => expect(tryClip).toBeEnabled());
    await expect(heading.getBoundingClientRect().right).toBeLessThanOrEqual(
      tryClip.getBoundingClientRect().left
    );
    await expectNoHorizontalScroll(canvasElement);

    await userEvent.click(
      canvas.getByRole("button", { name: "フォームを保存" })
    );

    const notice = await canvas.findByText(SAVED_NOTICE);
    await expect(notice).toHaveRole("status");
    await expect(contrast(notice)).toBeGreaterThanOrEqual(AA_CONTRAST);
    await waitFor(() =>
      expect(canvas.getByRole("button", { name: EDIT_WEB_CLIPS })).toHaveFocus()
    );
    await expectNoHorizontalScroll(canvasElement);
  },
};

export const DirectEntryMissingForm: Story = {
  args: {
    focusRequest: { formId: UNKNOWN_FORM_ID, target: "notion-edit-form" },
    runtime: editReturnStoryRuntime(readTarget),
  },
  globals: { viewport: { value: "optionsTight" } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const notice = await canvas.findByText(FORM_MISSING);
    await expect(notice).toHaveRole("status");
    await expect(canvas.getByTestId("notion-forms")).toHaveFocus();
    await expect(
      canvas.getByRole("button", { name: EDIT_WEB_CLIPS })
    ).toBeVisible();
    await expectNoHorizontalScroll(canvasElement);
  },
};

export const TryClipFromEditor: Story = {
  args: { runtime: editReturnStoryRuntime(readTarget) },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const page = within(canvasElement.ownerDocument.body);
    await userEvent.click(
      await canvas.findByRole("button", { name: EDIT_WEB_CLIPS })
    );
    const tryClip = await canvas.findByRole("button", { name: TRY_CLIP });
    await waitFor(() => expect(tryClip).toBeEnabled());

    await userEvent.click(
      canvas.getByRole("switch", { name: "既存ページを検出" })
    );
    await userEvent.click(tryClip);
    await userEvent.click(
      await page.findByRole("button", { name: "破棄して移動" })
    );

    await expect(
      await canvas.findByRole("textbox", { name: "タイトル" })
    ).toHaveValue(ARTICLE_TAB.title);
    await userEvent.click(canvas.getByRole("button", { name: "一覧に戻る" }));
    await waitFor(() =>
      expect(canvas.getByRole("button", { name: EDIT_WEB_CLIPS })).toHaveFocus()
    );
  },
};
