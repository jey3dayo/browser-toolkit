import { Result } from "@praha/byethrow";
import { act } from "react";
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";
import type { NotionFocusRequest } from "@/popup/panes";
import { NotionOptionsPane } from "@/popup/panes/notion/NotionOptionsPane";
import type { NotionArticleContent, PopupRuntime } from "@/popup/runtime";
import type { NotionForm, NotionRequest } from "@/schemas/notion";
import { flush } from "../helpers/async";
import {
  chooseClipAction,
  click,
  clickSave,
  clipActionStatus,
  DATABASE,
  deferred,
  dom,
  edit,
  FORM,
  FORM_A,
  getButton,
  getInput,
  heading,
  INITIAL_TAB,
  navigate,
  notify,
  PAGE,
  registerNotionPaneFixture,
  renderDirect,
  renderOptions,
  root,
  SOURCE_A,
  schema,
  searchResult,
  testRuntime,
} from "./notion_pane_fixture";

const EDIT_CONTENT = "本文の設定を編集";
const EDIT_FORM = "フォームを編集";
const EDIT_THIS_FORM = "このフォームを編集";
const SWITCH_TO_BOOKMARK = "今回は「リンクのみ」に切り替える";
const CLIP_ARTICLES = /^「記事一覧 · .*」でクリップ$/u;
const TARGET_LOST =
  "フォームを編集しているあいだに、対象のページが閉じられたか、別のページに変わりました。対象を選び直してください。";

const WEBPAGE_FORM: NotionForm = { ...FORM, clipAction: "webpage-content" };
const BODY: NotionArticleContent = {
  blocks: [
    {
      paragraph: {
        rich_text: [{ text: { content: "一段落目" }, type: "text" }],
      },
      type: "paragraph",
    },
  ],
  truncated: false,
};

type ContentRead = PopupRuntime["readNotionArticleContent"];

const readBody: ContentRead = async () => Result.succeed(BODY);

function clipRuntime(
  form: NotionForm,
  readContent: ContentRead = readBody,
  respond: (request: NotionRequest) => unknown = () => Result.succeed(PAGE)
) {
  return testRuntime({
    forms: [form],
    readContent,
    respond: (request) =>
      request.action === "notionGetDatabaseSchema"
        ? Result.succeed(schema())
        : respond(request),
  });
}

function optionsRuntime(
  form: NotionForm,
  getTab: PopupRuntime["getTab"] = async () => Result.succeed(INITIAL_TAB),
  readSchema: () => unknown = () => Result.succeed(schema())
) {
  return testRuntime({
    forms: [form],
    getRecent: async () => Result.succeed(INITIAL_TAB),
    getTab,
    readContent: readBody,
    respond: (request) => {
      switch (request.action) {
        case "notionListDatabases":
          return searchResult([
            { databaseId: DATABASE, dataSourceId: SOURCE_A, label: "記事一覧" },
          ]);
        case "notionGetDatabaseSchema":
          return readSchema();
        default:
          return Result.fail({ kind: "invalid-request" });
      }
    },
  });
}

async function renderOptionsWith(
  runtime: PopupRuntime,
  focusRequest: NotionFocusRequest
) {
  await act(async () => {
    root.render(
      <NotionOptionsPane
        focusRequest={focusRequest}
        navigationGuard={{ current: null }}
        navigate={navigate}
        notify={notify}
        runtime={runtime}
      />
    );
    await flush(dom.window);
  });
}

function statusRegion(): HTMLElement {
  const status = clipActionStatus();
  if (!status) {
    throw new Error("Content status region not found");
  }
  return status;
}

const hasButton = (label: string) =>
  [...dom.window.document.querySelectorAll("button")].some(
    (button) => button.textContent?.trim() === label
  );
const editorHeading = () =>
  dom.window.document.querySelector("h2, h3")?.textContent;

function contentSection(): HTMLElement {
  const section = [
    ...dom.window.document.querySelectorAll<HTMLElement>("fieldset"),
  ].find(
    (candidate) =>
      dom.window.document.getElementById(
        candidate.getAttribute("aria-labelledby") ?? ""
      )?.textContent === "本文"
  );
  if (!section) {
    throw new Error("Content section not found");
  }
  return section;
}

describe("Notion clip link to the form editor (D-6)", () => {
  registerNotionPaneFixture();
  const scrollIntoView = vi.fn<(this: Element) => void>();

  beforeEach(() => {
    scrollIntoView.mockReset();
    dom.window.HTMLElement.prototype.scrollIntoView = scrollIntoView;
  });

  describe("in the content status region", () => {
    it.each<{ name: string; read: ContentRead; shown: string }>([
      {
        name: "the body is loading",
        read: () => new Promise<never>(() => undefined),
        shown: "本文を読み込んでいます",
      },
      {
        name: "the body was read",
        read: readBody,
        shown: "本文を読み込みました。",
      },
      {
        name: "the page has no body",
        read: async () => Result.fail("empty"),
        shown: "このページから本文を取り出せませんでした。",
      },
      {
        name: "the body could not be read",
        read: async () => Result.fail("unavailable"),
        shown: "本文を読み取れませんでした。",
      },
    ])(
      "keeps the edit link outside a label while $name",
      async ({ read, shown }) => {
        const { runtime } = clipRuntime(WEBPAGE_FORM, read);
        await renderDirect(runtime);

        const status = statusRegion();
        expect(status.textContent).toContain(shown);
        const link = getButton(EDIT_CONTENT);
        expect(status.contains(link)).toBe(true);
        expect(link.closest("label")).toBeNull();
      }
    );

    it("keeps focus on the link when the body read fails while it is focused", async () => {
      let fail: () => void = () => undefined;
      const { runtime } = clipRuntime(
        WEBPAGE_FORM,
        () =>
          new Promise((resolve) => {
            fail = () => resolve(Result.fail("unavailable"));
          })
      );
      await renderDirect(runtime);

      const link = getButton(EDIT_CONTENT);
      link.focus();
      expect(dom.window.document.activeElement).toBe(link);

      fail();
      await flush(dom.window);

      expect(dom.window.document.body.textContent).toContain(
        "本文を読み取れませんでした。"
      );
      expect(getButton(EDIT_CONTENT)).toBe(link);
      expect(link.isConnected).toBe(true);
      expect(dom.window.document.activeElement).toBe(link);
    });

    it("leaves with the region when this clip is switched to Bookmark", async () => {
      const { runtime } = clipRuntime(WEBPAGE_FORM, async () =>
        Result.fail("empty")
      );
      await renderDirect(runtime);

      await click(SWITCH_TO_BOOKMARK);

      expect(clipActionStatus()).toBeNull();
      expect(hasButton(EDIT_CONTENT)).toBe(false);
      expect(hasButton(EDIT_FORM)).toBe(false);
    });

    it("is absent on a Bookmark form until this clip is switched to Save Webpage", async () => {
      const { runtime } = clipRuntime(FORM);
      await renderDirect(runtime);
      expect(hasButton(EDIT_FORM)).toBe(false);

      await chooseClipAction("Web ページ");

      expect(statusRegion().lastElementChild).toBe(getButton(EDIT_FORM));
      expect(hasButton(EDIT_CONTENT)).toBe(false);
    });

    it("cannot be used while the clip is being saved", async () => {
      const pending = deferred<unknown>();
      const { runtime } = clipRuntime(
        WEBPAGE_FORM,
        readBody,
        () => pending.promise
      );
      await renderDirect(runtime);

      await clickSave();
      expect(getButton(EDIT_CONTENT).disabled).toBe(true);

      await act(async () => {
        pending.complete(Result.succeed(PAGE));
        await flush(dom.window);
      });
    });
  });

  describe("from the popup clip screen", () => {
    it("opens the editor on Options at the content section for a Save Webpage form", async () => {
      const { runtime } = clipRuntime(WEBPAGE_FORM);
      await renderDirect(runtime);

      await click(EDIT_CONTENT);

      expect(navigate).toHaveBeenCalledWith("pane-notion", {
        focus: "notion-edit-form",
        formId: FORM_A,
        section: "content",
        surface: "options",
      });
    });

    it("opens the editor on Options without a section for a Bookmark form", async () => {
      const { runtime } = clipRuntime(FORM);
      await renderDirect(runtime);
      await chooseClipAction("Web ページ");

      await click(EDIT_FORM);
      expect(navigate).not.toHaveBeenCalled();
      await click("変更を破棄して続ける");

      expect(navigate).toHaveBeenCalledWith("pane-notion", {
        focus: "notion-edit-form",
        formId: FORM_A,
        surface: "options",
      });
      expect(navigate.mock.calls[0]?.[1]).not.toHaveProperty(
        "section",
        "content"
      );
    });

    it("asks before discarding an edited draft, like the gear", async () => {
      const { runtime } = clipRuntime(WEBPAGE_FORM);
      await renderDirect(runtime);
      await edit("Title", "書きかけ");

      await click(EDIT_CONTENT);
      expect(navigate).not.toHaveBeenCalled();
      await click("変更を破棄して続ける");

      expect(navigate).toHaveBeenCalledWith("pane-notion", {
        focus: "notion-edit-form",
        formId: FORM_A,
        section: "content",
        surface: "options",
      });
    });

    it("keeps the gear opening the editor from its top", async () => {
      const { runtime } = clipRuntime(WEBPAGE_FORM);
      await renderDirect(runtime);

      await click(EDIT_THIS_FORM);

      expect(navigate.mock.calls[0]?.[1]).not.toHaveProperty(
        "section",
        "content"
      );
    });
  });

  describe("from the Options clip screen", () => {
    async function openClip(context: ReturnType<typeof optionsRuntime>) {
      await renderOptions(context.runtime);
      await click(CLIP_ARTICLES);
      expect(getInput("Title").value).toBe(INITIAL_TAB.title);
      return context;
    }

    it("switches to the editor at the content section and returns to the same clip", async () => {
      const { runtime } = await openClip(optionsRuntime(WEBPAGE_FORM));

      await click(EDIT_CONTENT);

      expect(editorHeading()).toBe("フォームを編集");
      expect(dom.window.document.activeElement).toBe(contentSection());
      expect(scrollIntoView.mock.contexts.at(-1)).toBe(contentSection());
      expect(hasButton("クリップ画面で試す")).toBe(false);

      await click("キャンセル");

      expect(heading()).toBe("記事一覧");
      expect(runtime.getTab).toHaveBeenCalledWith(INITIAL_TAB.id);
      expect(getInput("Title").value).toBe(INITIAL_TAB.title);
    });

    it("brings the content section back into view once the fields above it have loaded", async () => {
      const pending = deferred<unknown>();
      let readSchema: () => unknown = () => Result.succeed(schema());
      await openClip(
        optionsRuntime(WEBPAGE_FORM, undefined, () => readSchema())
      );
      readSchema = () => pending.promise;

      await click(EDIT_CONTENT);
      const section = contentSection();
      expect(dom.window.document.activeElement).toBe(section);
      const scrollsWhileLoading = scrollIntoView.mock.calls.length;
      expect(scrollsWhileLoading).toBeGreaterThan(0);

      await act(async () => {
        pending.complete(Result.succeed(schema()));
        await flush(dom.window);
      });

      expect(scrollIntoView.mock.calls.length).toBeGreaterThan(
        scrollsWhileLoading
      );
      expect(scrollIntoView.mock.contexts.at(-1)).toBe(section);
      expect(dom.window.document.activeElement).toBe(section);
    });

    it("leaves the view alone once the user has moved on while the fields load", async () => {
      const pending = deferred<unknown>();
      let readSchema: () => unknown = () => Result.succeed(schema());
      await openClip(
        optionsRuntime(WEBPAGE_FORM, undefined, () => readSchema())
      );
      readSchema = () => pending.promise;
      await click(EDIT_CONTENT);
      const scrollsWhileLoading = scrollIntoView.mock.calls.length;

      const cancel = getButton("キャンセル");
      cancel.focus();
      await act(async () => {
        pending.complete(Result.succeed(schema()));
        await flush(dom.window);
      });

      expect(scrollIntoView).toHaveBeenCalledTimes(scrollsWhileLoading);
      expect(dom.window.document.activeElement).toBe(cancel);
    });

    it("opens the editor from its top for a Bookmark form switched to Save Webpage", async () => {
      await openClip(optionsRuntime(FORM));
      await chooseClipAction("Web ページ");

      await click(EDIT_FORM);
      expect(heading()).toBe("記事一覧");
      await click("変更を破棄して続ける");

      expect(editorHeading()).toBe("フォームを編集");
      expect(dom.window.document.activeElement?.textContent).toBe(
        "フォームを編集"
      );
      expect(scrollIntoView).not.toHaveBeenCalled();
    });

    it("asks before discarding an edited draft, like the gear", async () => {
      await openClip(optionsRuntime(WEBPAGE_FORM));
      await edit("Title", "書きかけ");

      await click(EDIT_CONTENT);
      expect(heading()).toBe("記事一覧");
      await click("変更を破棄して続ける");

      expect(editorHeading()).toBe("フォームを編集");
      expect(dom.window.document.activeElement).toBe(contentSection());
    });

    it("is not offered while the target could not be confirmed after an edit", async () => {
      let tab: typeof INITIAL_TAB | null = INITIAL_TAB;
      await openClip(
        optionsRuntime(WEBPAGE_FORM, async () => Result.succeed(tab))
      );
      await click(EDIT_CONTENT);
      tab = null;

      await click("キャンセル");

      expect(dom.window.document.body.textContent).toContain(TARGET_LOST);
      expect(hasButton(EDIT_CONTENT)).toBe(false);
      expect(hasButton(EDIT_FORM)).toBe(false);
    });
  });

  describe("opened directly by the Options hash", () => {
    it("lands on the content section when the hash names it", async () => {
      const { runtime } = optionsRuntime(WEBPAGE_FORM);

      await renderOptionsWith(runtime, {
        formId: FORM_A,
        section: "content",
        target: "notion-edit-form",
      });

      expect(editorHeading()).toBe("フォームを編集");
      expect(dom.window.document.activeElement).toBe(contentSection());
      expect(scrollIntoView.mock.contexts.at(-1)).toBe(contentSection());
    });

    it("lands on the heading when the hash names no section", async () => {
      const { runtime } = optionsRuntime(WEBPAGE_FORM);

      await renderOptionsWith(runtime, {
        formId: FORM_A,
        target: "notion-edit-form",
      });

      expect(dom.window.document.activeElement?.textContent).toBe(
        "フォームを編集"
      );
      expect(scrollIntoView).not.toHaveBeenCalled();
    });
  });
});
