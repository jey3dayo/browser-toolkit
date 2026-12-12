import { Result } from "@praha/byethrow";
import { act } from "react";
import { describe, expect, it, vi } from "vitest";
import type { NotionFocusRequest } from "@/popup/panes";
import { NotionOptionsPane } from "@/popup/panes/notion/NotionOptionsPane";
import type { PopupRuntime } from "@/popup/runtime";
import type { NotionError, NotionForm } from "@/schemas/notion";
import { flush } from "../helpers/async";
import {
  click,
  DELETE_ARTICLES,
  deferred,
  dom,
  EDIT_ARTICLES,
  edit,
  FORM,
  FORM_A,
  getButton,
  heading,
  navigate,
  notify,
  RETURN_TO_TOKEN_SETTINGS,
  registerNotionPaneFixture,
  replaceToken,
  root,
  SECOND_FORM,
  schema,
  testRuntime,
} from "./notion_pane_fixture";

type Guard = { current: ((proceed: () => void) => void) | null };

const CLIP_ARTICLES = /^「記事一覧 · .*」でクリップ$/u;
const DELETE_OTHER = /^「別の保存先 · .*」を削除$/u;
const EDIT_OTHER = /^「別の保存先 · .*」を編集$/u;
const DELETE_ERROR = "Notion に接続できませんでした。";
const MISSING_NOTICE =
  "編集するフォームが見つかりません。削除された可能性があります。";
const SAVED_NOTICE =
  "保存しました。元の記事のタブに戻って、ポップアップを開き直してください。";
const TOKEN_TOGGLE = "連携トークンの設定";
const TOKEN_INPUT = '[data-testid="notion-token"]';
const FORMS_SECTION = '[data-testid="notion-forms"]';
const UNKNOWN_FORM: NotionFocusRequest = {
  formId: "0d4b7a55-7a1e-4f0c-9d0b-3f1f5f6f7a10",
  target: "notion-edit-form",
};
const formsRequest = (): NotionFocusRequest => ({ target: "notion-forms" });
const NETWORK_ERROR: NotionError = { kind: "network" };

async function renderPane(
  runtime: PopupRuntime,
  focusRequest: NotionFocusRequest | null = null,
  navigationGuard: Guard = { current: null }
): Promise<Guard> {
  await act(async () => {
    root.render(
      <NotionOptionsPane
        focusRequest={focusRequest}
        navigationGuard={navigationGuard}
        navigate={navigate}
        notify={notify}
        runtime={runtime}
      />
    );
    await flush(dom.window);
  });
  return navigationGuard;
}

type Deletion = Result.Result<NotionForm[], NotionError>;

function runtimeWithDeletion(
  deletion: () => Deletion | Promise<Deletion>,
  forms = [FORM]
): ReturnType<typeof testRuntime> {
  const context: ReturnType<typeof testRuntime> = testRuntime({
    forms,
    respond: async (request) => {
      if (request.action === "notionMutateForm") {
        const outcome = await deletion();
        if (Result.isSuccess(outcome)) {
          await context.runtime.storageLocalSet({
            notionForms: outcome.value,
          });
        }
        return outcome;
      }
      return request.action === "notionGetDatabaseSchema"
        ? Result.succeed(schema(request.dataSourceId))
        : Result.fail({ kind: "invalid-request" });
    },
  });
  return context;
}

function deletions(requests: ReturnType<typeof testRuntime>["requests"]) {
  return requests.mock.calls.flatMap(([request]) =>
    request.action === "notionMutateForm" &&
    request.mutation.operation === "delete"
      ? [request.mutation.formId]
      : []
  );
}

const document = () => dom.window.document;
const bodyText = () => document().body.textContent ?? "";
const active = () => document().activeElement;
const hasButton = (label: string | RegExp) => {
  try {
    getButton(label);
    return true;
  } catch {
    return false;
  }
};
const confirmationOpen = () => hasButton("削除");
const tokenInput = () => document().querySelector(TOKEN_INPUT);
const formsSection = () => document().querySelector(FORMS_SECTION);
const toggleExpanded = () =>
  getButton(TOKEN_TOGGLE).getAttribute("aria-expanded");

async function startEditingTitle() {
  await click(EDIT_ARTICLES);
  await click("「Title」の値の編集");
  await edit("取得できない場合のタイトル", "書き換えた初期値");
}

describe("Notion Options pane state: deletion flow", () => {
  registerNotionPaneFixture();

  it("closes the confirmation on cancel, sends nothing, and returns focus to the form's edit button", async () => {
    const { requests, runtime } = runtimeWithDeletion(() => Result.succeed([]));
    await renderPane(runtime);
    await click(DELETE_ARTICLES);
    expect(confirmationOpen()).toBe(true);
    expect(active()).toBe(getButton("キャンセル"));

    await click("キャンセル");

    expect(confirmationOpen()).toBe(false);
    expect(active()).toBe(getButton(EDIT_ARTICLES));
    expect(deletions(requests)).toEqual([]);
  });

  it("keeps the confirmation with the error and re-enables its buttons when deletion fails", async () => {
    const { requests, runtime } = runtimeWithDeletion(() =>
      Result.fail(NETWORK_ERROR)
    );
    await renderPane(runtime);
    await click(DELETE_ARTICLES);

    await click("削除");

    expect(deletions(requests)).toEqual([FORM_A]);
    expect(bodyText()).toContain(DELETE_ERROR);
    expect(getButton("削除").disabled).toBe(false);
    expect(getButton("キャンセル").disabled).toBe(false);
  });

  it("clears the error when the failed confirmation is cancelled, so reopening starts clean", async () => {
    const { runtime } = runtimeWithDeletion(() => Result.fail(NETWORK_ERROR));
    await renderPane(runtime);
    await click(DELETE_ARTICLES);
    await click("削除");
    expect(bodyText()).toContain(DELETE_ERROR);

    await click("キャンセル");
    expect(confirmationOpen()).toBe(false);
    expect(active()).toBe(getButton(EDIT_ARTICLES));
    await click(DELETE_ARTICLES);

    expect(confirmationOpen()).toBe(true);
    expect(bodyText()).not.toContain(DELETE_ERROR);
  });

  it("clears the error at the start of a retry and removes the form once it succeeds", async () => {
    const retry = deferred<Deletion>();
    let attempts = 0;
    const { requests, runtime } = runtimeWithDeletion(() => {
      attempts += 1;
      return attempts === 1 ? Result.fail(NETWORK_ERROR) : retry.promise;
    });
    await renderPane(runtime);
    await click(DELETE_ARTICLES);
    await click("削除");
    expect(bodyText()).toContain(DELETE_ERROR);

    await click("削除");
    expect(bodyText()).not.toContain(DELETE_ERROR);
    await act(async () => {
      retry.complete(Result.succeed([]));
      await flush(dom.window);
    });

    expect(deletions(requests)).toEqual([FORM_A, FORM_A]);
    expect(confirmationOpen()).toBe(false);
    expect(hasButton(EDIT_ARTICLES)).toBe(false);
  });

  it("locks both buttons and sends one request while in flight, then focuses the form that took its place", async () => {
    const pending = deferred<Deletion>();
    const { requests, runtime } = runtimeWithDeletion(
      () => pending.promise,
      [FORM, SECOND_FORM]
    );
    await renderPane(runtime);
    await click(DELETE_ARTICLES);

    await click("削除");
    expect(getButton("削除").disabled).toBe(true);
    expect(getButton("キャンセル").disabled).toBe(true);
    expect(deletions(requests)).toEqual([FORM_A]);

    await act(async () => {
      pending.complete(Result.succeed([SECOND_FORM]));
      await flush(dom.window);
    });

    expect(confirmationOpen()).toBe(false);
    expect(hasButton(EDIT_ARTICLES)).toBe(false);
    expect(active()).toBe(getButton(EDIT_OTHER));
  });
});

describe("Notion Options pane state: list notices", () => {
  registerNotionPaneFixture();

  it.each([
    { action: "editing a form", back: "キャンセル", label: EDIT_ARTICLES },
    { action: "clipping a form", back: "一覧に戻る", label: CLIP_ARTICLES },
    { action: "creating a form", back: "キャンセル", label: "フォームを作成" },
  ])(
    "drops the missing-form notice once $action starts and does not bring it back",
    async ({ back, label }) => {
      const { runtime } = testRuntime({ forms: [FORM] });
      await renderPane(runtime, UNKNOWN_FORM);
      expect(bodyText()).toContain(MISSING_NOTICE);

      await click(label);
      await click(back);

      expect(hasButton(EDIT_ARTICLES)).toBe(true);
      expect(bodyText()).not.toContain(MISSING_NOTICE);
    }
  );

  it("replaces the notice when a later focus request lands on the list", async () => {
    const { runtime } = testRuntime({ forms: [FORM] });
    const guard = await renderPane(runtime, UNKNOWN_FORM);
    expect(bodyText()).toContain(MISSING_NOTICE);

    await renderPane(runtime, formsRequest(), guard);

    expect(bodyText()).not.toContain(MISSING_NOTICE);
    expect(active()).toBe(formsSection());
  });

  it("keeps the saved notice after returning from a directly opened editor and drops it when the next action starts", async () => {
    const { runtime } = testRuntime({
      forms: [FORM],
      respond: async (request) => {
        if (request.action === "notionMutateForm") {
          const saved = { ...FORM, revision: FORM.revision + 1 };
          await runtime.storageLocalSet({ notionForms: [saved] });
          return Result.succeed([saved]);
        }
        return request.action === "notionGetDatabaseSchema"
          ? Result.succeed(schema(request.dataSourceId))
          : Result.fail({ kind: "invalid-request" });
      },
    });
    await renderPane(runtime, { formId: FORM_A, target: "notion-edit-form" });

    await click("フォームを保存");
    expect(document().querySelector('[role="status"]')?.textContent).toBe(
      SAVED_NOTICE
    );

    await click("フォームを作成");
    await click("キャンセル");
    expect(bodyText()).not.toContain(SAVED_NOTICE);
  });
});

describe("Notion Options pane state: token panel", () => {
  registerNotionPaneFixture();

  it("starts closed when a token exists and the toggle opens and closes it", async () => {
    const { runtime } = testRuntime({ forms: [FORM] });
    await renderPane(runtime);
    expect(toggleExpanded()).toBe("false");
    expect(tokenInput()).toBeNull();

    await click(TOKEN_TOGGLE);
    expect(toggleExpanded()).toBe("true");
    expect(tokenInput()).not.toBeNull();

    await click(TOKEN_TOGGLE);
    expect(toggleExpanded()).toBe("false");
    expect(tokenInput()).toBeNull();
  });

  it("starts open without a toggle when no token exists, and stays open once one is saved", async () => {
    const { runtime } = testRuntime({ forms: [FORM], token: "" });
    await renderPane(runtime);
    expect(hasButton(TOKEN_TOGGLE)).toBe(false);
    expect(tokenInput()).not.toBeNull();

    await replaceToken(runtime, "ntn_example_for_test");

    expect(toggleExpanded()).toBe("true");
    expect(tokenInput()).not.toBeNull();
  });

  it.each([
    { expanded: "false", open: false },
    { expanded: "true", open: true },
  ])(
    "keeps the panel as the user left it ($expanded) across an edit round trip",
    async ({ expanded, open }) => {
      const { runtime } = testRuntime({ forms: [FORM] });
      await renderPane(runtime);
      if (open) {
        await click(TOKEN_TOGGLE);
      }
      expect(toggleExpanded()).toBe(expanded);

      await click(EDIT_ARTICLES);
      expect(tokenInput()).toBeNull();
      await click("キャンセル");

      expect(toggleExpanded()).toBe(expanded);
      expect(tokenInput() !== null).toBe(open);
    }
  );

  it("opens a closed panel and focuses the token input when the editor sends the user back to token settings", async () => {
    const { runtime } = testRuntime({
      forms: [FORM],
      respond: (request) =>
        request.action === "notionListDatabases"
          ? Result.fail({ kind: "unauthorized" })
          : Result.succeed(schema()),
    });
    await renderPane(runtime, { target: "notion-new-form" });
    await click("既存 DB を接続");
    expect(tokenInput()).toBeNull();

    await click(RETURN_TO_TOKEN_SETTINGS);

    expect(formsSection()).not.toBeNull();
    expect(hasButton("既存 DB を接続")).toBe(false);
    expect(toggleExpanded()).toBe("true");
    expect(active()).toBe(tokenInput());
  });

  it("opens a closed panel and focuses the token input for a token focus request", async () => {
    const { runtime } = testRuntime({ forms: [FORM] });
    const guard = await renderPane(runtime);
    expect(tokenInput()).toBeNull();

    await renderPane(runtime, { target: "notion-token" }, guard);

    expect(toggleExpanded()).toBe("true");
    expect(active()).toBe(tokenInput());
  });
});

describe("Notion Options pane state: repeated focus request", () => {
  registerNotionPaneFixture();

  async function focusElement(element: Element | null) {
    if (!(element instanceof dom.window.HTMLElement)) {
      throw new Error("Missing focusable element");
    }
    await act(async () => {
      element.focus();
      await flush(dom.window);
    });
  }

  it("moves focus back to the forms section when the same target is requested again", async () => {
    const { runtime } = testRuntime({ forms: [FORM] });
    const guard = await renderPane(runtime, formsRequest());
    expect(active()).toBe(formsSection());
    await click(TOKEN_TOGGLE);
    await focusElement(tokenInput());
    expect(active()).toBe(tokenInput());

    await renderPane(runtime, formsRequest(), guard);

    expect(active()).toBe(formsSection());
  });

  it("moves focus back to the token input when the same target is requested again", async () => {
    const { runtime } = testRuntime({ forms: [FORM] });
    const guard = await renderPane(runtime, { target: "notion-token" });
    expect(active()).toBe(tokenInput());
    await focusElement(formsSection());
    expect(active()).toBe(formsSection());

    await renderPane(runtime, { target: "notion-token" }, guard);

    expect(active()).toBe(tokenInput());
  });
});

describe("Notion Options pane state: leaving a dirty editor", () => {
  registerNotionPaneFixture();

  it("releases the navigation guard after the edits are discarded by cancel", async () => {
    const { runtime } = testRuntime({ forms: [FORM] });
    const guard = await renderPane(runtime);
    await startEditingTitle();
    expect(guard.current).not.toBeNull();

    await click("キャンセル");
    await click("変更を破棄して続ける");

    expect(hasButton(EDIT_ARTICLES)).toBe(true);
    expect(guard.current).toBeNull();
  });

  it("allows leaving an untouched clip after discarding form edits to try it", async () => {
    const { runtime } = testRuntime({ forms: [FORM] });
    const guard = await renderPane(runtime);
    await startEditingTitle();

    await click("クリップ画面で試す");
    await click("変更を破棄して続ける");

    expect(heading()).toBe("記事一覧");
    const leave = vi.fn();
    act(() => guard.current?.(leave));
    expect(leave).toHaveBeenCalledOnce();
  });
});

describe("Notion Options pane state: focus request while the pane is busy", () => {
  registerNotionPaneFixture();

  it("replaces a dirty editor with the list without asking, and releases the navigation guard", async () => {
    const { runtime } = testRuntime({ forms: [FORM] });
    const guard = await renderPane(runtime);
    await startEditingTitle();
    expect(guard.current).not.toBeNull();

    await renderPane(runtime, formsRequest(), guard);

    expect(document().querySelector('[role="dialog"]')).toBeNull();
    expect(guard.current).toBeNull();
    expect(hasButton(EDIT_ARTICLES)).toBe(true);
    expect(active()).toBe(formsSection());
  });

  it("replaces a dirty editor with an empty new form and releases the navigation guard", async () => {
    const { runtime } = testRuntime({ forms: [FORM] });
    const guard = await renderPane(runtime);
    await startEditingTitle();

    await renderPane(runtime, { target: "notion-new-form" }, guard);

    expect(document().querySelector('[role="dialog"]')).toBeNull();
    expect(heading()).toBe("新規フォーム");
    expect(guard.current).toBeNull();
  });

  it("restarts the new-form editor for a repeated new-form request", async () => {
    const { runtime } = testRuntime({
      forms: [FORM],
      respond: (request) =>
        request.action === "notionListDatabases"
          ? Result.fail({ kind: "unauthorized" })
          : Result.succeed(schema()),
    });
    const guard = await renderPane(runtime, { target: "notion-new-form" });
    await click("既存 DB を接続");
    expect(hasButton("作成方法に戻る")).toBe(true);

    await renderPane(runtime, { target: "notion-new-form" }, guard);

    expect(hasButton("作成方法に戻る")).toBe(false);
    expect(hasButton("既存 DB を接続")).toBe(true);
  });

  it("closes an open deletion confirmation", async () => {
    const { requests, runtime } = runtimeWithDeletion(() => Result.succeed([]));
    const guard = await renderPane(runtime);
    await click(DELETE_ARTICLES);
    expect(confirmationOpen()).toBe(true);

    await renderPane(runtime, formsRequest(), guard);

    expect(confirmationOpen()).toBe(false);
    expect(active()).toBe(formsSection());
    expect(deletions(requests)).toEqual([]);
  });

  it("drops the pending return focus so the forms section wins over the earlier row", async () => {
    const { runtime } = testRuntime({ forms: [FORM] });
    const guard = await renderPane(runtime);
    await click(EDIT_ARTICLES);
    await click("キャンセル");
    expect(active()).toBe(getButton(EDIT_ARTICLES));
    await click(EDIT_ARTICLES);

    await renderPane(runtime, formsRequest(), guard);

    expect(active()).toBe(formsSection());
  });

  describe("characterized as-is: deleting and deletionError are not reset", () => {
    it("shows the earlier deletion error again when the confirmation is reopened after a focus request", async () => {
      const { requests, runtime } = runtimeWithDeletion(() =>
        Result.fail(NETWORK_ERROR)
      );
      const guard = await renderPane(runtime);
      await click(DELETE_ARTICLES);
      await click("削除");
      expect(bodyText()).toContain(DELETE_ERROR);

      await renderPane(runtime, formsRequest(), guard);
      expect(confirmationOpen()).toBe(false);
      await click(DELETE_ARTICLES);

      expect(deletions(requests)).toEqual([FORM_A]);
      expect(bodyText()).toContain(DELETE_ERROR);
    });

    it("keeps a reopened confirmation locked while the earlier request is still in flight, and the response then closes it without deleting its form", async () => {
      const pending = deferred<Deletion>();
      const { requests, runtime } = runtimeWithDeletion(
        () => pending.promise,
        [FORM, SECOND_FORM]
      );
      const guard = await renderPane(runtime);
      await click(DELETE_ARTICLES);
      await click("削除");

      await renderPane(runtime, formsRequest(), guard);
      expect(confirmationOpen()).toBe(false);
      await click(DELETE_OTHER);
      expect(getButton("削除").disabled).toBe(true);
      expect(getButton("キャンセル").disabled).toBe(true);

      await act(async () => {
        pending.complete(Result.succeed([SECOND_FORM]));
        await flush(dom.window);
      });

      expect(deletions(requests)).toEqual([FORM_A]);
      expect(confirmationOpen()).toBe(false);
      expect(hasButton(EDIT_OTHER)).toBe(true);
    });
  });
});
