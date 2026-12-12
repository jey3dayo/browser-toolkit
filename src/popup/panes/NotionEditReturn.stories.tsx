import "@/styles/tokens/primitives.css";
import "@/styles/tokens/semantic.css";
import "@/styles/base.css";
import "@/styles/layout.css";
import "@/styles/utilities.css";
import "@/styles/tokens/components.css";

import { Result } from "@praha/byethrow";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent, waitFor, within } from "storybook/test";
import type { ActiveTabInfo, PopupRuntime } from "@/popup/runtime";
import type { NotionForm } from "@/schemas/notion";
import { storyBody } from "./notionClipStoryFixtures";
import {
  contentBlocksForm,
  editReturnFormId,
  editReturnStoryRuntime,
} from "./notionOptionsStoryFixtures";
import {
  expectReadable,
  OptionsSurface,
  optionsViewports,
  required,
} from "./notionOptionsStorySurface";

const CLIP_WEB_CLIPS = /^「Web Clips · .*」でクリップ$/u;
const EDIT_WEB_CLIPS = /^「Web Clips · .*」を編集$/u;
const EDIT_THIS_FORM = "このフォームを編集";
const TITLE_COLUMN = "Name";
const TRY_CLIP = "クリップ画面で試す";
const SAVE_WEB_CLIPS = "保存";
const TARGET_LOST =
  "フォームを編集しているあいだに、対象のページが閉じられたか、別のページに変わりました。対象を選び直してください。";
const SAVED_NOTICE =
  "保存しました。元の記事のタブに戻って、ポップアップを開き直してください。";
const FORM_MISSING =
  "編集するフォームが見つかりません。削除された可能性があります。";
const UNKNOWN_FORM_ID = "5f0c2b1a-7d3e-4c9a-8b6f-1e2d3c4b5a69";
const EDIT_CONTENT = "本文の設定を編集";
const EDIT_FORM = "フォームを編集";
const CONTENT_IMAGE = "本文の先頭に置く画像";
const CONTENT_PAUSED =
  "「リンクのみ」では本文を保存しません。「Web ページ」を選ぶと、この設定で保存します。";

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
  return canvas.findByRole("textbox", { name: TITLE_COLUMN });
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
  await expect(canvas.queryByRole("button", { name: EDIT_CONTENT })).toBeNull();
  await expect(canvas.queryByRole("button", { name: EDIT_FORM })).toBeNull();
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
    await expectReadable([alert]);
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
      await canvas.findByRole("textbox", { name: TITLE_COLUMN })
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
      await canvas.findByRole("textbox", { name: TITLE_COLUMN })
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
      await canvas.findByRole("textbox", { name: TITLE_COLUMN })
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
      await page.findByRole("button", { name: "変更を破棄して続ける" })
    );
    await canvas.findByRole("heading", { name: "フォームを編集" });
    await expect(canvas.queryByRole("button", { name: TRY_CLIP })).toBeNull();

    await userEvent.click(
      canvas.getByRole("button", { name: "フォームを保存" })
    );

    await expect(
      await canvas.findByRole("textbox", { name: TITLE_COLUMN })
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
    await expectReadable([notice]);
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
      await page.findByRole("button", { name: "変更を破棄して続ける" })
    );

    await expect(
      await canvas.findByRole("textbox", { name: TITLE_COLUMN })
    ).toHaveValue(ARTICLE_TAB.title);
    await userEvent.click(canvas.getByRole("button", { name: "一覧に戻る" }));
    await waitFor(() =>
      expect(canvas.getByRole("button", { name: EDIT_WEB_CLIPS })).toHaveFocus()
    );
  },
};

function webpageRuntime(
  storyForm: NotionForm = contentBlocksForm
): PopupRuntime {
  return {
    ...editReturnStoryRuntime(readTarget, storyForm),
    readNotionArticleContent: async () => Result.succeed(storyBody),
  };
}

async function expectArrivedAtContent(
  canvas: Canvas,
  canvasElement: HTMLElement
): Promise<HTMLElement> {
  await canvas.findByRole("heading", { name: "フォームを編集" });
  const section = canvas.getByRole("group", { name: "本文" });
  await canvas.findByRole("group", { name: "フィールド" });
  await waitFor(() => expect(section).toHaveFocus());
  const footer = required(
    canvasElement.querySelector<HTMLElement>(".notion-form-footer"),
    "footer"
  );
  const viewport = canvasElement.ownerDocument.documentElement.clientHeight;
  await waitFor(() => {
    const { top } = section.getBoundingClientRect();
    expect(top).toBeGreaterThan(0);
    expect(top).toBeLessThan(viewport / 3);
  });
  const firstControl = within(section).getByRole("combobox", {
    name: CONTENT_IMAGE,
  });
  await expect(firstControl.getBoundingClientRect().bottom).toBeLessThan(
    footer.getBoundingClientRect().top
  );
  await expect(getComputedStyle(section).outlineStyle).toBe("none");
  await userEvent.tab();
  await expect(firstControl).toHaveFocus();
  return section;
}

export const ContentLinkToSection: Story = {
  args: { runtime: webpageRuntime() },
  globals: { viewport: { value: "popupSize" } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const view = required(canvasElement.ownerDocument.defaultView, "window");
    const title = await openClip(canvas);
    const link = await canvas.findByRole("button", { name: EDIT_CONTENT });
    await expect(link.getBoundingClientRect().right).toBeLessThanOrEqual(
      canvasElement.getBoundingClientRect().right
    );
    await expectNoHorizontalScroll(canvasElement);

    await userEvent.click(link);

    await expectArrivedAtContent(canvas, canvasElement);
    await expect(view.scrollY).toBeGreaterThan(0);
    await expect(canvas.queryByRole("button", { name: TRY_CLIP })).toBeNull();
    await expectNoHorizontalScroll(canvasElement);

    await userEvent.click(canvas.getByRole("button", { name: "キャンセル" }));

    await expect(
      await canvas.findByRole("textbox", { name: TITLE_COLUMN })
    ).toHaveValue(ARTICLE_TAB.title);
    await expect(title.isConnected).toBe(false);
    await expect(canvas.queryByRole("alert")).toBeNull();
  },
};

export const ContentLinkNarrowDarkDiscards: Story = {
  args: { runtime: webpageRuntime() },
  globals: { theme: "dark", viewport: { value: "optionsNarrow" } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const page = within(canvasElement.ownerDocument.body);
    const title = await openClip(canvas);
    const link = await canvas.findByRole("button", { name: EDIT_CONTENT });
    await expectReadable([link]);
    await expectNoHorizontalScroll(canvasElement);

    await userEvent.clear(title);
    await userEvent.type(title, "書きかけ");
    await userEvent.click(link);
    await expect(
      canvas.queryByRole("heading", { name: "フォームを編集" })
    ).toBeNull();
    await userEvent.click(
      await page.findByRole("button", { name: "変更を破棄して続ける" })
    );

    await expectArrivedAtContent(canvas, canvasElement);
    await expectNoHorizontalScroll(canvasElement);

    await userEvent.click(
      canvas.getByRole("button", { name: "フォームを保存" })
    );

    await expect(
      await canvas.findByRole("textbox", { name: TITLE_COLUMN })
    ).toHaveValue(ARTICLE_TAB.title);
    await expect(canvas.queryByText(SAVED_NOTICE)).toBeNull();
  },
};

export const ContentLinkDirectEntry: Story = {
  args: {
    focusRequest: {
      formId: editReturnFormId,
      section: "content",
      target: "notion-edit-form",
    },
    runtime: webpageRuntime(),
  },
  globals: { viewport: { value: "popupSize" } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expectArrivedAtContent(canvas, canvasElement);
    await expect(canvas.getByRole("button", { name: TRY_CLIP })).toBeVisible();
    await expectNoHorizontalScroll(canvasElement);

    await userEvent.click(canvas.getByRole("button", { name: "キャンセル" }));

    await waitFor(() =>
      expect(canvas.getByRole("button", { name: EDIT_WEB_CLIPS })).toHaveFocus()
    );
  },
};

export const FormLinkFromBookmarkClip: Story = {
  args: {
    runtime: webpageRuntime({ ...contentBlocksForm, clipAction: "bookmark" }),
  },
  globals: { viewport: { value: "popupSize" } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const view = required(canvasElement.ownerDocument.defaultView, "window");
    await openClip(canvas);
    await expect(canvas.queryByRole("button", { name: EDIT_FORM })).toBeNull();
    await userEvent.click(canvas.getByRole("radio", { name: "Web ページ" }));
    const link = await canvas.findByRole("button", { name: EDIT_FORM });
    await expect(
      canvas.queryByRole("button", { name: EDIT_CONTENT })
    ).toBeNull();

    await userEvent.click(link);
    const page = within(canvasElement.ownerDocument.body);
    await userEvent.click(
      await page.findByRole("button", { name: "変更を破棄して続ける" })
    );

    const heading = await canvas.findByRole("heading", {
      name: "フォームを編集",
    });
    await canvas.findByRole("group", { name: "フィールド" });
    await expect(heading).toHaveFocus();
    await expect(view.scrollY).toBe(0);
    await expect(
      canvas.getByRole("radio", { name: "リンクのみ" })
    ).toBeChecked();
    await expect(canvas.getByText(CONTENT_PAUSED)).toBeInTheDocument();
    await expect(
      canvas.getByRole("combobox", { name: CONTENT_IMAGE })
    ).toBeDisabled();

    await userEvent.click(canvas.getByRole("button", { name: "キャンセル" }));

    await expect(
      await canvas.findByRole("textbox", { name: TITLE_COLUMN })
    ).toHaveValue(ARTICLE_TAB.title);
    await expect(
      canvas.getByRole("radio", { name: "リンクのみ" })
    ).toBeChecked();
  },
};
