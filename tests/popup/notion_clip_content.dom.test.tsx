import { Result } from "@praha/byethrow";
import { act } from "react";
import { describe, expect, it, vi } from "vitest";
import type { NotionArticleContent } from "@/popup/notion_article_blocks";
import { NotionPane } from "@/popup/panes/NotionPane";
import type { PopupRuntime } from "@/popup/runtime";
import type { NotionForm, NotionRequest } from "@/schemas/notion";
import { flush } from "../helpers/async";
import { inputValue } from "../helpers/forms";

import {
  CHOOSE_ARTICLES,
  chooseClipAction,
  chooseFieldFromMenu,
  click,
  clickSave,
  clipActionDescriptionText,
  clipActionGroup,
  clipActionRadio,
  clipActionStatus,
  DATABASE,
  deferred,
  dom,
  edit,
  editorRuntime,
  FORM,
  FORM_B,
  getButton,
  heading,
  INITIAL_TAB,
  menuItems,
  navigate,
  notify,
  openRow,
  PAGE,
  pageCreates,
  registerNotionPaneFixture,
  render,
  renderFormEditor,
  renderOptions,
  root,
  SOURCE_A,
  SOURCE_B,
  saveButton,
  schema,
  searchResult,
  selectedClipAction,
  storageChangeListeners,
  testRuntime,
} from "./notion_pane_fixture";

registerNotionPaneFixture();

const DIGIT = /\d/u;

describe("Notion Save Webpage clip", () => {
  const WEBPAGE_FORM: NotionForm = {
    ...FORM,
    clipAction: "webpage-content",
    content: { imageSource: "main-image" },
  };
  const IMAGE = "https://images.example.com/main.jpg";
  const paragraph = (text: string) =>
    ({
      paragraph: { rich_text: [{ text: { content: text }, type: "text" }] },
      type: "paragraph",
    }) as const;
  const BODY: NotionArticleContent = {
    blocks: [paragraph("一段落目"), paragraph("二段落目")],
    truncated: false,
  };
  const imageBlock = {
    image: { external: { url: IMAGE }, type: "external" },
    type: "image",
  };

  function clipRuntime(
    form: NotionForm,
    readContent: PopupRuntime["readNotionArticleContent"] = async () =>
      Result.succeed(BODY),
    respond: (request: NotionRequest) => unknown = () => Result.succeed(PAGE)
  ) {
    return testRuntime({
      forms: [form],
      readArticle: async () =>
        Result.succeed({ images: { "main-image": IMAGE } }),
      readContent,
      respond: (request) =>
        request.action === "notionGetDatabaseSchema"
          ? Result.succeed(schema())
          : respond(request),
    });
  }

  const clipAction = selectedClipAction;
  const bodyText = () => dom.window.document.body.textContent ?? "";
  const savedBlocks = (requests: ReturnType<typeof testRuntime>["requests"]) =>
    pageCreates(requests).map((request) => request.blocks);

  describe("content status placement", () => {
    it("puts the save method row last in the form, with the status right after the radios and no block count", async () => {
      const { runtime } = clipRuntime(WEBPAGE_FORM);
      await render(runtime);
      await click(CHOOSE_ARTICLES);
      const form = dom.window.document.querySelector("form");
      const group = clipActionGroup();
      const status = clipActionStatus();
      expect(status?.textContent).toBe(
        "本文を読み込みました。保存する本文の抜粋：一段落目本文の設定を編集"
      );
      expect(status?.textContent).not.toContain("件のブロックを保存します");
      expect(status?.previousElementSibling?.contains(group)).toBe(true);
      expect(group.contains(status)).toBe(false);
      expect(form?.contains(group)).toBe(true);
      expect(form?.contains(status)).toBe(true);
      expect(group.closest(".notion-clip-action")?.nextElementSibling).toBe(
        form?.querySelector(".notion-editor-footer") ?? null
      );
      expect(
        dom.window.document.querySelector(
          ".notion-clip-action .mbu-visually-hidden[role='status']"
        )?.textContent
      ).toBe("本文を読み込みました。");
      await chooseClipAction("リンクのみ");
      expect(clipActionStatus()).toBeNull();
    });
  });

  describe("body excerpt", () => {
    const excerptText = () =>
      dom.window.document.querySelector(".notion-clip-excerpt-text");
    const excerptFrame = () =>
      dom.window.document.querySelector(".notion-clip-excerpt");
    const readableNotes = () =>
      clipActionStatus()?.querySelector("[role='status']")?.textContent;

    it("shows the first paragraph of the body for Save Webpage with a plain-text label", async () => {
      const { runtime } = clipRuntime(WEBPAGE_FORM);
      await render(runtime);
      await click(CHOOSE_ARTICLES);
      expect(excerptText()?.tagName).toBe("P");
      expect(excerptText()?.textContent).toBe("一段落目");
      expect(excerptFrame()?.textContent).toBe("保存する本文の抜粋：一段落目");
      expect(
        excerptFrame()?.querySelector(".mbu-visually-hidden")
      ).not.toBeNull();
      expect(readableNotes()).toBe("本文を読み込みました。");
      expect(clipActionGroup().getAttribute("aria-describedby")).toBeNull();
    });

    it("renders markup in the body as text and never as elements", async () => {
      const { runtime } = clipRuntime(WEBPAGE_FORM, async () =>
        Result.succeed({
          blocks: [paragraph("<img src=x onerror=alert(1)><b>強調</b>")],
          truncated: false,
        })
      );
      await render(runtime);
      await click(CHOOSE_ARTICLES);
      expect(excerptText()?.textContent).toBe(
        "<img src=x onerror=alert(1)><b>強調</b>"
      );
      expect(excerptText()?.children).toHaveLength(0);
    });

    it("is absent from a Bookmark form and the body is never read", async () => {
      const { runtime } = clipRuntime(FORM);
      await render(runtime);
      await click(CHOOSE_ARTICLES);
      expect(excerptFrame()).toBeNull();
      expect(bodyText()).not.toContain("保存する本文の抜粋");
      expect(runtime.readNotionArticleContent).not.toHaveBeenCalled();
    });

    it("disappears when Bookmark is chosen and returns with Save Webpage without reading again", async () => {
      const { runtime } = clipRuntime(WEBPAGE_FORM);
      await render(runtime);
      await click(CHOOSE_ARTICLES);
      expect(excerptFrame()).not.toBeNull();
      await chooseClipAction("リンクのみ");
      expect(excerptFrame()).toBeNull();
      await chooseClipAction("Web ページ");
      expect(excerptText()?.textContent).toBe("一段落目");
      expect(runtime.readNotionArticleContent).toHaveBeenCalledTimes(1);
    });

    it("keeps the loader in the same frame and shows no excerpt while loading", async () => {
      const read = deferred<Result.Result<NotionArticleContent, "empty">>();
      const { runtime } = clipRuntime(WEBPAGE_FORM, () => read.promise);
      await render(runtime);
      await click(CHOOSE_ARTICLES);
      const frame = dom.window.document.querySelector(
        ".notion-clip-body-frame"
      );
      expect(frame).not.toBeNull();
      expect(excerptFrame()).toBeNull();
      await act(async () => {
        read.complete(Result.succeed(BODY));
        await flush(dom.window);
      });
      expect(dom.window.document.querySelector(".notion-clip-body-frame")).toBe(
        frame
      );
      expect(excerptText()?.textContent).toBe("一段落目");
    });

    it("drops the old excerpt while the body is read again and shows only the new one", async () => {
      const second = deferred<Result.Result<NotionArticleContent, "empty">>();
      const read = vi
        .fn<PopupRuntime["readNotionArticleContent"]>()
        .mockResolvedValueOnce(Result.succeed(BODY))
        .mockReturnValueOnce(second.promise);
      const { runtime } = clipRuntime(WEBPAGE_FORM, read);
      await render(runtime);
      await click(CHOOSE_ARTICLES);
      expect(excerptText()?.textContent).toBe("一段落目");
      await click("保存先を切り替え");
      await click(CHOOSE_ARTICLES);
      expect(read).toHaveBeenCalledTimes(2);
      expect(excerptFrame()).toBeNull();
      expect(bodyText()).toContain("本文を読み込んでいます");
      await act(async () => {
        second.complete(
          Result.succeed({
            blocks: [paragraph("新しい本文")],
            truncated: false,
          })
        );
        await flush(dom.window);
      });
      expect(excerptText()?.textContent).toBe("新しい本文");
      expect(bodyText()).not.toContain("一段落目");
    });

    it("shows the excerpt only after a retry reads the body", async () => {
      const read = vi
        .fn<PopupRuntime["readNotionArticleContent"]>()
        .mockResolvedValueOnce(Result.fail("unavailable"))
        .mockResolvedValue(Result.succeed(BODY));
      const { runtime } = clipRuntime(WEBPAGE_FORM, read);
      await render(runtime);
      await click(CHOOSE_ARTICLES);
      expect(excerptFrame()).toBeNull();
      await click("再試行");
      expect(excerptText()?.textContent).toBe("一段落目");
    });

    it("shows no excerpt, and no frame, when the body is empty or unreadable", async () => {
      const { runtime } = clipRuntime(WEBPAGE_FORM, async () =>
        Result.fail("empty")
      );
      await render(runtime);
      await click(CHOOSE_ARTICLES);
      expect(excerptFrame()).toBeNull();
      expect(
        dom.window.document.querySelector(".notion-clip-body-frame")
      ).toBeNull();
    });

    it("shows no excerpt when the body has no paragraph", async () => {
      const { runtime } = clipRuntime(WEBPAGE_FORM, async () =>
        Result.succeed({
          blocks: [
            {
              heading_2: {
                rich_text: [{ text: { content: "見出し" }, type: "text" }],
              },
              type: "heading_2",
            },
          ],
          truncated: false,
        })
      );
      await render(runtime);
      await click(CHOOSE_ARTICLES);
      expect(excerptFrame()).toBeNull();
    });

    it.each([
      { blocks: BODY.blocks, name: "an excerpt is shown", shown: true },
      {
        blocks: [
          {
            heading_2: {
              rich_text: [{ text: { content: "見出し" }, type: "text" }],
            },
            type: "heading_2",
          },
        ],
        name: "no excerpt is shown",
        shown: false,
      },
    ] satisfies {
      blocks: NotionArticleContent["blocks"];
      name: string;
      shown: boolean;
    }[])(
      "saves the image and the body blocks unchanged when $name",
      async ({ blocks, shown }) => {
        const { requests, runtime } = clipRuntime(WEBPAGE_FORM, async () =>
          Result.succeed({ blocks, truncated: false })
        );
        await render(runtime);
        await click(CHOOSE_ARTICLES);
        expect(excerptFrame() !== null).toBe(shown);
        await clickSave();
        expect(savedBlocks(requests)).toEqual([[imageBlock, ...blocks]]);
      }
    );
  });

  describe("persistent live status", () => {
    it("keeps one status element from loading to ready and fills it in place", async () => {
      let finish: (
        result: Awaited<ReturnType<PopupRuntime["readNotionArticleContent"]>>
      ) => void = () => undefined;
      const read: PopupRuntime["readNotionArticleContent"] = () =>
        new Promise((resolve) => {
          finish = resolve;
        });
      const { runtime } = clipRuntime(WEBPAGE_FORM, read);
      await render(runtime);
      await click(CHOOSE_ARTICLES);
      const live = clipActionStatus()?.querySelector("[role='status']");
      expect(live?.classList.contains("mbu-visually-hidden")).toBe(true);
      expect(live?.textContent).toBe("本文を読み込んでいます");
      expect(live?.hasAttribute("aria-hidden")).toBe(false);
      expect(live?.id).toBeTruthy();
      expect(clipActionGroup().getAttribute("aria-describedby")).toBe(live?.id);
      expect(
        saveButton().getAttribute("aria-describedby")?.split(" ")
      ).toContain(live?.id);
      expect(
        clipActionStatus()?.querySelector(".mbu-overlay-status-elapsed")
      ).not.toBeNull();
      const description = (saveButton().getAttribute("aria-describedby") ?? "")
        .split(" ")
        .map((id) => dom.window.document.getElementById(id)?.textContent)
        .join(" ");
      expect(description).not.toMatch(DIGIT);
      await act(async () => {
        finish(Result.succeed(BODY));
        await flush(dom.window);
      });
      expect(clipActionStatus()?.querySelector("[role='status']")).toBe(live);
      expect(live?.textContent).toBe("本文を読み込みました。");
    });
  });

  describe("added blocks", () => {
    const divider = { divider: {}, type: "divider" };
    const withBlocks = (
      blocks: NonNullable<NonNullable<NotionForm["content"]>["blocks"]>
    ): NotionForm => ({
      ...WEBPAGE_FORM,
      content: { blocks, imageSource: "main-image" },
    });

    it("saves them around the body, after the content image", async () => {
      const { requests, runtime } = clipRuntime(
        withBlocks([
          { position: "after", text: "出典メモ", type: "paragraph" },
          { position: "before", type: "divider" },
          { position: "after", source: "url", type: "bookmark" },
        ])
      );
      await render(runtime);
      await click(CHOOSE_ARTICLES);
      await clickSave();
      expect(savedBlocks(requests)).toEqual([
        [
          imageBlock,
          divider,
          ...BODY.blocks,
          paragraph("出典メモ"),
          { bookmark: { url: INITIAL_TAB.url }, type: "bookmark" },
        ],
      ]);
    });

    it("links the source URL as edited on the clip screen and leaves the link out while it is not a web URL", async () => {
      const { requests, runtime } = clipRuntime({
        ...WEBPAGE_FORM,
        content: {
          blocks: [{ position: "before", source: "url", type: "bookmark" }],
        },
      });
      await render(runtime);
      await click(CHOOSE_ARTICLES);
      await edit("タイトルのリンク", "chrome://extensions");
      expect(bodyText()).toContain(
        "追加したブロックのうち 1 件を省いて保存します。画像や URL を取得できませんでした。"
      );
      await clickSave();
      expect(pageCreates(requests)).toEqual([]);
      await edit("タイトルのリンク", "https://example.test/edited");
      await clickSave();
      expect(savedBlocks(requests)).toEqual([
        [
          {
            bookmark: { url: "https://example.test/edited" },
            type: "bookmark",
          },
          ...BODY.blocks,
        ],
      ]);
    });

    it("reads the image sources its blocks use and says when a block is left out", async () => {
      const { requests, runtime } = clipRuntime(
        withBlocks([
          { position: "after", source: "site-icon", type: "image" },
          { position: "after", type: "divider" },
        ])
      );
      await render(runtime);
      await click(CHOOSE_ARTICLES);
      expect(runtime.readNotionArticle).toHaveBeenCalledExactlyOnceWith({
        id: INITIAL_TAB.id,
        imageSources: ["main-image", "site-icon"],
        url: INITIAL_TAB.url,
      });
      expect(bodyText()).toContain(
        "追加したブロックのうち 1 件を省いて保存します。画像や URL を取得できませんでした。"
      );
      await clickSave();
      expect(savedBlocks(requests)).toEqual([
        [imageBlock, ...BODY.blocks, divider],
      ]);
    });
  });

  it("never reads the page body for a Bookmark clip and sends no blocks", async () => {
    const { requests, runtime } = clipRuntime(FORM);
    await render(runtime);
    await click(CHOOSE_ARTICLES);
    expect(clipAction()).toContain("リンクのみ");
    expect(clipActionDescriptionText()).toBeUndefined();
    await clickSave();
    expect(runtime.readNotionArticleContent).not.toHaveBeenCalled();
    expect(pageCreates(requests)).toHaveLength(1);
    expect(pageCreates(requests)[0]).not.toHaveProperty("blocks");
  });

  it("switches a Bookmark form to Save Webpage for this clip only", async () => {
    const { requests, runtime } = clipRuntime(FORM);
    await render(runtime);
    await click(CHOOSE_ARTICLES);
    await chooseClipAction("Web ページ");
    expect(runtime.readNotionArticleContent).toHaveBeenCalledExactlyOnceWith({
      id: INITIAL_TAB.id,
      url: INITIAL_TAB.url,
    });
    expect(clipActionDescriptionText()).toBeUndefined();
    await chooseClipAction("リンクのみ");
    await chooseClipAction("Web ページ");
    expect(runtime.readNotionArticleContent).toHaveBeenCalledTimes(1);
    await clickSave();
    expect(savedBlocks(requests)).toEqual([BODY.blocks]);
    expect(
      requests.mock.calls.some(
        ([request]) => request.action === "notionMutateForm"
      )
    ).toBe(false);
    expect(await runtime.storageLocalGet(["notionForms"])).toEqual(
      Result.succeed({ notionForms: [FORM] })
    );
    await click("クリップ画面に戻る");
    expect(clipAction()).toContain("リンクのみ");
  });

  it("sends the Bookmark choice made on a Save Webpage form without blocks", async () => {
    const { requests, runtime } = clipRuntime(WEBPAGE_FORM);
    await render(runtime);
    await click(CHOOSE_ARTICLES);
    expect(clipAction()).toContain("Web ページ");
    await chooseClipAction("リンクのみ");
    await clickSave();
    expect(pageCreates(requests)[0]).not.toHaveProperty("blocks");
  });

  it("sends the content image before the body and notes a truncated body", async () => {
    const { requests, runtime } = clipRuntime(WEBPAGE_FORM, async () =>
      Result.succeed({ ...BODY, truncated: true })
    );
    await render(runtime);
    await click(CHOOSE_ARTICLES);
    expect(bodyText()).toContain("本文が長いため、途中までを保存します。");
    await clickSave();
    const [blocks] = savedBlocks(requests);
    expect(blocks).toEqual([
      imageBlock,
      ...BODY.blocks,
      {
        paragraph: {
          rich_text: [
            {
              annotations: { italic: true },
              text: { content: "（本文が長いため、ここまでを保存しました）" },
              type: "text",
            },
          ],
        },
        type: "paragraph",
      },
    ]);
    expect(bodyText()).toContain("本文が長いため、途中までを保存しました。");
  });

  it("omits an unavailable content image with a notice and still saves the body", async () => {
    const { requests, runtime } = testRuntime({
      forms: [WEBPAGE_FORM],
      readArticle: async () => Result.succeed({}),
      readContent: async () => Result.succeed(BODY),
    });
    await render(runtime);
    await click(CHOOSE_ARTICLES);
    expect(bodyText()).toContain("画像を入れずに保存します");
    await clickSave();
    expect(savedBlocks(requests)).toEqual([BODY.blocks]);
  });

  it("blocks saving while the body is loading", async () => {
    const pending = deferred<Result.Result<NotionArticleContent, "empty">>();
    const { requests, runtime } = clipRuntime(
      WEBPAGE_FORM,
      () => pending.promise
    );
    await render(runtime);
    await click(CHOOSE_ARTICLES);
    expect(bodyText()).toContain("本文を読み込んでいます");
    expect(saveButton().getAttribute("aria-disabled")).toBe("true");
    await clickSave();
    expect(pageCreates(requests)).toHaveLength(0);
    await act(async () => {
      pending.complete(Result.succeed(BODY));
      await flush(dom.window);
    });
    expect(saveButton().getAttribute("aria-disabled")).toBe("false");
    await clickSave();
    expect(savedBlocks(requests)).toEqual([[imageBlock, ...BODY.blocks]]);
  });

  it("shows why the body is missing, writes nothing until Bookmark is chosen, then saves without blocks", async () => {
    const { requests, runtime } = clipRuntime(WEBPAGE_FORM, async () =>
      Result.fail("empty")
    );
    await render(runtime);
    await click(CHOOSE_ARTICLES);
    expect(
      dom.window.document.querySelector('[role="alert"]')?.textContent
    ).toContain("このページから本文を取り出せませんでした。");
    await clickSave();
    expect(pageCreates(requests)).toHaveLength(0);
    await click("今回は「リンクのみ」に切り替える");
    expect(pageCreates(requests)).toHaveLength(0);
    expect(clipAction()).toContain("リンクのみ");
    expect(dom.window.document.activeElement).toBe(
      clipActionRadio("リンクのみ")
    );
    expect(clipActionStatus()).toBeNull();
    await clickSave();
    expect(pageCreates(requests)).toHaveLength(1);
    expect(pageCreates(requests)[0]).not.toHaveProperty("blocks");
  });

  it("keeps the save button the only primary button while the body failed and points it at the status", async () => {
    const read = vi
      .fn<PopupRuntime["readNotionArticleContent"]>()
      .mockResolvedValue(Result.fail("unavailable"));
    const { runtime } = clipRuntime(WEBPAGE_FORM, read);
    await render(runtime);
    await click(CHOOSE_ARTICLES);
    const primary = [
      ...dom.window.document.querySelectorAll("button.btn-primary"),
    ];
    expect(primary).toEqual([saveButton()]);
    expect(
      [...dom.window.document.querySelectorAll("button.btn-outline")].map(
        (button) => button.textContent
      )
    ).toContain("再試行");
    const reason = clipActionStatus()?.querySelector(".notion-error-message");
    expect(reason?.id).toBeTruthy();
    expect(clipActionGroup().getAttribute("aria-describedby")).toBe(reason?.id);
    expect(saveButton().getAttribute("aria-describedby")?.split(" ")).toContain(
      reason?.id
    );
    expect(
      dom.window.document
        .getElementById(
          clipActionGroup().getAttribute("aria-describedby") ?? ""
        )
        ?.querySelector("button")
    ).toBeNull();
    await chooseClipAction("リンクのみ");
    expect(
      saveButton().getAttribute("aria-describedby")?.split(" ")
    ).toHaveLength(1);
  });

  it("retries an unreadable body and saves once it is read", async () => {
    const read = vi
      .fn<PopupRuntime["readNotionArticleContent"]>()
      .mockResolvedValueOnce(Result.fail("unavailable"))
      .mockResolvedValue(Result.succeed(BODY));
    const { requests, runtime } = clipRuntime(WEBPAGE_FORM, read);
    await render(runtime);
    await click(CHOOSE_ARTICLES);
    expect(bodyText()).toContain("本文を読み取れませんでした。");
    await clickSave();
    expect(pageCreates(requests)).toHaveLength(0);
    await click("再試行");
    expect(bodyText()).not.toContain("本文を読み取れませんでした。");
    await clickSave();
    expect(savedBlocks(requests)).toEqual([[imageBlock, ...BODY.blocks]]);
  });

  it("asks to reselect the target when the page changed, then reads the new clip", async () => {
    const read = vi
      .fn<PopupRuntime["readNotionArticleContent"]>()
      .mockResolvedValueOnce(Result.fail("tab-changed"))
      .mockResolvedValue(Result.succeed(BODY));
    const { requests, runtime } = clipRuntime(WEBPAGE_FORM, read);
    await render(runtime);
    await click(CHOOSE_ARTICLES);
    expect(bodyText()).toContain("対象タブのページが変わりました");
    await clickSave();
    expect(pageCreates(requests)).toHaveLength(0);
    await click("対象を選び直す");
    expect(dom.window.document.querySelector('[role="dialog"]')).toBeNull();
    await clickSave();
    expect(savedBlocks(requests)).toEqual([[imageBlock, ...BODY.blocks]]);
  });

  it.each(["title", "clip action"])(
    "confirms reselection after changing only the %s",
    async (changed) => {
      const read = vi
        .fn<PopupRuntime["readNotionArticleContent"]>()
        .mockResolvedValueOnce(Result.fail("tab-changed"))
        .mockResolvedValue(Result.succeed(BODY));
      const { runtime } = clipRuntime(
        changed === "title" ? WEBPAGE_FORM : FORM,
        read
      );
      await render(runtime);
      await click(CHOOSE_ARTICLES);
      if (changed === "title") {
        await edit("Title", "編集中のタイトル");
      } else {
        await chooseClipAction("Web ページ");
      }

      const reselect = getButton("対象を選び直す");
      await click("対象を選び直す");
      expect(read).toHaveBeenCalledOnce();
      await click("操作を取り消す");
      expect(dom.window.document.activeElement).toBe(reselect);
      expect(getButton("対象を選び直す")).toBe(reselect);
      expect(read).toHaveBeenCalledOnce();
      expect(clipAction()).toBe("Web ページ");
      if (changed === "title") {
        expect(bodyText()).not.toContain("本文を読み込みました。");
        expect(
          dom.window.document.querySelector<HTMLInputElement>(
            ".notion-editor-inputs input"
          )?.value
        ).toBe("編集中のタイトル");
      }

      await click("対象を選び直す");
      await click("変更を破棄して続ける");
      expect(dom.window.document.querySelector('[role="dialog"]')).toBeNull();
      expect(clipAction()).toBe(
        changed === "title" ? "Web ページ" : "リンクのみ"
      );
      if (changed === "title") {
        expect(read).toHaveBeenCalledTimes(2);
        expect(
          dom.window.document.querySelector<HTMLInputElement>(
            ".notion-editor-inputs input"
          )?.value
        ).not.toBe("編集中のタイトル");
      }
    }
  );

  it("treats a clip without a readable tab as unavailable for body reading", async () => {
    const { requests, runtime } = testRuntime({
      forms: [WEBPAGE_FORM],
      getActive: async () => Result.succeed({ url: "chrome://extensions" }),
    });
    await render(runtime);
    await click(CHOOSE_ARTICLES);
    expect(runtime.readNotionArticleContent).not.toHaveBeenCalled();
    expect(bodyText()).toContain("本文を読み取れませんでした。");
    await clickSave();
    expect(pageCreates(requests)).toHaveLength(0);
  });

  it("disables target reselection while the form is reloading", async () => {
    const refreshed = deferred<unknown>();
    const { runtime } = testRuntime({
      forms: [WEBPAGE_FORM],
      readContent: async () => Result.fail("tab-changed"),
      respond: (request) =>
        request.action === "notionGetDatabaseSchema" && request.refresh
          ? refreshed.promise
          : Result.succeed(schema()),
    });
    await render(runtime);
    await click(CHOOSE_ARTICLES);
    const latest = { ...WEBPAGE_FORM, revision: 2 };
    await act(async () => {
      await runtime.storageLocalSet({ notionForms: [latest] });
      for (const listener of storageChangeListeners) {
        listener({ notionForms: { newValue: [latest] } }, "local");
      }
      await flush(dom.window);
    });
    await click("フォームを再読み込み");
    expect(getButton("対象を選び直す").disabled).toBe(true);
    const switchToBookmark = getButton("今回は「リンクのみ」に切り替える");
    expect(switchToBookmark.disabled).toBe(true);
    await act(async () => {
      refreshed.complete(Result.succeed(schema()));
      await flush(dom.window);
    });
    expect(getButton("対象を選び直す").disabled).toBe(false);
    expect(switchToBookmark.disabled).toBe(false);
  });

  it("discards a body that arrives after the clip moved on", async () => {
    const stale = deferred<Result.Result<NotionArticleContent, "empty">>();
    const read = vi
      .fn<PopupRuntime["readNotionArticleContent"]>()
      .mockReturnValueOnce(stale.promise)
      .mockResolvedValue(
        Result.succeed({ blocks: [paragraph("新しい本文")], truncated: false })
      );
    const { requests, runtime } = clipRuntime(WEBPAGE_FORM, read);
    await render(runtime);
    await click(CHOOSE_ARTICLES);
    await click("保存先を切り替え");
    await click(CHOOSE_ARTICLES);
    await act(async () => {
      stale.complete(Result.succeed(BODY));
      await flush(dom.window);
    });
    await clickSave();
    expect(savedBlocks(requests)).toEqual([
      [imageBlock, paragraph("新しい本文")],
    ]);
  });

  it("keeps the chosen action and the read body after a failed save", async () => {
    const respond = vi
      .fn<(request: NotionRequest) => unknown>()
      .mockReturnValueOnce(Result.fail({ kind: "forbidden", status: 403 }))
      .mockReturnValue(Result.succeed(PAGE));
    const { requests, runtime } = clipRuntime(FORM, undefined, respond);
    await render(runtime);
    await click(CHOOSE_ARTICLES);
    await chooseClipAction("Web ページ");
    await clickSave();
    expect(dom.window.document.querySelector('[role="alert"]')).not.toBeNull();
    expect(clipAction()).toContain("Web ページ");
    await clickSave();
    expect(savedBlocks(requests)).toEqual([BODY.blocks, BODY.blocks]);
    expect(runtime.readNotionArticleContent).toHaveBeenCalledTimes(1);
  });

  it("keeps the chosen action and the read body when the form is reloaded after a revision change", async () => {
    const { requests, runtime } = clipRuntime(FORM);
    await render(runtime);
    await click(CHOOSE_ARTICLES);
    await chooseClipAction("Web ページ");
    const latest: NotionForm = {
      ...FORM,
      clipAction: "webpage-content",
      revision: 2,
    };
    await act(async () => {
      await runtime.storageLocalSet({ notionForms: [latest] });
      for (const listener of storageChangeListeners) {
        listener({ notionForms: { newValue: [latest] } }, "local");
      }
      await flush(dom.window);
    });
    expect(saveButton().getAttribute("aria-disabled")).toBe("true");
    await click("フォームを再読み込み");
    expect(clipAction()).toContain("Web ページ");
    await click("このフォームを編集");
    expect(navigate).not.toHaveBeenCalled();
    await click("操作を取り消す");
    await clickSave();
    expect(savedBlocks(requests)).toEqual([BODY.blocks]);
    expect(pageCreates(requests)[0]).toMatchObject({ revision: 2 });
    expect(runtime.readNotionArticleContent).toHaveBeenCalledTimes(1);
  });

  it("reports the action change and disables the action controls while saving", async () => {
    const pending = deferred<unknown>();
    const onDirtyChange = vi.fn();
    const { runtime } = clipRuntime(FORM, undefined, () => pending.promise);
    await act(async () => {
      root.render(
        <NotionPane
          navigate={navigate}
          notify={notify}
          onDirtyChange={onDirtyChange}
          runtime={runtime}
          surface="popup"
        />
      );
      await flush(dom.window);
    });
    await click(CHOOSE_ARTICLES);
    await chooseClipAction("Web ページ");
    expect(onDirtyChange).toHaveBeenLastCalledWith(true);
    await clickSave();
    expect(clipActionRadio("Web ページ").getAttribute("aria-disabled")).toBe(
      "true"
    );
    expect(clipActionRadio("リンクのみ").getAttribute("aria-disabled")).toBe(
      "true"
    );
    await act(async () => {
      pending.complete(Result.succeed(PAGE));
      await flush(dom.window);
    });
  });

  describe("saved page", () => {
    const savedWith = (content: unknown) =>
      clipRuntime(WEBPAGE_FORM, undefined, () =>
        Result.succeed({ ...PAGE, content })
      );

    it("says the body is partial and that nothing is resent after a definite failure", async () => {
      const { requests, runtime } = savedWith({
        error: { kind: "rate-limited" },
        saved: 100,
        total: 250,
      });
      await render(runtime);
      await click(CHOOSE_ARTICLES);
      await clickSave();
      expect(heading()).toBe("ページを作成しました（本文は途中まで）");
      const alert = dom.window.document.querySelector('[role="alert"]');
      expect(alert?.textContent).toBe(
        "Notion のページは作成済みですが、本文は 250 件中 100 件までしか保存できていません。残りは自動では再送しません。"
      );
      expect(bodyText()).not.toContain("Notion に保存しました");
      expect(getButton("Notion で開く")).toBeDefined();
      expect(
        [...dom.window.document.querySelectorAll("button")].some((button) =>
          button.textContent?.includes("再送")
        )
      ).toBe(false);
      expect(pageCreates(requests)).toHaveLength(1);
    });

    it("says whether the rest was saved cannot be confirmed after an unknown outcome", async () => {
      const { runtime } = savedWith({
        error: { kind: "unknown-outcome" },
        saved: 100,
        total: 250,
      });
      await render(runtime);
      await click(CHOOSE_ARTICLES);
      await clickSave();
      expect(heading()).toBe("ページを作成しました（本文の保存結果は不明）");
      expect(dom.window.document.activeElement?.textContent).toBe(heading());
      expect(
        dom.window.document.querySelector('[role="alert"]')?.textContent
      ).toBe(
        "本文 250 件のうち、保存を確認できたのは 100 件です。続きは Notion で確認してください。自動では再送しません。"
      );
      const open = getButton("Notion で開く");
      const back = getButton("クリップ画面に戻る");
      expect(open.nextElementSibling).toBe(back);
      expect(dom.window.document.querySelector('[role="status"]')).toBeNull();
    });

    it("notes that a fully saved body was cut short", async () => {
      const { runtime } = clipRuntime(
        WEBPAGE_FORM,
        async () => Result.succeed({ ...BODY, truncated: true }),
        () => Result.succeed({ ...PAGE, content: { saved: 4, total: 4 } })
      );
      await render(runtime);
      await click(CHOOSE_ARTICLES);
      await clickSave();
      expect(heading()).toBe("Notion に保存しました");
      expect(bodyText()).toContain("本文が長いため、途中までを保存しました。");
      expect(dom.window.document.querySelector('[role="alert"]')).toBeNull();
    });
  });
});

describe("Notion form clip action and content settings", () => {
  const SAVED_CONTENT: NotionForm = {
    ...FORM,
    clipAction: "webpage-content",
    content: { imageSource: "site-icon" },
  };
  const BOOKMARK_ONLY = "「リンクのみ」では本文を保存しません";

  function controlByLabel(label: string): HTMLElement {
    const control = [...dom.window.document.querySelectorAll("label")].find(
      (item) => item.textContent?.trim() === label
    )?.control;
    if (!(control instanceof dom.window.HTMLElement)) {
      throw new Error(`Control not found: ${label}`);
    }
    return control;
  }

  async function choose(label: string, option: string) {
    await act(async () => {
      controlByLabel(label).click();
      await flush(dom.window);
      const item = [
        ...dom.window.document.querySelectorAll<HTMLElement>(
          ".mbu-select-popup .mbu-select-item"
        ),
      ].findLast((candidate) => candidate.textContent?.includes(option));
      if (!item) {
        throw new Error(`Select option not found: ${option}`);
      }
      item.dispatchEvent(
        new dom.window.MouseEvent("mousemove", { bubbles: true })
      );
      await flush(dom.window);
      item.click();
      await flush(dom.window);
    });
  }

  function clipActionRadios(): HTMLElement[] {
    const group = [
      ...dom.window.document.querySelectorAll<HTMLElement>(
        '[role="radiogroup"]'
      ),
    ].find((candidate) => {
      const labelId = candidate.getAttribute("aria-labelledby");
      return (
        labelId !== null &&
        dom.window.document.getElementById(labelId)?.textContent?.trim() ===
          "内容"
      );
    });
    if (!group) {
      throw new Error("Clip action radio group not found");
    }
    return [...group.querySelectorAll<HTMLElement>('[role="radio"]')];
  }

  function checkedClipAction(): string | undefined {
    return clipActionRadios()
      .find((radio) => radio.getAttribute("aria-checked") === "true")
      ?.closest("label")
      ?.textContent?.trim();
  }

  async function chooseSavedClipAction(option: string) {
    const radio = clipActionRadios().find(
      (candidate) => candidate.closest("label")?.textContent?.trim() === option
    );
    if (!radio) {
      throw new Error(`Clip action not found: ${option}`);
    }
    await act(async () => {
      radio.click();
      await flush(dom.window);
    });
  }

  const isDisabled = (control: HTMLElement) =>
    control.hasAttribute("disabled") ||
    control.getAttribute("aria-disabled") === "true";
  const imageSelect = () => controlByLabel("本文の先頭に置く画像");
  const bodyText = () => dom.window.document.body.textContent ?? "";
  const statuses = () =>
    [...dom.window.document.querySelectorAll('[role="status"]')]
      .map((status) => status.textContent)
      .join("\n");

  function savedForms(requests: ReturnType<typeof testRuntime>["requests"]) {
    return requests.mock.calls.flatMap(([request]) =>
      request.action === "notionMutateForm" &&
      request.mutation.operation !== "delete"
        ? [request.mutation.form]
        : []
    );
  }

  async function openNewForm() {
    const { requests, runtime } = testRuntime({
      forms: [],
      respond: async (request) => {
        switch (request.action) {
          case "notionListDatabases":
            return searchResult([
              {
                databaseId: DATABASE,
                dataSourceId: SOURCE_A,
                label: "記事一覧",
              },
            ]);
          case "notionGetDatabaseSchema":
            return Result.succeed(schema());
          case "notionMutateForm": {
            if (request.mutation.operation !== "create") {
              return Result.fail({ kind: "invalid-request" });
            }
            const saved = { ...request.mutation.form, revision: 1 };
            await runtime.storageLocalSet({ notionForms: [saved] });
            return Result.succeed([saved]);
          }
          default:
            return Result.succeed(PAGE);
        }
      },
    });
    await renderOptions(runtime);
    await click("最初のフォームを作成");
    await click("既存 DB を接続");
    await act(async () => {
      dom.window.document
        .querySelector<HTMLElement>('[role="option"]')
        ?.click();
      await flush(dom.window);
    });
    return requests;
  }

  async function renderSaved(form: NotionForm, onDirtyChange?: () => void) {
    const { requests, runtime } = editorRuntime(form, []);
    await renderFormEditor(runtime, form, onDirtyChange);
    return requests;
  }

  it("starts a new form on Save Webpage with the body and the main image", async () => {
    const requests = await openNewForm();
    expect(checkedClipAction()).toBe("Web ページ");
    expect(isDisabled(imageSelect())).toBe(false);
    expect(imageSelect().textContent).toContain("メイン画像");
    expect(bodyText()).not.toContain(BOOKMARK_ONLY);
    await click("フォームを保存");
    expect(savedForms(requests)[0]).toMatchObject({
      clipAction: "webpage-content",
      content: { imageSource: "main-image" },
    });
  });

  it("pauses the content settings when a new form is switched to Bookmark", async () => {
    const requests = await openNewForm();
    await chooseSavedClipAction("リンクのみ");
    expect(isDisabled(imageSelect())).toBe(true);
    expect(bodyText()).toContain(BOOKMARK_ONLY);
    await click("フォームを保存");
    expect(savedForms(requests)[0]).toMatchObject({ clipAction: "bookmark" });
  });

  it("saves Save Webpage with the chosen image as content", async () => {
    const requests = await openNewForm();
    await choose("本文の先頭に置く画像", "サイトアイコン");
    await click("フォームを保存");
    expect(savedForms(requests)[0]).toMatchObject({
      clipAction: "webpage-content",
      content: { imageSource: "site-icon" },
    });
  });

  it("saves no leading image when the new form's main image is cleared", async () => {
    const requests = await openNewForm();
    await choose("本文の先頭に置く画像", "なし");
    await click("フォームを保存");
    const [form] = savedForms(requests);
    expect(form).toMatchObject({ clipAction: "webpage-content" });
    expect(form).not.toHaveProperty("content");
  });

  it("shows saved content settings and keeps them when Bookmark is chosen", async () => {
    const requests = await renderSaved(SAVED_CONTENT);
    expect(checkedClipAction()).toBe("Web ページ");
    expect(imageSelect().textContent).toContain("サイトアイコン");
    await chooseSavedClipAction("リンクのみ");
    expect(imageSelect().textContent).toContain("サイトアイコン");
    await click("フォームを保存");
    expect(savedForms(requests)[0]).toMatchObject({
      clipAction: "bookmark",
      content: { imageSource: "site-icon" },
    });
  });

  it("keeps the saved clip action and content when only another field changes", async () => {
    const requests = await renderSaved(SAVED_CONTENT);
    await openRow("Title");
    await edit("取得できない場合のタイトル", "別のタイトル");
    await click("フォームを保存");
    expect(savedForms(requests)[0]).toMatchObject({
      clipAction: "webpage-content",
      content: { imageSource: "site-icon" },
    });
  });

  it("keeps the clip action and content when the destination changes", async () => {
    const { requests, runtime } = testRuntime({
      forms: [SAVED_CONTENT],
      respond: (request) => {
        switch (request.action) {
          case "notionListDatabases":
            return searchResult([
              {
                databaseId: DATABASE,
                dataSourceId: SOURCE_B,
                label: "別の保存先",
              },
            ]);
          case "notionGetDatabaseSchema":
            return Result.succeed(schema(request.dataSourceId));
          default:
            return Result.succeed([SAVED_CONTENT]);
        }
      },
    });
    await renderFormEditor(runtime, SAVED_CONTENT);
    await click("保存先を変更");
    await act(async () => {
      dom.window.document
        .querySelector<HTMLElement>('[role="option"]')
        ?.click();
      await flush(dom.window);
    });
    await click("フォームを保存");
    expect(savedForms(requests)[0]).toMatchObject({
      clipAction: "webpage-content",
      content: { imageSource: "site-icon" },
      dataSourceId: SOURCE_B,
    });
  });

  it("is not dirty for an untouched Bookmark form and saves it without content", async () => {
    const dirty = vi.fn<(value: boolean) => void>();
    const requests = await renderSaved(FORM, dirty);
    expect(dirty).toHaveBeenLastCalledWith(false);
    await chooseSavedClipAction("Web ページ");
    expect(dirty).toHaveBeenLastCalledWith(true);
    await chooseSavedClipAction("リンクのみ");
    expect(dirty).toHaveBeenLastCalledWith(false);
    await click("フォームを保存");
    const [form] = savedForms(requests);
    expect(form).toMatchObject({ clipAction: "bookmark" });
    expect(form).not.toHaveProperty("content");
  });

  it("treats the default content like a missing one when judging changes", async () => {
    const dirty = vi.fn<(value: boolean) => void>();
    await renderSaved(
      {
        ...FORM,
        clipAction: "webpage-content",
        content: {},
      },
      dirty
    );
    expect(dirty).toHaveBeenLastCalledWith(false);
    await choose("本文の先頭に置く画像", "メイン画像");
    expect(dirty).toHaveBeenLastCalledWith(true);
    await choose("本文の先頭に置く画像", "なし");
    expect(dirty).toHaveBeenLastCalledWith(false);
  });

  describe("added blocks", () => {
    const DIVIDER_BEFORE = { position: "before", type: "divider" } as const;
    const NOTE_AFTER = {
      position: "after",
      text: "出典メモ",
      type: "paragraph",
    } as const;
    const WITH_BLOCKS: NotionForm = {
      ...FORM,
      clipAction: "webpage-content",
      content: { blocks: [NOTE_AFTER, DIVIDER_BEFORE] },
    };
    const contentGroup = () => {
      const group = [...dom.window.document.querySelectorAll(".mbu-fieldset")]
        .filter((fieldset) => fieldset.textContent?.startsWith("本文"))
        .at(-1);
      if (!group) {
        throw new Error("Content group not found");
      }
      return group;
    };
    const blockRowNames = () =>
      [...contentGroup().querySelectorAll(".notion-row-name")].map(
        (element) => element.textContent
      );
    const blockSummaries = () =>
      [...contentGroup().querySelectorAll(".notion-row-value")].map(
        (element) => element.textContent
      );
    const textArea = () => {
      const control = controlByLabel("テキストの内容");
      if (!(control instanceof dom.window.HTMLTextAreaElement)) {
        throw new Error("Textarea not found");
      }
      return control;
    };
    async function writeText(value: string) {
      await act(async () => {
        inputValue(dom.window, textArea(), value);
        await flush(dom.window);
      });
    }
    async function addBlock(type: string) {
      await chooseFieldFromMenu("ブロックを追加", type);
    }
    async function chooseBlockSource(row: string, source: string) {
      await click(`「${row}」の値の取得元`);
      await act(async () => {
        const item = [
          ...dom.window.document.querySelectorAll<HTMLElement>(
            ".mbu-select-popup .mbu-select-item"
          ),
        ].findLast((candidate) => candidate.textContent?.includes(source));
        if (!item) {
          throw new Error(`Source option not found: ${source}`);
        }
        item.dispatchEvent(
          new dom.window.MouseEvent("mousemove", { bubbles: true })
        );
        await flush(dom.window);
        item.click();
        await flush(dom.window);
      });
    }

    it("adds the four block types after the page content and saves their values", async () => {
      const requests = await openNewForm();
      await chooseSavedClipAction("Web ページ");
      expect(blockRowNames()).toEqual(["ページ本文"]);
      await addBlock("テキスト");
      expect(dom.window.document.activeElement).toBe(textArea());
      await writeText("出典メモ");
      await addBlock("区切り線");
      await addBlock("リンク（ブックマーク）");
      await addBlock("画像");
      await chooseBlockSource("ブロック 4（画像）", "固定値を設定");
      await edit("URL", "https://images.example.com/banner.png");
      expect(blockRowNames()).toEqual([
        "ページ本文",
        "テキスト",
        "区切り線",
        "リンク（ブックマーク）",
        "画像",
      ]);
      expect(blockSummaries()).toEqual([
        "記事の本文",
        "出典メモ",
        "",
        "ページ URL",
        "https://images.example.com/banner.png",
      ]);
      await click("フォームを保存");
      expect(savedForms(requests)[0]).toMatchObject({
        clipAction: "webpage-content",
        content: {
          blocks: [
            NOTE_AFTER,
            { position: "after", type: "divider" },
            { position: "after", source: "url", type: "bookmark" },
            {
              position: "after",
              source: "fixed",
              type: "image",
              url: "https://images.example.com/banner.png",
            },
          ],
        },
      });
    });

    it("switches a link between the page URL and a fixed URL", async () => {
      const requests = await openNewForm();
      await chooseSavedClipAction("Web ページ");
      await addBlock("リンク（ブックマーク）");
      await chooseBlockSource(
        "ブロック 1（リンク（ブックマーク））",
        "固定値を設定"
      );
      await edit("URL", "http://example.com/reference");
      await click("フォームを保存");
      expect(savedForms(requests)[0]?.content?.blocks).toEqual([
        {
          position: "after",
          source: "fixed",
          type: "bookmark",
          url: "http://example.com/reference",
        },
      ]);
    });

    it("keeps the form unsaved while a block value is invalid and opens its row with the reason", async () => {
      const requests = await openNewForm();
      await chooseSavedClipAction("Web ページ");
      await addBlock("テキスト");
      await addBlock("画像");
      await chooseBlockSource("ブロック 2（画像）", "固定値を設定");
      await edit("URL", "http://images.example.com/a.png");
      await click("「ブロック 1（テキスト）」の編集欄");
      await click("「ブロック 2（画像）」の編集欄");
      expect(
        getButton("「ブロック 1（テキスト）」の編集欄").getAttribute(
          "aria-expanded"
        )
      ).toBe("false");
      await click("フォームを保存");
      expect(savedForms(requests)).toEqual([]);
      const alerts = [...contentGroup().querySelectorAll('[role="alert"]')].map(
        (alert) => alert.textContent
      );
      expect(alerts).toEqual([
        "テキストを2,000文字以内で入力してください。",
        "公開 HTTPS の URL を2,000文字以内で入力してください。",
      ]);
      expect(textArea().getAttribute("aria-invalid")).toBe("true");
      await writeText("メモ");
      await edit("URL", "https://images.example.com/a.png");
      await click("フォームを保存");
      expect(savedForms(requests)).toHaveLength(1);
    });

    it("shows saved blocks around the page content and is not dirty until one changes", async () => {
      const dirty = vi.fn<(value: boolean) => void>();
      await renderSaved(WITH_BLOCKS, dirty);
      expect(blockRowNames()).toEqual(["区切り線", "ページ本文", "テキスト"]);
      expect(dirty).toHaveBeenLastCalledWith(false);
      await click("「ブロック 2（テキスト）」の値の編集");
      await writeText("別のメモ");
      expect(dirty).toHaveBeenLastCalledWith(true);
      await writeText("出典メモ");
      expect(dirty).toHaveBeenLastCalledWith(false);
    });

    it("removes a block, moves focus to the next row and drops the content once nothing is left", async () => {
      const requests = await renderSaved(WITH_BLOCKS);
      await chooseFieldFromMenu(
        "「ブロック 2（テキスト）」の設定",
        "ブロックを外す"
      );
      expect(blockRowNames()).toEqual(["区切り線", "ページ本文"]);
      expect(dom.window.document.activeElement).toBe(
        getButton("「ブロック 1（区切り線）」の設定")
      );
      await chooseFieldFromMenu(
        "「ブロック 1（区切り線）」の設定",
        "ブロックを外す"
      );
      expect(blockRowNames()).toEqual(["ページ本文"]);
      expect(dom.window.document.activeElement).toBe(
        getButton("ブロックを追加")
      );
      await click("フォームを保存");
      const [form] = savedForms(requests);
      expect(form).toMatchObject({ clipAction: "webpage-content" });
      expect(form).not.toHaveProperty("content");
    });

    it("lets a divider be edited for its position and removed", async () => {
      await renderSaved(WITH_BLOCKS);
      await click("「ブロック 1（区切り線）」の設定");
      expect(menuItems().map((item) => item.textContent?.trim())).toEqual([
        "値を編集",
        "ブロックを外す",
      ]);
    });

    it("pauses the list on Bookmark and keeps the blocks in the saved form", async () => {
      const requests = await renderSaved(WITH_BLOCKS);
      await chooseSavedClipAction("リンクのみ");
      expect(getButton("ブロックを追加").disabled).toBe(true);
      expect(getButton("「ブロック 2（テキスト）」の設定").disabled).toBe(true);
      await click("フォームを保存");
      expect(savedForms(requests)[0]).toMatchObject({
        clipAction: "bookmark",
        content: { blocks: [NOTE_AFTER, DIVIDER_BEFORE] },
      });
    });

    it("stops adding at the limit and says so", async () => {
      await renderSaved({
        ...WITH_BLOCKS,
        content: {
          blocks: Array.from({ length: 20 }, () => DIVIDER_BEFORE),
        },
      });
      expect(getButton("ブロックを追加").disabled).toBe(true);
      expect(statuses()).toContain("追加できるブロックは 20 件までです。");
    });
  });

  describe("form summaries", () => {
    const SECOND = { ...FORM, id: FORM_B };
    const chooseButtons = () =>
      [...dom.window.document.querySelectorAll("button")].filter((button) =>
        button.getAttribute("aria-label")?.endsWith("を選択")
      );

    async function expectBothSelectable(forms: NotionForm[]) {
      const { runtime } = testRuntime({ forms });
      await render(runtime);
      const buttons = chooseButtons();
      expect(buttons).toHaveLength(2);
      expect(buttons.map((button) => button.disabled)).toEqual([false, false]);
      return buttons.map((button) => button.getAttribute("aria-label") ?? "");
    }

    it("names the clip action and tells forms that differ only by it apart", async () => {
      const labels = await expectBothSelectable([
        FORM,
        { ...SECOND, clipAction: "webpage-content" },
      ]);
      expect(labels[0]).toContain("リンクのみ");
      expect(labels[1]).toContain("Web ページ");
    });

    it("tells Save Webpage forms that differ only by content apart", async () => {
      const labels = await expectBothSelectable([
        { ...FORM, clipAction: "webpage-content" },
        {
          ...SECOND,
          clipAction: "webpage-content",
          content: { imageSource: "main-image" },
        },
      ]);
      expect(labels[0]).not.toContain("先頭画像");
      expect(labels[1]).toContain("先頭画像: メイン画像");
    });

    it("counts added blocks and tells forms that differ only by them apart", async () => {
      const labels = await expectBothSelectable([
        { ...FORM, clipAction: "webpage-content" },
        {
          ...SECOND,
          clipAction: "webpage-content",
          content: {
            blocks: [
              { position: "after", type: "divider" },
              { position: "before", text: "メモ", type: "paragraph" },
            ],
          },
        },
      ]);
      expect(labels[0]).not.toContain("追加ブロック");
      expect(labels[1]).toContain("追加ブロック 2 件");
    });

    it("tells forms with the same number of blocks apart by what the blocks hold", async () => {
      const withNote = (id: string, text: string): NotionForm => ({
        ...FORM,
        clipAction: "webpage-content",
        content: {
          blocks: [{ position: "after", text, type: "paragraph" }],
        },
        id,
      });
      const labels = await expectBothSelectable([
        withNote(FORM.id, "朝のメモ"),
        withNote(FORM_B, "夜のメモ"),
      ]);
      expect(labels[0]).toContain("本文の後にテキスト（朝のメモ）");
      expect(labels[1]).toContain("本文の後にテキスト（夜のメモ）");
    });

    it("treats Bookmark forms that differ only by paused content as the same result", async () => {
      const labels = await expectBothSelectable([
        FORM,
        {
          ...SECOND,
          content: { imageSource: "main-image" },
        },
      ]);
      for (const label of labels) {
        expect(label).not.toContain("先頭画像");
        expect(label).toContain("同じ設定のフォームと保存結果は同じです");
      }
    });
  });
});
