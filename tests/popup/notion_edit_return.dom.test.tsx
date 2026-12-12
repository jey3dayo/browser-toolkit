import { Result } from "@praha/byethrow";
import { act } from "react";
import { describe, expect, it, vi } from "vitest";
import type { NotionFocusRequest } from "@/popup/panes";
import { NotionOptionsPane } from "@/popup/panes/notion/NotionOptionsPane";
import type { PopupRuntime } from "@/popup/runtime";
import type { NotionForm } from "@/schemas/notion";
import { flush } from "../helpers/async";
import {
  click,
  DATABASE,
  deferred,
  dom,
  EDIT_ARTICLES,
  edit,
  FORM,
  FORM_A,
  FORM_C,
  getButton,
  getInput,
  heading,
  INITIAL_TAB,
  navigate,
  notify,
  registerNotionPaneFixture,
  renderDirect,
  renderOptions,
  root,
  SOURCE_A,
  saveButton,
  schema,
  searchResult,
  storageChangeListeners,
  testRuntime,
} from "./notion_pane_fixture";

const CLIP_ARTICLES = /^「記事一覧 · .*」でクリップ$/u;
const EDIT_THIS_FORM = "このフォームを編集";
const TRY_CLIP = "クリップ画面で試す";
const SAVED_NOTICE =
  "保存しました。元の記事のタブに戻って、ポップアップを開き直してください。";
const TARGET_LOST =
  "フォームを編集しているあいだに、対象のページが閉じられたか、別のページに変わりました。対象を選び直してください。";
const OTHER_TAB = {
  id: 2,
  title: "別の記事",
  url: "https://example.test/other",
};

function optionsRuntime(
  getTab: PopupRuntime["getTab"],
  readSchema: () => unknown = () => Result.succeed(schema()),
  page: Pick<
    Parameters<typeof testRuntime>[0] & {},
    "forms" | "readArticle"
  > = {}
) {
  const context = testRuntime({
    forms: [FORM],
    ...page,
    getRecent: async () => Result.succeed(INITIAL_TAB),
    getTab,
    respond: async (request) => {
      switch (request.action) {
        case "notionListDatabases":
          return searchResult([
            { databaseId: DATABASE, dataSourceId: SOURCE_A, label: "記事一覧" },
          ]);
        case "notionGetDatabaseSchema":
          return readSchema();
        case "notionMutateForm": {
          if (request.mutation.operation !== "update") {
            return Result.fail({ kind: "invalid-request" });
          }
          const saved: NotionForm = {
            ...request.mutation.form,
            revision: request.mutation.form.revision + 1,
          };
          await context.runtime.storageLocalSet({ notionForms: [saved] });
          return Result.succeed([saved]);
        }
        default:
          return Result.fail({ kind: "invalid-request" });
      }
    },
  });
  return context;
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

const bodyText = () => dom.window.document.body.textContent ?? "";
const hasButton = (label: string) =>
  [...dom.window.document.querySelectorAll("button")].some(
    (button) =>
      (button.getAttribute("aria-label") ?? button.textContent?.trim()) ===
      label
  );
const hasTitleInput = () =>
  [...dom.window.document.querySelectorAll("label")].some(
    (label) => label.textContent?.trim() === "Title"
  );
const editorHeading = () =>
  dom.window.document.querySelector("h2, h3")?.textContent;

describe("Notion edit round trip (M7)", () => {
  registerNotionPaneFixture();

  describe("from the popup clip screen", () => {
    it("opens the form editor on Options from the gear beside the switch button", async () => {
      const { runtime } = testRuntime({ forms: [FORM] });
      await renderDirect(runtime);
      const gear = getButton(EDIT_THIS_FORM);
      expect(gear.previousElementSibling).toBe(getButton("保存先を切り替え"));

      await click(EDIT_THIS_FORM);

      expect(navigate).toHaveBeenCalledWith("pane-notion", {
        focus: "notion-edit-form",
        formId: FORM_A,
        surface: "options",
      });
    });

    it("asks before discarding an edited draft", async () => {
      const { runtime } = testRuntime({ forms: [FORM] });
      await renderDirect(runtime);
      await edit("Title", "書きかけ");

      await click(EDIT_THIS_FORM);
      expect(navigate).not.toHaveBeenCalled();
      await click("変更を破棄して続ける");

      expect(navigate).toHaveBeenCalledWith("pane-notion", {
        focus: "notion-edit-form",
        formId: FORM_A,
        surface: "options",
      });
    });
  });

  describe("opened directly by the Options hash", () => {
    const request: NotionFocusRequest = {
      formId: FORM_A,
      target: "notion-edit-form",
    };

    it("returns to the form's row without a notice when cancelled", async () => {
      const { runtime } = optionsRuntime(async () => Result.succeed(null));
      await renderOptionsWith(runtime, request);
      expect(editorHeading()).toBe("フォームを編集");

      await click("キャンセル");

      expect(dom.window.document.activeElement).toBe(getButton(EDIT_ARTICLES));
      expect(bodyText()).not.toContain(SAVED_NOTICE);
    });

    it("returns to the form's row and tells how to resume the clip when saved", async () => {
      const { runtime } = optionsRuntime(async () => Result.succeed(null));
      await renderOptionsWith(runtime, request);

      await click("フォームを保存");

      expect(dom.window.document.activeElement).toBe(getButton(EDIT_ARTICLES));
      expect(
        dom.window.document.querySelector('[role="status"]')?.textContent
      ).toBe(SAVED_NOTICE);
      expect(runtime.getTab).not.toHaveBeenCalled();
    });

    it("drops the notice once another form action starts", async () => {
      const { runtime } = optionsRuntime(async () => Result.succeed(null));
      await renderOptionsWith(runtime, request);
      await click("フォームを保存");

      await click(EDIT_ARTICLES);
      await click("キャンセル");

      expect(bodyText()).not.toContain(SAVED_NOTICE);
    });

    it.each([
      { formId: FORM_C, name: "an unknown form" },
      { formId: undefined, name: "an invalid id" },
    ])("shows the list with the reason for $name", async ({ formId }) => {
      const { runtime } = optionsRuntime(async () => Result.succeed(null));
      await renderOptionsWith(runtime, {
        formId,
        target: "notion-edit-form",
      });

      expect(editorHeading()).toBe("フォーム");
      expect(bodyText()).toContain(
        "編集するフォームが見つかりません。削除された可能性があります。"
      );
      expect(dom.window.document.activeElement).toBe(
        dom.window.document.querySelector('[data-testid="notion-forms"]')
      );
    });

    it("tries the saved form on the clip screen and comes back to the list", async () => {
      const { runtime, requests } = optionsRuntime(async () =>
        Result.succeed(null)
      );
      await renderOptionsWith(runtime, request);

      expect(bodyText()).toContain("最後に表示した Web タブ");
      await click(TRY_CLIP);
      expect(heading()).toBe("記事一覧");
      expect(getInput("Title").value).toBe(INITIAL_TAB.title);
      expect(bodyText()).toContain(
        `「${INITIAL_TAB.title}」（${INITIAL_TAB.url}）`
      );
      expect(
        requests.mock.calls.some(
          ([message]) => message.action === "notionCreatePage"
        )
      ).toBe(false);
      expect(runtime.getRecentWebTab).toHaveBeenCalledTimes(1);

      await click("一覧に戻る");
      expect(dom.window.document.activeElement).toBe(getButton(EDIT_ARTICLES));
    });

    it.each(["initial load", "refresh"])(
      "opens the clip trial while the editor's schema is pending during %s",
      async (phase) => {
        const pending = deferred<unknown>();
        const readSchema = vi.fn<() => unknown>(() => Result.succeed(schema()));
        const { runtime } = optionsRuntime(
          async () => Result.succeed(null),
          readSchema
        );
        if (phase === "initial load") {
          readSchema.mockReturnValueOnce(pending.promise);
        }
        await renderOptionsWith(runtime, request);
        if (phase === "refresh") {
          await click("保存先を変更");
          readSchema.mockReturnValueOnce(pending.promise);
          await click("再取得");
        }
        expect(getButton("フォームを保存").disabled).toBe(true);

        await click(TRY_CLIP);

        expect(getInput("Title").value).toBe(INITIAL_TAB.title);
      }
    );
  });

  describe("from the Options list", () => {
    it("offers the clip trial and asks before discarding unsaved changes", async () => {
      const { runtime } = optionsRuntime(async () => Result.succeed(null));
      await renderOptions(runtime);
      await click(EDIT_ARTICLES);
      await click("「Title」の値の編集");
      await edit("取得できない場合のタイトル", "書き換えた初期値");

      await click(TRY_CLIP);
      expect(editorHeading()).toBe("フォームを編集");
      await click("変更を破棄して続ける");

      expect(heading()).toBe("記事一覧");
      expect(saveButton().textContent).toBe("保存");
    });

    it("returns to the list when cancelled", async () => {
      const { runtime } = optionsRuntime(async () => Result.succeed(null));
      await renderOptions(runtime);
      await click(EDIT_ARTICLES);

      await click("キャンセル");

      expect(dom.window.document.activeElement).toBe(getButton(EDIT_ARTICLES));
      expect(bodyText()).not.toContain(SAVED_NOTICE);
    });
  });

  describe("from the Options clip screen", () => {
    async function openEditorFromClip(
      getTab: PopupRuntime["getTab"],
      readSchema?: () => unknown
    ) {
      const context = optionsRuntime(getTab, readSchema);
      await renderOptions(context.runtime);
      await click(CLIP_ARTICLES);
      expect(getInput("Title").value).toBe(INITIAL_TAB.title);
      await click(EDIT_THIS_FORM);
      expect(editorHeading()).toBe("フォームを編集");
      return context;
    }

    it("does not offer the clip trial, because cancel already returns to the clip", async () => {
      await openEditorFromClip(async () => Result.succeed(INITIAL_TAB));
      expect(hasButton(TRY_CLIP)).toBe(false);
    });

    it.each([
      { action: "キャンセル", name: "cancel" },
      { action: "フォームを保存", name: "save" },
    ])("re-reads the same tab after $name", async ({ action }) => {
      const { runtime } = await openEditorFromClip(async () =>
        Result.succeed({ ...INITIAL_TAB, title: "読み直した記事" })
      );
      runtime.getRecentWebTab.mockResolvedValue(Result.succeed(OTHER_TAB));

      await click(action);

      expect(heading()).toBe("記事一覧");
      expect(runtime.getTab).toHaveBeenCalledWith(INITIAL_TAB.id);
      expect(runtime.getRecentWebTab).toHaveBeenCalledTimes(1);
      expect(getInput("Title").value).toBe("読み直した記事");
      expect(getInput("タイトルのリンク").value).toBe(INITIAL_TAB.url);
      expect(dom.window.document.activeElement?.textContent).toBe("記事一覧");
    });

    it("rebuilds the clip from the form without carrying the draft over", async () => {
      const context = optionsRuntime(async () => Result.succeed(INITIAL_TAB));
      await renderOptions(context.runtime);
      await click(CLIP_ARTICLES);
      await edit("Title", "書きかけ");

      await click(EDIT_THIS_FORM);
      expect(hasTitleInput()).toBe(true);
      await click("変更を破棄して続ける");
      await click("キャンセル");

      expect(getInput("Title").value).toBe(INITIAL_TAB.title);
    });

    it.each([
      {
        getTab: async () =>
          Result.succeed({ ...INITIAL_TAB, url: OTHER_TAB.url }),
        name: "navigated to another page",
      },
      {
        getTab: async () => Result.fail("No tab with id: 1"),
        name: "was closed",
      },
      {
        getTab: async () =>
          Result.succeed({ ...INITIAL_TAB, pendingUrl: OTHER_TAB.url }),
        name: "is navigating away",
      },
    ] satisfies { getTab: PopupRuntime["getTab"]; name: string }[])(
      "withholds the inputs when the remembered tab $name",
      async ({ getTab }) => {
        const { runtime } = await openEditorFromClip(getTab);
        runtime.getRecentWebTab.mockResolvedValue(Result.succeed(OTHER_TAB));

        await click("キャンセル");

        expect(heading()).toBe("記事一覧");
        expect(
          dom.window.document.querySelector('[role="alert"]')?.textContent
        ).toBe(TARGET_LOST);
        expect(hasTitleInput()).toBe(false);
        expect(
          dom.window.document.querySelector("button.notion-save-button")
        ).toBeNull();
        expect(bodyText()).not.toContain("内容");
        expect(hasButton(EDIT_THIS_FORM)).toBe(false);
        expect(runtime.getRecentWebTab).toHaveBeenCalledTimes(1);
        expect(
          [...dom.window.document.querySelectorAll("button")].map(
            (button) => button.textContent
          )
        ).toEqual(["対象を選び直す", "一覧に戻る"]);
      }
    );

    it("reads the recent web tab only after the user picks the target again", async () => {
      const { runtime } = await openEditorFromClip(async () =>
        Result.fail("No tab with id: 1")
      );
      runtime.getRecentWebTab.mockResolvedValue(Result.succeed(OTHER_TAB));
      await click("キャンセル");

      await click("対象を選び直す");

      expect(getInput("Title").value).toBe(OTHER_TAB.title);
      expect(getInput("タイトルのリンク").value).toBe(OTHER_TAB.url);
      expect(dom.window.document.activeElement?.textContent).toBe("記事一覧");
      expect(hasButton(EDIT_THIS_FORM)).toBe(true);
    });

    it("falls back to manual input when no web tab can be read after picking again", async () => {
      const { runtime } = await openEditorFromClip(async () =>
        Result.fail("No tab with id: 1")
      );
      runtime.getRecentWebTab.mockResolvedValue(Result.succeed(null));
      await click("キャンセル");

      await click("対象を選び直す");

      expect(hasTitleInput()).toBe(true);
      expect(bodyText()).toContain("タイトルと URL は手入力できます。");
    });

    it("remembers the newly picked tab for the next round trip", async () => {
      const getTab = vi
        .fn<PopupRuntime["getTab"]>()
        .mockResolvedValueOnce(Result.fail("No tab with id: 1"))
        .mockResolvedValue(Result.succeed(OTHER_TAB));
      const { runtime } = await openEditorFromClip(getTab);
      runtime.getRecentWebTab.mockResolvedValue(Result.succeed(OTHER_TAB));
      await click("キャンセル");
      await click("対象を選び直す");

      await click(EDIT_THIS_FORM);
      await click("キャンセル");

      expect(runtime.getTab).toHaveBeenLastCalledWith(OTHER_TAB.id);
      expect(getInput("タイトルのリンク").value).toBe(OTHER_TAB.url);
    });

    it("offers only picking again or the list while the returning clip is read", async () => {
      const reading = deferred<Awaited<ReturnType<PopupRuntime["getTab"]>>>();
      await openEditorFromClip(() => reading.promise);

      await click("キャンセル");
      expect(
        [...dom.window.document.querySelectorAll("button")].map(
          (button) => button.textContent
        )
      ).toEqual(["対象を選び直す", "一覧に戻る"]);
      expect(dom.window.document.querySelector('[role="alert"]')).toBeNull();

      await act(async () => {
        reading.complete(Result.succeed(INITIAL_TAB));
        await flush(dom.window);
      });
      expect(getButton(EDIT_THIS_FORM).disabled).toBe(false);
      expect(hasButton("対象を選び直す")).toBe(false);
    });

    it("reads the recent web tab when the user picks again while the returning clip is read", async () => {
      const reading = deferred<Awaited<ReturnType<PopupRuntime["getTab"]>>>();
      const { runtime } = await openEditorFromClip(() => reading.promise);
      runtime.getRecentWebTab.mockResolvedValue(Result.succeed(OTHER_TAB));
      await click("キャンセル");

      await click("対象を選び直す");
      await act(async () => {
        reading.complete(Result.succeed(INITIAL_TAB));
        await flush(dom.window);
      });

      expect(getInput("タイトルのリンク").value).toBe(OTHER_TAB.url);
    });

    it("keeps the gear disabled while a newly opened clip is read", async () => {
      const reading =
        deferred<Awaited<ReturnType<PopupRuntime["getRecentWebTab"]>>>();
      const { runtime } = optionsRuntime(async () =>
        Result.succeed(INITIAL_TAB)
      );
      runtime.getRecentWebTab.mockReturnValue(reading.promise);
      await renderOptions(runtime);

      await click(CLIP_ARTICLES);
      expect(getButton(EDIT_THIS_FORM).disabled).toBe(true);
      expect(hasButton("対象を選び直す")).toBe(false);

      await act(async () => {
        reading.complete(Result.succeed(INITIAL_TAB));
        await flush(dom.window);
      });
      expect(getButton(EDIT_THIS_FORM).disabled).toBe(false);
    });

    describe("when a newly opened clip fails to load after reading its tab", () => {
      const network = () => Result.fail({ kind: "network" });
      async function openFailedClip(getTab: PopupRuntime["getTab"]) {
        const readSchema = vi.fn<() => unknown>(() => Result.succeed(schema()));
        const { runtime } = optionsRuntime(getTab, readSchema);
        await renderOptions(runtime);
        readSchema.mockImplementationOnce(network);
        await click(CLIP_ARTICLES);
        expect(hasButton("再試行")).toBe(true);
        runtime.getRecentWebTab.mockResolvedValue(Result.succeed(OTHER_TAB));
        return { readSchema, runtime };
      }

      it("retries against the tab it read, not the recent one", async () => {
        const { runtime } = await openFailedClip(async () =>
          Result.succeed(INITIAL_TAB)
        );

        await click("再試行");

        expect(getInput("タイトルのリンク").value).toBe(INITIAL_TAB.url);
        expect(runtime.getTab).toHaveBeenCalledWith(INITIAL_TAB.id);
        expect(runtime.getRecentWebTab).toHaveBeenCalledTimes(1);
      });

      it("keeps holding the tab across repeated failures", async () => {
        const { readSchema, runtime } = await openFailedClip(async () =>
          Result.succeed(INITIAL_TAB)
        );
        readSchema.mockImplementationOnce(network);
        await click("再試行");

        await click("再試行");

        expect(getInput("タイトルのリンク").value).toBe(INITIAL_TAB.url);
        expect(runtime.getRecentWebTab).toHaveBeenCalledTimes(1);
      });

      it("withholds the inputs when that tab changed before the retry, until the user picks again", async () => {
        const { runtime } = await openFailedClip(async () =>
          Result.succeed({ ...INITIAL_TAB, url: "https://example.test/moved" })
        );

        await click("再試行");

        expect(hasTitleInput()).toBe(false);
        expect(bodyText()).toContain(
          "読み込み中に対象タブのページが変わりました。対象を選び直してください。"
        );
        expect(runtime.getRecentWebTab).toHaveBeenCalledTimes(1);

        await click("対象を選び直す");
        expect(getInput("タイトルのリンク").value).toBe(OTHER_TAB.url);
      });

      it("carries the tab it read into an edit opened from the failed state", async () => {
        const { runtime } = await openFailedClip(async () =>
          Result.succeed(INITIAL_TAB)
        );

        await click(EDIT_THIS_FORM);
        await click("キャンセル");

        expect(getInput("タイトルのリンク").value).toBe(INITIAL_TAB.url);
        expect(runtime.getRecentWebTab).toHaveBeenCalledTimes(1);
      });

      it("withholds the inputs when that tab changed during the edit", async () => {
        const { runtime } = await openFailedClip(async () =>
          Result.succeed({ ...INITIAL_TAB, url: "https://example.test/moved" })
        );

        await click(EDIT_THIS_FORM);
        await click("キャンセル");

        expect(
          dom.window.document.querySelector('[role="alert"]')?.textContent
        ).toBe(TARGET_LOST);
        expect(hasTitleInput()).toBe(false);
        expect(runtime.getRecentWebTab).toHaveBeenCalledTimes(1);
      });
    });

    describe("when the returning clip fails to load", () => {
      const network = () => Result.fail({ kind: "network" });
      async function returnToFailedClip(getTab: PopupRuntime["getTab"]) {
        const readSchema = vi.fn<() => unknown>(() => Result.succeed(schema()));
        const { runtime } = await openEditorFromClip(getTab, readSchema);
        runtime.getRecentWebTab.mockResolvedValue(Result.succeed(OTHER_TAB));
        readSchema.mockImplementationOnce(network);
        await click("キャンセル");
        expect(hasTitleInput()).toBe(false);
        expect(hasButton("再試行")).toBe(true);
        return { readSchema, runtime };
      }

      it("retries against the remembered tab, not the recent one", async () => {
        const { runtime } = await returnToFailedClip(async () =>
          Result.succeed(INITIAL_TAB)
        );

        await click("再試行");

        expect(getInput("タイトルのリンク").value).toBe(INITIAL_TAB.url);
        expect(runtime.getTab).toHaveBeenCalledTimes(2);
        expect(runtime.getRecentWebTab).toHaveBeenCalledTimes(1);
      });

      it("withholds the inputs when the remembered tab changed before the retry", async () => {
        const getTab = vi
          .fn<PopupRuntime["getTab"]>()
          .mockResolvedValueOnce(Result.succeed(INITIAL_TAB))
          .mockResolvedValue(
            Result.succeed({ ...INITIAL_TAB, url: OTHER_TAB.url })
          );
        const { runtime } = await returnToFailedClip(getTab);

        await click("再試行");

        expect(
          dom.window.document.querySelector('[role="alert"]')?.textContent
        ).toBe(TARGET_LOST);
        expect(hasTitleInput()).toBe(false);
        expect(runtime.getRecentWebTab).toHaveBeenCalledTimes(1);
      });

      it("carries the remembered tab into an edit opened from the failed state", async () => {
        const { runtime } = await returnToFailedClip(async () =>
          Result.succeed(INITIAL_TAB)
        );

        await click(EDIT_THIS_FORM);
        await click("キャンセル");

        expect(getInput("タイトルのリンク").value).toBe(INITIAL_TAB.url);
        expect(runtime.getRecentWebTab).toHaveBeenCalledTimes(1);
      });
    });

    it("releases the remembered tab when the user picks again after the page changed mid-read", async () => {
      const readArticle = vi.fn<PopupRuntime["readNotionArticle"]>(async () =>
        Result.succeed({})
      );
      const { runtime } = optionsRuntime(
        async () => Result.succeed(INITIAL_TAB),
        undefined,
        { forms: [{ ...FORM, coverSource: "main-image" }], readArticle }
      );
      await renderOptions(runtime);
      await click(CLIP_ARTICLES);
      await click(EDIT_THIS_FORM);
      runtime.getRecentWebTab.mockResolvedValue(Result.succeed(OTHER_TAB));
      readArticle.mockResolvedValueOnce(Result.fail("tab-changed"));
      await click("キャンセル");
      expect(hasTitleInput()).toBe(false);

      await click("対象を選び直す");

      expect(getInput("タイトルのリンク").value).toBe(OTHER_TAB.url);
      expect(runtime.getRecentWebTab).toHaveBeenCalledTimes(2);
    });

    it("returns to the list from the withheld state", async () => {
      await openEditorFromClip(async () => Result.fail("No tab with id: 1"));
      await click("キャンセル");

      await click("一覧に戻る");

      expect(dom.window.document.activeElement).toBe(getButton(EDIT_ARTICLES));
    });

    it("keeps the origin when a stale editor is reloaded", async () => {
      const { runtime } = await openEditorFromClip(async () =>
        Result.succeed(INITIAL_TAB)
      );
      const updated: NotionForm = { ...FORM, revision: FORM.revision + 1 };
      await act(async () => {
        await runtime.storageLocalSet({ notionForms: [updated] });
        for (const listener of storageChangeListeners) {
          listener({ notionForms: { newValue: [updated] } }, "local");
        }
        await flush(dom.window);
      });

      await click("フォームを再読み込み");
      await click("キャンセル");

      expect(heading()).toBe("記事一覧");
      expect(getInput("Title").value).toBe(INITIAL_TAB.title);
    });

    it("re-reads without a remembered tab when the clip had no readable target", async () => {
      const getTab = vi.fn<PopupRuntime["getTab"]>(async () =>
        Result.succeed(INITIAL_TAB)
      );
      const context = optionsRuntime(getTab);
      context.runtime.getRecentWebTab.mockResolvedValue(Result.succeed(null));
      await renderOptions(context.runtime);
      await click(CLIP_ARTICLES);
      await click(EDIT_THIS_FORM);

      await click("キャンセル");

      expect(hasTitleInput()).toBe(true);
      expect(context.runtime.getTab).not.toHaveBeenCalled();
      expect(context.runtime.getRecentWebTab).toHaveBeenCalledTimes(2);
    });
  });
});
