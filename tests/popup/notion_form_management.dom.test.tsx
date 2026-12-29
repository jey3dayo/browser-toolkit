import { Result } from "@praha/byethrow";
import { act } from "react";
import { describe, expect, it, vi } from "vite-plus/test";
import type { NotionDatabaseOption, NotionForm } from "@/schemas/notion";
import { flush } from "../helpers/async";

import {
  click,
  clickSave,
  DATABASE,
  DELETE_ARTICLES,
  DELETE_REFERENCE,
  deferred,
  dom,
  edit,
  FORM,
  FORM_A,
  FORM_B,
  getButton,
  getInput,
  heading,
  navigate,
  PAGE,
  pageCreates,
  registerNotionPaneFixture,
  render,
  renderOptions,
  replaceToken,
  SECOND_FORM,
  SOURCE_A,
  SOURCE_B,
  STATUS_COLUMNS,
  STATUS_FORMS,
  schema,
  searchResult,
  storageChangeListeners,
  testRuntime,
} from "./notion_pane_fixture";

registerNotionPaneFixture();

describe.each([
  { label: "popup", renderSurface: render, suffix: "を選択" },
  { label: "Options", renderSurface: renderOptions, suffix: "を削除" },
])("Notion form labels in $label", ({ renderSurface, suffix }) => {
  it.each([
    { blocked: true, separator: "\n", whitespace: "a line break" },
    { blocked: false, separator: "\u3000", whitespace: "a full-width space" },
  ])(
    "compares $whitespace to a regular space by how it displays",
    async ({ blocked, separator }) => {
      const note = { id: "note", name: "備考", type: "rich_text" } as const;
      const { runtime } = testRuntime({
        forms: [separator, " "].map((space, index) => ({
          ...FORM,
          defaults: [
            { propertyId: note.id, type: note.type, value: `優先${space}確認` },
          ],
          id: index === 0 ? FORM_A : FORM_B,
        })),
        respond: () => Result.succeed(schema(SOURCE_A, [note])),
      });
      await renderSurface(runtime);
      const buttons = [
        ...dom.window.document.querySelectorAll("button"),
      ].filter((button) => button.getAttribute("aria-label")?.endsWith(suffix));

      expect(buttons.map(({ disabled }) => disabled)).toEqual([
        blocked,
        blocked,
      ]);
    }
  );
});

describe("Notion Options management", () => {
  it("blocks deletion of indistinguishable unresolved destinations, including an open confirmation", async () => {
    const otherDatabase = "00000000-0000-4000-8000-000000000144";
    const second = { ...SECOND_FORM, databaseId: otherDatabase };
    const onlineOptions = [
      { databaseId: DATABASE, dataSourceId: SOURCE_A, label: "記事一覧" },
      { databaseId: otherDatabase, dataSourceId: SOURCE_B, label: "研究資料" },
    ];
    let options: NotionDatabaseOption[] = [];
    const { runtime, requests } = testRuntime({
      forms: [FORM, second],
      resolveDestinations: () => options,
      respond: () => Result.succeed([second]),
    });
    const deletions = () =>
      requests.mock.calls.flatMap(([request]) =>
        request.action === "notionMutateForm" &&
        request.mutation.operation === "delete"
          ? [request.mutation]
          : []
      );
    await renderOptions(runtime);
    const deleteButtons = [
      ...dom.window.document.querySelectorAll("button"),
    ].filter((button) => button.getAttribute("aria-label")?.endsWith("を削除"));
    expect(deleteButtons.map((button) => button.disabled)).toEqual([
      true,
      true,
    ]);
    expect(dom.window.document.body.textContent).toContain(
      "保存先を区別できません"
    );
    options = onlineOptions;
    await click("再取得");
    await click(DELETE_ARTICLES);

    options = [];
    await replaceToken(runtime, "ntn_offline_connection_test");
    expect(getButton("削除").disabled).toBe(true);
    await click("削除");
    expect(deletions()).toEqual([]);

    options = onlineOptions;
    await click("再取得");
    await click("削除");
    expect(deletions()).toEqual([
      { formId: FORM_A, operation: "delete", revision: 1 },
    ]);
  });

  it("follows a changed form order without resolving the destinations again", async () => {
    const resolveDestinations = vi.fn(
      (pairs: { databaseId: string; dataSourceId: string }[]) =>
        pairs.map((pair) => ({
          ...pair,
          label: pair.dataSourceId === SOURCE_B ? "別の保存先" : "記事一覧",
        }))
    );
    const { runtime } = testRuntime({
      forms: [FORM, SECOND_FORM],
      resolveDestinations,
    });
    const rowTitles = () =>
      [...dom.window.document.querySelectorAll(".search-engine-name")].map(
        (title) => title.textContent
      );
    await renderOptions(runtime);
    expect(rowTitles()).toEqual(["記事一覧", "別の保存先"]);
    const resolutions = resolveDestinations.mock.calls.length;

    const titlesWhileUpdating: (string | null)[][] = [];
    const observer = new dom.window.MutationObserver(() => {
      titlesWhileUpdating.push(rowTitles());
    });
    observer.observe(dom.window.document.body, {
      characterData: true,
      childList: true,
      subtree: true,
    });
    await act(async () => {
      await runtime.storageLocalSet({ notionForms: [SECOND_FORM, FORM] });
      for (const listener of storageChangeListeners) {
        listener({ notionForms: { newValue: [SECOND_FORM, FORM] } }, "local");
      }
      await flush(dom.window);
    });
    observer.disconnect();

    expect(rowTitles()).toEqual(["別の保存先", "記事一覧"]);
    expect(titlesWhileUpdating.flat()).not.toContain("読み込み中");
    expect(resolveDestinations).toHaveBeenCalledTimes(resolutions);
  });

  it("shows the selected fixed status before confirming deletion of only that form", async () => {
    const { runtime, requests } = testRuntime({
      forms: STATUS_FORMS,
      respond: (request) =>
        request.action === "notionGetDatabaseSchema"
          ? Result.succeed(schema(SOURCE_A, STATUS_COLUMNS))
          : Result.succeed([STATUS_FORMS[0]]),
    });
    await renderOptions(runtime);
    expect(dom.window.document.body.textContent).toContain("状態 = 未読");
    expect(dom.window.document.body.textContent).toContain("状態 = 資料");
    await click(DELETE_REFERENCE);
    const confirmation = [...dom.window.document.querySelectorAll("p")].find(
      (element) => element.textContent?.endsWith("を削除しますか？")
    );
    expect(confirmation?.textContent).toContain("状態 = 資料");
    expect(confirmation?.textContent).not.toContain("状態 = 未読");
    await click("削除");
    expect(requests.mock.calls.map(([request]) => request)).toContainEqual(
      expect.objectContaining({
        action: "notionMutateForm",
        mutation: { formId: FORM_B, operation: "delete", revision: 1 },
      })
    );
  });

  it.each([
    { blocked: false, label: "研究資料" },
    { blocked: true, label: "記事一覧" },
  ])(
    "waits for destination names after form creation (blocked: $blocked)",
    async ({ blocked, label }) => {
      const existing = {
        databaseId: DATABASE,
        dataSourceId: SOURCE_A,
        label: "記事一覧",
      };
      const candidate = {
        databaseId: "00000000-0000-4000-8000-000000000144",
        dataSourceId: SOURCE_B,
        label: "研究資料",
      };
      const pending = deferred<NotionDatabaseOption[]>();
      const sameSettingsAsNewForm: NotionForm = {
        ...FORM,
        clipAction: "webpage-content",
        content: { imageSource: "main-image" },
        coverSource: "main-image",
      };
      const { runtime } = testRuntime({
        forms: [sameSettingsAsNewForm],
        resolveDestinations: (pairs) =>
          pairs.length > 1
            ? pending.promise
            : [pairs[0]?.databaseId === DATABASE ? existing : candidate],
        respond: async (request) => {
          switch (request.action) {
            case "notionListDatabases":
              return searchResult([candidate]);
            case "notionGetDatabaseSchema":
              return Result.succeed({
                ...schema(request.dataSourceId),
                databaseId: request.databaseId,
              });
            case "notionMutateForm": {
              if (request.mutation.operation !== "create") {
                return Result.fail({ kind: "invalid-request" });
              }
              const forms = [
                sameSettingsAsNewForm,
                { ...request.mutation.form, revision: 1 },
              ];
              await runtime.storageLocalSet({ notionForms: forms });
              return Result.succeed(forms);
            }
            default:
              return Result.fail({ kind: "invalid-request" });
          }
        },
      });
      await renderOptions(runtime);
      await click("フォームを作成");
      await act(async () => {
        dom.window.document
          .querySelector<HTMLElement>('[role="option"]')
          ?.click();
        await flush(dom.window);
      });
      await click("フォームを保存");

      expect(getButton("このフォームでクリップ").disabled).toBe(true);
      expect(dom.window.document.body.textContent).not.toContain(
        "再取得してから削除してください"
      );
      expect(
        dom.window.document.querySelector('[role="status"]')?.textContent
      ).toBe("保存先を確認中");

      await act(async () => {
        pending.complete([existing, { ...candidate, label }]);
        await flush(dom.window);
      });
      expect(getButton("このフォームでクリップ").disabled).toBe(blocked);
      const retryMessage = "フォーム一覧で保存先を再取得してください";
      const completion = dom.window.document.body.textContent ?? "";
      expect(completion.includes(retryMessage)).toBe(blocked);
      expect(completion).not.toContain("保存先を確認中");
      expect(completion).not.toContain("再取得してから削除してください");
    }
  );

  it("starts a clip on the same pane after creating a form and sends only on clip save", async () => {
    const { runtime, requests } = testRuntime({
      forms: [],
      getActive: async () => Result.fail("tab unavailable"),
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
    expect(dom.window.document.body.textContent).toContain(
      "フォームは、保存先のデータベースと、各列に入れる値の組み合わせです。"
    );
    await click("最初のフォームを作成");
    expect(dom.window.document.activeElement?.textContent).toBe("新規フォーム");
    const option =
      dom.window.document.querySelector<HTMLElement>('[role="option"]');
    expect(option?.textContent).toBe("記事一覧");
    await act(async () => {
      option?.click();
      await flush(dom.window);
    });
    expect(dom.window.document.body.textContent).toContain(
      "URL 列を割り当てると検出が有効になります。"
    );
    await click("フォームを保存");
    expect(pageCreates(requests)).toHaveLength(0);
    expect(dom.window.document.body.textContent).toContain(
      "保存前にタイトルと URL を確認してください。"
    );
    await click("このフォームでクリップ");
    expect(heading()).toBe("記事一覧");
    expect(dom.window.document.body.textContent).toContain(
      "タイトルと URL は手入力できます。"
    );
    expect(pageCreates(requests)).toHaveLength(0);

    await click("今回は「リンクのみ」に切り替える");
    await edit("Title", "手入力の記事");
    await edit("タイトルのリンク", "https://example.test/manual");
    await click("一覧に戻る");
    await click("操作を取り消す");
    expect(getInput("Title").value).toBe("手入力の記事");
    await clickSave();
    expect(pageCreates(requests)).toMatchObject([
      { title: "手入力の記事", url: "https://example.test/manual" },
    ]);
    expect(navigate).not.toHaveBeenCalled();
  });
});
