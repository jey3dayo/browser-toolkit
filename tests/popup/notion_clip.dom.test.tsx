import { Result } from "@praha/byethrow";
import { act } from "react";
import { describe, expect, it, vi } from "vitest";
import type { NotionArticleMetadata } from "@/popup/notion_article";
import { NotionPane } from "@/popup/panes/NotionPane";
import type { PopupRuntime } from "@/popup/runtime";
import {
  NOTION_PROTOCOL_VERSION,
  type NotionDatabaseOption,
  type NotionDatabaseSchema,
  type NotionError,
  type NotionForm,
  type NotionRequest,
} from "@/schemas/notion";
import { flush } from "../helpers/async";

import {
  CHOOSE_ARTICLES,
  CHOOSE_OTHER,
  CHOOSE_REFERENCE,
  CHOOSE_UNREAD,
  CONNECTION_ID,
  chooseClipAction,
  click,
  clickSave,
  clipActionDescriptionText,
  clipActionGroup,
  coverThumb,
  coverValue,
  DATABASE,
  deferred,
  destinationBlock,
  dom,
  edit,
  editCover,
  FORM,
  FORM_A,
  FORM_B,
  FORM_C,
  fixedStatus,
  focusSearchStandIn,
  getButton,
  getInput,
  heading,
  INITIAL_TAB,
  navigate,
  noop,
  notify,
  PAGE,
  pageCreates,
  pageOverwrites,
  registerNotionPaneFixture,
  reloadedTabs,
  reloadWatch,
  render,
  renderDirect,
  replaceToken,
  root,
  SECOND_FORM,
  SOURCE_A,
  SOURCE_B,
  SOURCE_C,
  STALE_DEFAULTS,
  STATUS_COLUMNS,
  STATUS_FORMS,
  saveButton,
  schema,
  selectedClipAction,
  storageChangeListeners,
  testRuntime,
} from "./notion_pane_fixture";

registerNotionPaneFixture();

const REFERENCE_CHIP = /状態 = 資料/u;

describe("Notion clip pane", () => {
  it("distinguishes colliding fixed values before selection and displays identical save results", async () => {
    const sameUnread = {
      ...STATUS_FORMS[0],
      id: "910dede1-2bba-4e79-8e83-0369f2713545",
    };
    const { runtime, requests } = testRuntime({
      forms: [...STATUS_FORMS, sameUnread],
      respond: (request) =>
        request.action === "notionGetDatabaseSchema"
          ? Result.succeed(schema(SOURCE_A, STATUS_COLUMNS))
          : Result.succeed(PAGE),
    });
    await render(runtime);
    const unread = getButton(CHOOSE_UNREAD).getAttribute("aria-label");
    expect(unread).toContain("同じ設定のフォームと保存結果は同じです");
    expect(
      getButton(CHOOSE_REFERENCE).getAttribute("aria-label")
    ).not.toContain("保存結果は同じ");
    expect(dom.window.document.body.textContent).not.toContain("reference-id");
    await click(CHOOSE_REFERENCE);
    await clickSave();
    expect(pageCreates(requests)).toMatchObject([
      { formId: FORM_B, values: [{ ...fixedStatus, value: "reference-id" }] },
    ]);
  });

  it("keeps draft edits and blocks all submissions while the changed connection cannot resolve the database", async () => {
    const pending = deferred<NotionDatabaseOption[]>();
    const liveOption = {
      databaseId: DATABASE,
      dataSourceId: SOURCE_A,
      label: "記事一覧",
    };
    let lookup: NotionDatabaseOption[] | Promise<NotionDatabaseOption[]> = [
      liveOption,
    ];
    const { runtime, requests } = testRuntime({
      resolveDestinations: () => lookup,
    });
    await render(runtime);
    await click(CHOOSE_ARTICLES);
    await edit("Title", "維持するタイトル");
    lookup = pending.promise;
    await replaceToken(runtime, "ntn_reconnected_for_test");

    async function attemptSubmit() {
      expect(saveButton().getAttribute("aria-disabled")).toBe("true");
      await act(async () => {
        dom.window.document
          .querySelector("form")
          ?.dispatchEvent(
            new dom.window.Event("submit", { bubbles: true, cancelable: true })
          );
        await flush(dom.window);
      });
      expect(pageCreates(requests)).toHaveLength(0);
    }

    await attemptSubmit();
    await act(async () => {
      pending.complete([]);
      await flush(dom.window);
    });
    await attemptSubmit();
    expect(getInput("Title").value).toBe("維持するタイトル");
    expect(getButton("フォームを管理")).toBeDefined();
    lookup = [liveOption];
    await click("再試行");
    await clickSave();
    expect(pageCreates(requests)).toMatchObject([
      { title: "維持するタイトル" },
    ]);
  });

  it("selects once, preloads in parallel, sends edited data only once and opens the confirmed URL on request", async () => {
    const schemaResponse = deferred<unknown>();
    const tabResponse = deferred<Result.Result<typeof INITIAL_TAB, string>>();
    const saveResponse = deferred<unknown>();
    const { runtime, requests } = testRuntime({
      getActive: () => tabResponse.promise,
      respond: (request) =>
        request.action === "notionGetDatabaseSchema"
          ? schemaResponse.promise
          : saveResponse.promise,
    });
    await render(runtime);
    expect(runtime.getActiveTab).not.toHaveBeenCalled();
    expect(requests).not.toHaveBeenCalled();

    await click(CHOOSE_ARTICLES);
    expect(heading()).toBe("記事一覧");
    expect(dom.window.document.activeElement?.tagName).toBe("H2");
    expect(runtime.getActiveTab).toHaveBeenCalledWith();
    expect(requests).toHaveBeenCalledWith({
      action: "notionGetDatabaseSchema",
      databaseId: DATABASE,
      dataSourceId: SOURCE_A,
      version: NOTION_PROTOCOL_VERSION,
    });

    await act(async () => {
      schemaResponse.complete(Result.succeed(schema()));
      tabResponse.complete(Result.succeed(INITIAL_TAB));
      await flush(dom.window);
    });
    expect(getInput("Title").value).toBe(INITIAL_TAB.title);
    expect(getInput("タイトルのリンク").value).toBe(INITIAL_TAB.url);
    await edit("Title", "編集したタイトル");
    await edit("タイトルのリンク", "https://example.test/edited");

    await act(async () => {
      const button = saveButton();
      button.focus();
      button.click();
      button.click();
      await flush(dom.window);
    });
    expect(saveButton().textContent).toBe("保存中");
    expect(saveButton().getAttribute("aria-disabled")).toBe("true");
    expect(getInput("Title").value).toBe("編集したタイトル");
    expect(getButton("保存先を切り替え").disabled).toBe(true);
    expect(
      dom.window.document.querySelector('[role="status"]')?.textContent
    ).toContain("保存中");
    expect(pageCreates(requests)).toEqual([
      {
        action: "notionCreatePage",
        connectionId: CONNECTION_ID,
        formId: FORM_A,
        revision: 1,
        sourceUrl: INITIAL_TAB.url,
        title: "編集したタイトル",
        titlePropertyId: "title",
        url: "https://example.test/edited",
        values: [],
        version: NOTION_PROTOCOL_VERSION,
      },
    ]);
    await act(async () => {
      saveResponse.complete(Result.succeed(PAGE));
      await flush(dom.window);
    });
    expect(heading()).toBe("Notion に保存しました");
    expect(dom.window.document.activeElement?.textContent).toBe(
      "Notion に保存しました"
    );
    expect(dom.window.document.body.textContent).toContain(PAGE.url);
    expect(runtime.openUrl).not.toHaveBeenCalled();
    await click("Notion で開く");
    expect(runtime.openUrl).toHaveBeenCalledWith(PAGE.url);
    expect(dom.window.document.body.textContent).toContain("保存先 記事一覧");
    await click("クリップ画面に戻る");
    expect(heading()).toBe("記事一覧");
    expect(dom.window.document.activeElement?.tagName).toBe("H2");
    expect(getInput("Title").value).toBe(INITIAL_TAB.title);
    await click("保存先を切り替え");
    expect(dom.window.document.activeElement).toBe(getButton(CHOOSE_ARTICLES));
  });

  it("shows every assigned property in full and collapses only unassigned ones behind a toggle", async () => {
    const extra: NotionDatabaseSchema["properties"] = [1, 2, 3, 4, 5].map(
      (index) => ({
        id: `field-${index}`,
        name: `フィールド${index}`,
        type: "rich_text",
      })
    );
    const { runtime } = testRuntime({
      forms: [
        {
          ...FORM,
          defaults: [
            ...FORM.defaults,
            { propertyId: "field-2", type: "rich_text", value: "固定" },
          ],
          fieldSources: [
            { propertyId: "field-1", source: "author", type: "rich_text" },
            { propertyId: "field-3", source: "none", type: "rich_text" },
            { propertyId: "field-4", source: "none", type: "rich_text" },
          ],
        },
      ],
      respond: () => Result.succeed(schema(SOURCE_A, extra)),
    });
    await render(runtime);
    await click(CHOOSE_ARTICLES);
    const fieldLabels = () =>
      [...dom.window.document.querySelectorAll(".notion-fields label")].map(
        (label) => label.textContent?.trim()
      );
    expect(fieldLabels()).toEqual([
      "Title",
      "タイトルのリンク",
      "フィールド1",
      "フィールド2",
      "フィールド3",
      "フィールド4",
    ]);
    await click("さらに1件のフィールド");
    expect(fieldLabels()).toContain("フィールド5");
    await click("フィールドを閉じる");
    expect(fieldLabels()).not.toContain("フィールド5");
  });

  describe("field settings", () => {
    const urlColumns: NotionDatabaseSchema["properties"] = [
      "A",
      "B",
      "C",
      "D",
      "E",
    ].map((name) => ({
      id: `column-${name}`,
      name: `項目${name}`,
      type: "url",
    }));
    const assignedWithoutValue = (name: string) =>
      ({ propertyId: `column-${name}`, source: "none", type: "url" }) as const;
    const extraLabels = () =>
      [...dom.window.document.querySelectorAll(".notion-fields label")]
        .map((label) => label.textContent?.trim())
        .slice(2);
    const runtimeFor = (form: NotionForm) =>
      testRuntime({
        forms: [form],
        respond: (request) =>
          request.action === "notionGetDatabaseSchema"
            ? Result.succeed(schema(request.dataSourceId, urlColumns))
            : Result.succeed(PAGE),
      });

    it("lists assigned columns in the configured order, then the rest in schema order", async () => {
      const { runtime } = runtimeFor({
        ...FORM,
        fieldSettings: [{ propertyId: "column-D" }, { propertyId: "column-B" }],
        fieldSources: ["A", "B", "C", "D"].map(assignedWithoutValue),
      });
      await render(runtime);
      await click(CHOOSE_ARTICLES);
      expect(extraLabels()).toEqual(["項目D", "項目B", "項目A", "項目C"]);
      expect(getButton("さらに1件のフィールド")).toBeDefined();
    });

    it("keeps the schema order when the form has no settings", async () => {
      const { runtime } = runtimeFor({
        ...FORM,
        fieldSources: ["D", "B", "A"].map(assignedWithoutValue),
      });
      await render(runtime);
      await click(CHOOSE_ARTICLES);
      expect(extraLabels()).toEqual(["項目A", "項目B", "項目D"]);
    });

    it("keeps an automatically opened field focused after its error clears", async () => {
      const { runtime } = runtimeFor(FORM);
      await render(runtime);
      await click(CHOOSE_ARTICLES);
      await click("さらに5件のフィールド");
      await edit("項目A", "invalid");
      await click("フィールドを閉じる");
      await clickSave();
      const input = getInput("項目A");

      await edit("項目A", "https://example.test/corrected");

      expect(dom.window.document.activeElement).toBe(input);
      expect(input.value).toBe("https://example.test/corrected");
      await click("フィールドを閉じる");
      expect(extraLabels()).toEqual([]);
    });

    it("lets the user close an invalid extra field and reopens it on another save", async () => {
      const { runtime } = runtimeFor(FORM);
      await render(runtime);
      await click(CHOOSE_ARTICLES);
      await click("さらに5件のフィールド");
      await edit("項目A", "invalid");
      await click("フィールドを閉じる");
      await clickSave();
      await click("フィールドを閉じる");

      expect(extraLabels()).toEqual([]);
      await clickSave();
      expect(dom.window.document.activeElement).toBe(getInput("項目A"));
      expect(getInput("項目A").value).toBe("invalid");
    });

    it("blocks saving until a required column has a value, then saves it", async () => {
      const { requests, runtime } = runtimeFor({
        ...FORM,
        fieldSettings: [{ propertyId: "column-A", required: true }],
        fieldSources: [assignedWithoutValue("A")],
      });
      await render(runtime);
      await click(CHOOSE_ARTICLES);
      expect(getInput("項目A *").required).toBe(true);
      await clickSave();
      expect(pageCreates(requests)).toHaveLength(0);
      expect(dom.window.document.body.textContent).toContain(
        "必須のフィールドです。値を入力してください。"
      );
      await edit("項目A *", "https://example.test/a");
      expect(dom.window.document.body.textContent).not.toContain(
        "必須のフィールドです。"
      );
      await clickSave();
      expect(pageCreates(requests)).toHaveLength(1);
      expect(pageCreates(requests)[0]?.values).toContainEqual({
        propertyId: "column-A",
        type: "url",
        value: "https://example.test/a",
      });
    });

    it("does not render hidden columns but still sends their fixed and page-derived values", async () => {
      const { requests, runtime } = runtimeFor({
        ...FORM,
        defaults: [
          ...FORM.defaults,
          {
            propertyId: "column-A",
            type: "url",
            value: "https://example.test/fixed",
          },
        ],
        fieldSettings: [
          { hidden: true, propertyId: "column-A" },
          { hidden: true, propertyId: "column-B" },
        ],
        fieldSources: [
          { propertyId: "column-A", source: "fixed", type: "url" },
          { propertyId: "column-B", source: "url", type: "url" },
        ],
      });
      await render(runtime);
      await click(CHOOSE_ARTICLES);
      expect(extraLabels()).toEqual([]);
      expect(getButton("さらに3件のフィールド")).toBeDefined();
      await clickSave();
      expect(pageCreates(requests)).toHaveLength(1);
      expect(pageCreates(requests)[0]?.values).toEqual(
        expect.arrayContaining([
          {
            propertyId: "column-A",
            type: "url",
            value: "https://example.test/fixed",
          },
          { propertyId: "column-B", type: "url", value: INITIAL_TAB.url },
        ])
      );
    });

    it("reveals a hidden column once it has an error and keeps it after the error is fixed", async () => {
      const { requests, runtime } = runtimeFor({
        ...FORM,
        defaults: [
          ...FORM.defaults,
          { propertyId: "column-A", type: "url", value: "not a url" },
        ],
        fieldSettings: [{ hidden: true, propertyId: "column-A" }],
        fieldSources: [
          { propertyId: "column-A", source: "fixed", type: "url" },
        ],
      });
      await render(runtime);
      await click(CHOOSE_ARTICLES);
      expect(extraLabels()).toEqual([]);
      await clickSave();
      expect(pageCreates(requests)).toHaveLength(0);
      expect(extraLabels()).toEqual(["項目A"]);
      await edit("項目A", "https://example.test/a");
      expect(dom.window.document.body.textContent).not.toContain(
        "HTTP(S) の URL を2,000文字以内で入力してください。"
      );
      expect(extraLabels()).toEqual(["項目A"]);
      await clickSave();
      expect(pageCreates(requests)).toHaveLength(1);
    });

    it("shows a required hidden column while it is empty and keeps showing it once filled", async () => {
      const { requests, runtime } = runtimeFor({
        ...FORM,
        fieldSettings: [
          { hidden: true, propertyId: "column-A", required: true },
          { hidden: true, propertyId: "column-B" },
        ],
        fieldSources: [assignedWithoutValue("A"), assignedWithoutValue("B")],
      });
      await render(runtime);
      await click(CHOOSE_ARTICLES);
      expect(extraLabels()).toEqual(["項目A *"]);
      await edit("項目A *", "https://example.test/a");
      expect(extraLabels()).toEqual(["項目A *"]);
      await clickSave();
      expect(pageCreates(requests)).toHaveLength(1);
    });
  });

  it("discards late schema and tab results after returning and selecting a new form", async () => {
    const oldSchema = deferred<unknown>();
    const oldTab = deferred<Result.Result<typeof INITIAL_TAB, string>>();
    const active = vi
      .fn<PopupRuntime["getActiveTab"]>()
      .mockReturnValueOnce(oldTab.promise)
      .mockResolvedValue(
        Result.succeed({ ...INITIAL_TAB, title: "2番目のタブ" })
      );
    const { runtime } = testRuntime({
      forms: [FORM, SECOND_FORM],
      getActive: active,
      respond: (request) =>
        request.action === "notionGetDatabaseSchema" &&
        request.dataSourceId === SOURCE_A
          ? oldSchema.promise
          : Result.succeed(schema(SOURCE_B)),
    });
    await render(runtime);
    await click(CHOOSE_ARTICLES);
    await click("保存先を切り替え");
    await click(CHOOSE_OTHER);
    expect(getInput("Title").value).toBe("2番目のタブ");
    await edit("Title", "編集中");
    await act(async () => {
      oldSchema.complete(Result.succeed(schema()));
      oldTab.complete(Result.succeed(INITIAL_TAB));
      await flush(dom.window);
    });
    expect(heading()).toBe("別の保存先");
    expect(getInput("Title").value).toBe("編集中");
  });

  it("reads configured article values once and keeps edits in the clip", async () => {
    const form: NotionForm = {
      ...FORM,
      coverSource: "main-image",
      fieldSources: [
        { propertyId: "author", source: "author", type: "rich_text" },
        { propertyId: "date", source: "publication-date", type: "date" },
        { propertyId: "extra-url", source: "url", type: "url" },
      ],
      urlPropertyId: "url",
    };
    const coverUrl = "https://cdn.example.com/cover.jpg";
    const { requests, runtime } = testRuntime({
      forms: [form],
      readArticle: async () =>
        Result.succeed({
          author: "山田、佐藤",
          images: { "main-image": coverUrl },
          publicationDate: "2026-11-30",
        }),
      respond: (request) =>
        request.action === "notionGetDatabaseSchema"
          ? Result.succeed(
              schema(SOURCE_A, [
                { id: "author", name: "著者", type: "rich_text" },
                { id: "date", name: "公開日", type: "date" },
                { id: "extra-url", name: "参考 URL", type: "url" },
                { id: "url", name: "記事 URL", type: "url" },
              ])
            )
          : Result.succeed(PAGE),
    });
    await render(runtime);
    await click(CHOOSE_ARTICLES);
    expect(getInput("公開日").value).toBe("2026-11-30");
    expect(getInput("参考 URL").value).toBe(INITIAL_TAB.url);
    expect(await coverValue()).toBe(coverUrl);
    await edit("記事 URL", "https://example.test/revised");
    await editCover("https://cdn.example.com/revised.jpg");
    await clickSave();
    expect(pageCreates(requests)).toMatchObject([
      {
        coverUrl: "https://cdn.example.com/revised.jpg",
        url: "https://example.test/revised",
        values: [
          { propertyId: "author", value: "山田、佐藤" },
          { propertyId: "date", value: "2026-11-30" },
          { propertyId: "extra-url", value: INITIAL_TAB.url },
        ],
      },
    ]);
    expect(runtime.readNotionArticle).toHaveBeenCalledExactlyOnceWith({
      id: INITIAL_TAB.id,
      imageSources: ["main-image"],
      url: INITIAL_TAB.url,
    });
    expect(await runtime.storageLocalGet(["notionForms"])).toEqual(
      Result.succeed({ notionForms: [form] })
    );
  });

  it.each([
    { expected: INITIAL_TAB.title, tabTitle: INITIAL_TAB.title },
    { expected: "予備の見出し", tabTitle: undefined },
  ])(
    "sends one Page Title value to rich text when tab title is $tabTitle",
    async ({ tabTitle, expected }) => {
      const form: NotionForm = {
        ...FORM,
        defaults: [
          ...FORM.defaults,
          { propertyId: "headline", type: "rich_text", value: "予備の見出し" },
        ],
        fieldSources: [
          { propertyId: "headline", source: "page-title", type: "rich_text" },
        ],
      };
      const { requests, runtime } = testRuntime({
        forms: [form],
        getActive: async () =>
          Result.succeed({ ...INITIAL_TAB, title: tabTitle }),
        respond: (request) =>
          request.action === "notionGetDatabaseSchema"
            ? Result.succeed(
                schema(SOURCE_A, [
                  { id: "headline", name: "見出し", type: "rich_text" },
                ])
              )
            : Result.succeed(PAGE),
      });
      await render(runtime);
      await click(CHOOSE_ARTICLES);
      await clickSave();
      expect(pageCreates(requests)).toMatchObject([
        {
          values: [
            { propertyId: "headline", type: "rich_text", value: expected },
          ],
        },
      ]);
    }
  );

  it("keeps an invalid cover URL editable and saves after the user clears it", async () => {
    const { requests, runtime } = testRuntime({
      forms: [{ ...FORM, coverSource: "main-image" }],
    });
    await render(runtime);
    await click(CHOOSE_ARTICLES);
    const invalidCover = "https://192.0.2.1/cover.jpg";
    await editCover(invalidCover);
    await clickSave();
    expect(pageCreates(requests)).toHaveLength(0);
    expect(await coverValue()).toBe(invalidCover);
    expect(dom.window.document.body.textContent).toContain(
      "公開 HTTPS の画像 URL を入力してください。"
    );
    await editCover("");
    await clickSave();
    expect(pageCreates(requests)).toMatchObject([{ coverUrl: "" }]);
  });

  it("falls back to the page URL for a missing title and can omit absent metadata and cover", async () => {
    const form: NotionForm = {
      ...FORM,
      coverSource: "main-image",
      defaults: [],
      fieldSources: [
        { propertyId: "title", source: "page-description", type: "title" },
        { propertyId: "author", source: "author", type: "rich_text" },
      ],
    };
    const { requests, runtime } = testRuntime({
      forms: [form],
      respond: (request) =>
        request.action === "notionGetDatabaseSchema"
          ? Result.succeed(
              schema(SOURCE_A, [
                { id: "author", name: "著者", type: "rich_text" },
              ])
            )
          : Result.succeed(PAGE),
    });
    await render(runtime);
    await click(CHOOSE_ARTICLES);
    expect(getInput("Title").value).toBe(INITIAL_TAB.url);
    const { body } = dom.window.document;
    expect(body.textContent).not.toContain("タイトルを入力してください");
    expect(body.textContent).toContain("ページに値が見つかりませんでした");
    expect(coverThumb().textContent).toBe("表紙なし");
    expect(coverThumb().title).toContain(
      "このページには表紙にできる画像がありません"
    );
    await clickSave();
    const [saved] = pageCreates(requests);
    expect(saved).toMatchObject({ title: INITIAL_TAB.url, values: [] });
    expect(saved).not.toHaveProperty("coverUrl");
  });

  it("does not save while the title is emptied and saves the typed title", async () => {
    const { requests, runtime } = testRuntime({
      forms: [FORM],
      respond: (request) =>
        request.action === "notionGetDatabaseSchema"
          ? Result.succeed(schema(SOURCE_A, []))
          : Result.succeed(PAGE),
    });
    await render(runtime);
    await click(CHOOSE_ARTICLES);
    await edit("Title", "");
    expect(dom.window.document.body.textContent).toContain(
      "タイトルを入力してください"
    );
    await clickSave();
    expect(pageCreates(requests)).toHaveLength(0);
    await edit("Title", "手入力した記事");
    await clickSave();
    expect(pageCreates(requests)[0]).toMatchObject({ title: "手入力した記事" });
  });

  it("discards metadata when the selected tab navigates during collection", async () => {
    const reading =
      deferred<
        Result.Result<NotionArticleMetadata, "unavailable" | "tab-changed">
      >();
    let changed = false;
    const stop = vi.fn();
    const { runtime } = testRuntime({
      forms: [{ ...FORM, coverSource: "main-image" }],
      readArticle: vi
        .fn<PopupRuntime["readNotionArticle"]>()
        .mockReturnValueOnce(reading.promise)
        .mockResolvedValueOnce(
          Result.succeed({
            images: { "main-image": "https://cdn.example.com/new.jpg" },
          })
        ),
      watchTab: () => ({
        changed: () => changed,
        expired: () => new Promise<void>(() => undefined),
        reloads: () => 0,
        settled: () => Promise.resolve(),
        stop,
      }),
    });
    await render(runtime);
    await click(CHOOSE_ARTICLES);
    await act(async () => {
      changed = true;
      reading.complete(
        Result.succeed({
          images: { "main-image": "https://cdn.example.com/old.jpg" },
        })
      );
      await flush(dom.window);
    });
    expect(dom.window.document.body.textContent).not.toContain(
      "cdn.example.com/old.jpg"
    );
    expect(dom.window.document.querySelector(".notion-editor")).toBeNull();
    expect(stop).toHaveBeenCalled();
    changed = false;
    await click("対象を選び直す");
    expect(await coverValue()).toBe("https://cdn.example.com/new.jpg");
  });

  it("reads the tab and article again when the tab reloads while the destination loads", async () => {
    const { requests, runtime } = testRuntime({
      forms: [{ ...FORM, coverSource: "main-image" }],
      getActive: reloadedTabs("旧タイトル", "新タイトル"),
      readArticle: async () =>
        Result.succeed({
          images: { "main-image": "https://cdn.example.com/new.jpg" },
        }),
      watchTab: () => reloadWatch(() => 1),
    });
    await render(runtime);
    await click(CHOOSE_ARTICLES);
    expect(getInput("Title").value).toBe("新タイトル");
    expect(await coverValue()).toBe("https://cdn.example.com/new.jpg");
    await clickSave();
    expect(pageCreates(requests)).toMatchObject([
      { coverUrl: "https://cdn.example.com/new.jpg", title: "新タイトル" },
    ]);
  });

  it("reads the tab and article again when the tab reloads during the article read", async () => {
    let reloads = 0;
    const readArticle = vi
      .fn<PopupRuntime["readNotionArticle"]>()
      .mockImplementationOnce(() => {
        reloads += 1;
        return Promise.resolve(
          Result.succeed({
            images: { "main-image": "https://cdn.example.com/old.jpg" },
          })
        );
      })
      .mockResolvedValueOnce(
        Result.succeed({
          images: { "main-image": "https://cdn.example.com/new.jpg" },
        })
      );
    const { runtime } = testRuntime({
      forms: [{ ...FORM, coverSource: "main-image" }],
      getActive: reloadedTabs("旧タイトル", "新タイトル"),
      readArticle,
      watchTab: () => reloadWatch(() => reloads),
    });
    await render(runtime);
    await click(CHOOSE_ARTICLES);
    expect(readArticle).toHaveBeenCalledTimes(2);
    expect(getInput("Title").value).toBe("新タイトル");
    expect(await coverValue()).toBe("https://cdn.example.com/new.jpg");
  });

  it("reads only the tab again when the tab reloads and no article is needed", async () => {
    const { runtime } = testRuntime({
      getActive: reloadedTabs("旧タイトル", "新タイトル"),
      watchTab: () => reloadWatch(() => 1),
    });
    await render(runtime);
    await click(CHOOSE_ARTICLES);
    expect(getInput("Title").value).toBe("新タイトル");
    expect(runtime.readNotionArticle).not.toHaveBeenCalled();
  });

  it("does not read again when the tab did not reload", async () => {
    const readArticle = vi
      .fn<PopupRuntime["readNotionArticle"]>()
      .mockResolvedValue(Result.succeed({ images: {} }));
    const { runtime } = testRuntime({
      forms: [{ ...FORM, coverSource: "main-image" }],
      getActive: reloadedTabs("旧タイトル", "新タイトル"),
      readArticle,
    });
    await render(runtime);
    await click(CHOOSE_ARTICLES);
    expect(readArticle).toHaveBeenCalledTimes(1);
    expect(runtime.getActiveTab).toHaveBeenCalledTimes(1);
    expect(getInput("Title").value).toBe("旧タイトル");
  });

  it("takes the title of a tab that is still loading only after it settles", async () => {
    const settled = deferred<void>();
    const { requests, runtime } = testRuntime({
      getActive: vi
        .fn<PopupRuntime["getActiveTab"]>()
        .mockResolvedValueOnce(
          Result.succeed({
            ...INITIAL_TAB,
            loading: true,
            title: "読み込み途中",
          })
        )
        .mockResolvedValue(
          Result.succeed({ ...INITIAL_TAB, title: "読み込み後のタイトル" })
        ),
      watchTab: () =>
        reloadWatch(
          () => 0,
          () => settled.promise
        ),
    });
    await render(runtime);
    await click(CHOOSE_ARTICLES);
    const editorBeforeSettled =
      dom.window.document.querySelector(".notion-editor");
    await act(async () => {
      settled.complete();
      await flush(dom.window);
    });
    expect(getInput("Title").value).toBe("読み込み後のタイトル");
    expect(editorBeforeSettled).toBeNull();
    await clickSave();
    expect(pageCreates(requests)).toMatchObject([
      { title: "読み込み後のタイトル" },
    ]);
  });

  it("takes the title and cover of a tab that is still loading after it settles", async () => {
    const settled = deferred<void>();
    let loaded = false;
    const { runtime } = testRuntime({
      forms: [{ ...FORM, coverSource: "main-image" }],
      getActive: async () =>
        Result.succeed(
          loaded
            ? { ...INITIAL_TAB, title: "読み込み後のタイトル" }
            : { ...INITIAL_TAB, loading: true, title: "読み込み途中" }
        ),
      readArticle: async () =>
        Result.succeed({
          images: {
            "main-image": loaded
              ? "https://cdn.example.com/loaded.jpg"
              : "https://cdn.example.com/partial.jpg",
          },
        }),
      watchTab: () =>
        reloadWatch(
          () => 0,
          () => settled.promise
        ),
    });
    await render(runtime);
    await click(CHOOSE_ARTICLES);
    const editorBeforeSettled =
      dom.window.document.querySelector(".notion-editor");
    await act(async () => {
      loaded = true;
      settled.complete();
      await flush(dom.window);
    });
    expect(getInput("Title").value).toBe("読み込み後のタイトル");
    expect(await coverValue()).toBe("https://cdn.example.com/loaded.jpg");
    expect(editorBeforeSettled).toBeNull();
  });

  it("does not read the tab again after a reload until the tab settles", async () => {
    const settledAgain = deferred<void>();
    const settled = vi
      .fn<() => Promise<void>>()
      .mockResolvedValueOnce(undefined)
      .mockReturnValueOnce(settledAgain.promise);
    const { runtime } = testRuntime({
      getActive: reloadedTabs("旧タイトル", "新タイトル"),
      watchTab: () => reloadWatch(() => 1, settled),
    });
    await render(runtime);
    await click(CHOOSE_ARTICLES);
    expect(runtime.getActiveTab).toHaveBeenCalledTimes(1);
    await act(async () => {
      settledAgain.complete();
      await flush(dom.window);
    });
    expect(runtime.getActiveTab).toHaveBeenCalledTimes(2);
    expect(getInput("Title").value).toBe("新タイトル");
  });

  it("opens the clip with the current title when the tab is still loading after the wait limit", async () => {
    const { runtime } = testRuntime({
      getActive: vi
        .fn<PopupRuntime["getActiveTab"]>()
        .mockResolvedValueOnce(
          Result.succeed({
            ...INITIAL_TAB,
            loading: true,
            title: "読み込み途中",
          })
        )
        .mockResolvedValue(
          Result.succeed({
            ...INITIAL_TAB,
            loading: true,
            title: "上限時点のタイトル",
          })
        ),
      watchTab: () => reloadWatch(() => 0),
    });
    await render(runtime);
    await click(CHOOSE_ARTICLES);
    expect(dom.window.document.body.textContent).not.toContain(
      "対象タブのページが変わりました"
    );
    expect(getInput("Title").value).toBe("上限時点のタイトル");
  });

  it("opens the clip without the cover when the article read does not return by the wait limit", async () => {
    const expired = deferred<void>();
    const { runtime } = testRuntime({
      forms: [{ ...FORM, coverSource: "main-image" }],
      getActive: vi
        .fn<PopupRuntime["getActiveTab"]>()
        .mockResolvedValueOnce(
          Result.succeed({
            ...INITIAL_TAB,
            loading: true,
            title: "読み込み途中",
          })
        )
        .mockResolvedValue(
          Result.succeed({
            ...INITIAL_TAB,
            loading: true,
            title: "上限時点のタイトル",
          })
        ),
      readArticle: () => new Promise(() => undefined),
      watchTab: () =>
        reloadWatch(
          () => 0,
          () => Promise.resolve(),
          () => expired.promise
        ),
    });
    await render(runtime);
    await click(CHOOSE_ARTICLES);
    const editorBeforeLimit =
      dom.window.document.querySelector(".notion-editor");
    await act(async () => {
      expired.complete();
      await flush(dom.window);
    });
    expect(dom.window.document.body.textContent).not.toContain(
      "対象タブのページが変わりました"
    );
    expect(getInput("Title").value).toBe("上限時点のタイトル");
    expect(await coverValue()).toBe("");
    expect(editorBeforeLimit).toBeNull();
  });

  it("opens the clip with the first title when the article read of a settled tab does not return by the wait limit", async () => {
    const expired = deferred<void>();
    const { runtime } = testRuntime({
      forms: [{ ...FORM, coverSource: "main-image" }],
      readArticle: () => new Promise(() => undefined),
      watchTab: () =>
        reloadWatch(
          () => 0,
          () => Promise.resolve(),
          () => expired.promise
        ),
    });
    await render(runtime);
    await click(CHOOSE_ARTICLES);
    const editorBeforeLimit =
      dom.window.document.querySelector(".notion-editor");
    await act(async () => {
      expired.complete();
      await flush(dom.window);
    });
    expect(getInput("Title").value).toBe(INITIAL_TAB.title);
    expect(await coverValue()).toBe("");
    expect(editorBeforeLimit).toBeNull();
  });

  it("stops when a reload of the same URL has not replaced the page by the wait limit", async () => {
    const { requests, runtime } = testRuntime({
      getActive: async () =>
        Result.succeed({
          ...INITIAL_TAB,
          loading: true,
          pendingUrl: INITIAL_TAB.url,
        }),
      watchTab: () => reloadWatch(() => 0),
    });
    await render(runtime);
    await click(CHOOSE_ARTICLES);
    expect(dom.window.document.body.textContent).toContain(
      "対象タブのページが変わりました"
    );
    expect(dom.window.document.querySelector(".notion-editor")).toBeNull();
    expect(pageCreates(requests)).toHaveLength(0);
  });

  it.each([
    ["URL", { url: "https://example.test/other" }],
    ["pending URL", { pendingUrl: "https://example.test/other" }],
  ])(
    "stops when the tab read again after a reload has another %s",
    async (_name, change) => {
      const { requests, runtime } = testRuntime({
        getActive: vi
          .fn<PopupRuntime["getActiveTab"]>()
          .mockResolvedValueOnce(Result.succeed(INITIAL_TAB))
          .mockResolvedValue(Result.succeed({ ...INITIAL_TAB, ...change })),
        watchTab: () => reloadWatch(() => 1),
      });
      await render(runtime);
      await click(CHOOSE_ARTICLES);
      expect(dom.window.document.body.textContent).toContain(
        "対象タブのページが変わりました"
      );
      expect(dom.window.document.querySelector(".notion-editor")).toBeNull();
      expect(pageCreates(requests)).toHaveLength(0);
    }
  );

  it("stops when the tab read again after a reload has started another reload of the same URL", async () => {
    const readArticle = vi
      .fn<PopupRuntime["readNotionArticle"]>()
      .mockResolvedValue(
        Result.succeed({
          images: { "main-image": "https://cdn.example.com/old.jpg" },
        })
      );
    const { requests, runtime } = testRuntime({
      forms: [{ ...FORM, coverSource: "main-image" }],
      getActive: vi
        .fn<PopupRuntime["getActiveTab"]>()
        .mockResolvedValueOnce(Result.succeed(INITIAL_TAB))
        .mockResolvedValue(
          Result.succeed({ ...INITIAL_TAB, pendingUrl: INITIAL_TAB.url })
        ),
      readArticle,
      watchTab: () => reloadWatch(() => 1),
    });
    await render(runtime);
    await click(CHOOSE_ARTICLES);
    expect(readArticle).toHaveBeenCalledTimes(2);
    expect(dom.window.document.body.textContent).toContain(
      "対象タブのページが変わりました"
    );
    expect(dom.window.document.querySelector(".notion-editor")).toBeNull();
    expect(pageCreates(requests)).toHaveLength(0);
  });

  it("reads the article again once when a reload during the read made it unavailable", async () => {
    let reloads = 0;
    const readArticle = vi
      .fn<PopupRuntime["readNotionArticle"]>()
      .mockImplementationOnce(() => {
        reloads += 1;
        return Promise.resolve(Result.fail("unavailable"));
      })
      .mockResolvedValueOnce(
        Result.succeed({
          images: { "main-image": "https://cdn.example.com/retried.jpg" },
        })
      );
    const { runtime } = testRuntime({
      forms: [{ ...FORM, coverSource: "main-image" }],
      readArticle,
      watchTab: () => ({
        changed: () => false,
        expired: () => new Promise<void>(() => undefined),
        reloads: () => reloads,
        settled: () => Promise.resolve(),
        stop: vi.fn(),
      }),
    });
    await render(runtime);
    await click(CHOOSE_ARTICLES);
    expect(readArticle).toHaveBeenCalledTimes(2);
    expect(await coverValue()).toBe("https://cdn.example.com/retried.jpg");
  });

  it("reads again at most once while the tab keeps reloading", async () => {
    let reloads = 0;
    const readArticle = vi
      .fn<PopupRuntime["readNotionArticle"]>()
      .mockImplementation(() => {
        reloads += 1;
        return Promise.resolve(Result.fail("unavailable"));
      });
    const { requests, runtime } = testRuntime({
      forms: [{ ...FORM, coverSource: "main-image" }],
      readArticle,
      watchTab: () => reloadWatch(() => reloads),
    });
    await render(runtime);
    await click(CHOOSE_ARTICLES);
    expect(readArticle).toHaveBeenCalledTimes(2);
    expect(dom.window.document.body.textContent).toContain(
      "対象タブのページが変わりました"
    );
    expect(dom.window.document.querySelector(".notion-editor")).toBeNull();
    expect(pageCreates(requests)).toHaveLength(0);
  });

  it("does not read the article again when it is unavailable without a reload", async () => {
    const readArticle = vi
      .fn<PopupRuntime["readNotionArticle"]>()
      .mockResolvedValue(Result.fail("unavailable"));
    const { runtime } = testRuntime({
      forms: [{ ...FORM, coverSource: "main-image" }],
      readArticle,
    });
    await render(runtime);
    await click(CHOOSE_ARTICLES);
    expect(readArticle).toHaveBeenCalledTimes(1);
    expect(dom.window.document.querySelector(".notion-editor")).not.toBeNull();
  });

  it("stops without reading again when the tab URL changed during an unavailable read", async () => {
    let reloads = 0;
    let changed = false;
    const readArticle = vi
      .fn<PopupRuntime["readNotionArticle"]>()
      .mockImplementation(() => {
        reloads += 1;
        changed = true;
        return Promise.resolve(Result.fail("unavailable"));
      });
    const { runtime } = testRuntime({
      forms: [{ ...FORM, coverSource: "main-image" }],
      readArticle,
      watchTab: () => ({
        changed: () => changed,
        expired: () => new Promise<void>(() => undefined),
        reloads: () => reloads,
        settled: () => Promise.resolve(),
        stop: vi.fn(),
      }),
    });
    await render(runtime);
    await click(CHOOSE_ARTICLES);
    expect(readArticle).toHaveBeenCalledTimes(1);
    expect(dom.window.document.body.textContent).toContain(
      "対象タブのページが変わりました"
    );
    expect(dom.window.document.querySelector(".notion-editor")).toBeNull();
  });

  it("starts the clip when the tab is reloading its current URL", async () => {
    const { runtime } = testRuntime({
      getActive: async () =>
        Result.succeed({ ...INITIAL_TAB, pendingUrl: INITIAL_TAB.url }),
    });
    await render(runtime);
    await click(CHOOSE_ARTICLES);
    expect(dom.window.document.body.textContent).not.toContain(
      "対象タブのページが変わりました"
    );
    expect(getInput("タイトルのリンク").value).toBe(INITIAL_TAB.url);
  });

  it("stops when the tab is navigating to another URL", async () => {
    const { runtime } = testRuntime({
      getActive: async () =>
        Result.succeed({
          ...INITIAL_TAB,
          pendingUrl: "https://example.test/next",
        }),
    });
    await render(runtime);
    await click(CHOOSE_ARTICLES);
    expect(dom.window.document.body.textContent).toContain(
      "対象タブのページが変わりました"
    );
    expect(dom.window.document.querySelector(".notion-editor")).toBeNull();
  });

  it("uses stored title and link defaults when the popup's active URL is unsupported", async () => {
    const { runtime } = testRuntime({
      getActive: async () =>
        Result.succeed({ id: 1, title: "設定", url: "chrome://settings" }),
    });
    await render(runtime);
    await click(CHOOSE_ARTICLES);
    expect(getInput("Title").value).toBe("初期タイトル");
    expect(getInput("タイトルのリンク").value).toBe(FORM.defaultUrl);
    expect(dom.window.document.body.textContent).toContain(
      "タイトルと URL は手入力できます"
    );
    expect(runtime.getActiveTab).toHaveBeenCalledWith();
  });

  it("permits the existing web-tab fallback on Options without showing the tab it read from", async () => {
    const { runtime } = testRuntime();
    await render(runtime, "options");
    await click(CHOOSE_ARTICLES);
    expect(runtime.getRecentWebTab).toHaveBeenCalledWith();
    expect(runtime.getActiveTab).not.toHaveBeenCalled();
    expect(getInput("タイトルのリンク").value).toBe(INITIAL_TAB.url);
    expect(dom.window.document.body.textContent).not.toContain(
      "同じウィンドウの直近の Web タブから入力"
    );
    expect(dom.window.document.body.textContent).not.toContain(
      INITIAL_TAB.title
    );
  });

  it("saves a manually entered cover without reading another tab when the Options target is unavailable", async () => {
    const coverUrl = "https://images.example.com/available.jpg";
    const { requests, runtime } = testRuntime({
      forms: [
        {
          ...FORM,
          coverSource: "main-image",
          defaults: [],
          defaultUrl: undefined,
        },
      ],
      getRecent: async () => Result.succeed(null),
    });
    await render(runtime, "options");
    await click(CHOOSE_ARTICLES);
    expect(getInput("Title").value).toBe("");
    expect(getInput("タイトルのリンク").value).toBe("");
    await edit("Title", "手入力の記事");
    await edit("タイトルのリンク", "https://news.example.com/article");
    await editCover(coverUrl);
    await clickSave();

    expect(pageCreates(requests)).toMatchObject([{ coverUrl }]);
    expect(runtime.readNotionArticle).not.toHaveBeenCalled();
    expect(runtime.getActiveTab).not.toHaveBeenCalled();
  });

  it("lists the destinations in the stored form order", async () => {
    const { runtime } = testRuntime({ forms: [SECOND_FORM, FORM] });
    await render(runtime);
    expect(
      [...dom.window.document.querySelectorAll(".notion-form-row strong")].map(
        (title) => title.textContent
      )
    ).toEqual(["別の保存先", "記事一覧"]);
  });

  it("omits unavailable destinations and sends the user to Options to repair them", async () => {
    const { runtime, requests } = testRuntime({
      forms: [FORM, SECOND_FORM],
      resolveDestinations: () => [
        { databaseId: DATABASE, dataSourceId: SOURCE_A, label: "記事一覧" },
      ],
    });
    await render(runtime);
    expect(getButton(CHOOSE_ARTICLES)).toBeDefined();
    expect(
      dom.window.document.querySelectorAll(".notion-form-row")
    ).toHaveLength(1);
    expect(dom.window.document.body.textContent).toContain(
      "保存先を確認できないフォームがあります。"
    );
    await click("フォームを管理");
    expect(navigate).toHaveBeenCalledWith("pane-notion", {
      focus: "notion-forms",
      surface: "options",
    });
    expect(requests).not.toHaveBeenCalled();
  });

  it("offers token settings and prevents the save when the token disappears during editing", async () => {
    const { runtime, requests } = testRuntime();
    await render(runtime);
    await click(CHOOSE_ARTICLES);
    await edit("Title", "トークン変更前の入力");
    await runtime.storageLocalRemove("notionApiToken");
    await clickSave();
    expect(notify.error).toHaveBeenCalledWith(
      expect.objectContaining({
        description: expect.any(Object),
        title: "Notion の連携トークンを設定してください。",
      })
    );
    expect(pageCreates(requests)).toHaveLength(0);
    expect(getInput("Title").value).toBe("トークン変更前の入力");
    await click("設定を開く");
    expect(navigate).not.toHaveBeenCalled();
    await click("変更を破棄して続ける");
    expect(navigate).toHaveBeenCalledWith("pane-notion", {
      focus: "notion-token",
      surface: "options",
    });
  });

  it("calls out stale defaults on first form selection and still sends valid choices", async () => {
    const { form, properties } = STALE_DEFAULTS;
    const { requests, runtime } = testRuntime({
      forms: [form],
      respond: (request) =>
        request.action === "notionGetDatabaseSchema"
          ? Result.succeed(schema(SOURCE_A, properties))
          : Result.succeed(PAGE),
    });
    await render(runtime);
    await click(CHOOSE_ARTICLES);
    expect(dom.window.document.body.textContent).toContain(
      "保存先の項目が変更されました。入力内容を見直してください。"
    );
    expect(getInput("型を変更した項目").value).toBe("");
    await clickSave();
    expect(pageCreates(requests)).toEqual([
      {
        action: "notionCreatePage",
        connectionId: CONNECTION_ID,
        formId: FORM_A,
        revision: 1,
        sourceUrl: INITIAL_TAB.url,
        title: INITIAL_TAB.title,
        titlePropertyId: "title",
        url: INITIAL_TAB.url,
        values: [{ propertyId: "tags", type: "multi_select", value: ["keep"] }],
        version: NOTION_PROTOCOL_VERSION,
      },
    ]);
  });

  it("reloads after a new save conflicts and keeps the inputs that still fit", async () => {
    const form: NotionForm = {
      ...FORM,
      fieldSources: [
        { propertyId: "reference", source: "none", type: "url" },
        { propertyId: "removed", source: "none", type: "url" },
      ],
    };
    const columns: NotionDatabaseSchema["properties"] = [
      { id: "reference", name: "出典", type: "url" },
      { id: "removed", name: "旧リンク", type: "url" },
    ];
    let conflicted = false;
    const { requests, runtime } = testRuntime({
      forms: [form],
      respond: (request) => {
        if (request.action === "notionGetDatabaseSchema") {
          return Result.succeed(
            schema(
              request.dataSourceId,
              conflicted
                ? columns.filter(({ id }) => id !== "removed")
                : columns
            )
          );
        }
        conflicted = true;
        return Result.fail({ kind: "conflict", status: 409 });
      },
    });
    await render(runtime);
    await click(CHOOSE_ARTICLES);
    await edit("Title", "保存前の編集");
    await edit("出典", "https://example.test/reference");
    await edit("旧リンク", "https://example.test/old");
    await clickSave();
    await click("フォームを再読み込み");

    expect(getInput("Title").value).toBe("保存前の編集");
    expect(getInput("出典").value).toBe("https://example.test/reference");
    const review = [...dom.window.document.querySelectorAll('[role="status"]')]
      .map((notice) => notice.textContent)
      .filter((message) =>
        message?.includes("フォームで割当を見直してください。")
      );
    expect(review).toEqual([expect.stringContaining("旧リンク")]);
    expect(dom.window.document.activeElement?.textContent).toBe(
      "保存先の項目が変更されました。入力内容を見直してください。"
    );
    expect(pageCreates(requests)).toHaveLength(1);
  });

  it("returns focus to the reload button when reloading after a conflict fails", async () => {
    const { requests, runtime } = testRuntime({
      respond: (request) => {
        if (request.action !== "notionGetDatabaseSchema") {
          return Result.fail({ kind: "conflict", status: 409 });
        }
        return request.refresh
          ? Result.fail({ kind: "network" })
          : Result.succeed(schema(request.dataSourceId));
      },
    });
    await render(runtime);
    await click(CHOOSE_ARTICLES);
    await edit("Title", "残す入力");
    await clickSave();
    await click("フォームを再読み込み");

    expect(dom.window.document.activeElement).toBe(
      getButton("フォームを再読み込み")
    );
    expect(dom.window.document.body.textContent).toContain(
      "Notion に接続できませんでした。"
    );
    expect(getInput("Title").value).toBe("残す入力");
    expect(pageCreates(requests)).toHaveLength(1);
  });

  it("ignores focus from a save blocked during form reload", async () => {
    const pending = deferred<unknown>();
    const { requests, runtime } = testRuntime({
      respond: (request) => {
        if (request.action !== "notionGetDatabaseSchema") {
          return Result.fail({ kind: "conflict", status: 409 });
        }
        return request.refresh
          ? pending.promise
          : Result.succeed(schema(request.dataSourceId));
      },
    });
    await render(runtime);
    await click(CHOOSE_ARTICLES);
    await clickSave();
    await click("フォームを再読み込み");
    const save = saveButton();
    save.focus();
    await act(async () => {
      save.form?.requestSubmit();
      await flush(dom.window);
    });
    const search = focusSearchStandIn();
    await act(async () => {
      pending.complete(Result.fail({ kind: "network" }));
      await flush(dom.window);
    });

    expect(dom.window.document.activeElement).toBe(search);
    expect(pageCreates(requests)).toHaveLength(1);
    search.remove();
  });

  it("blocks a save when the form's URL column no longer exists", async () => {
    const { runtime, requests } = testRuntime({
      forms: [{ ...FORM, urlPropertyId: "removed" }],
    });
    await render(runtime);
    await click(CHOOSE_ARTICLES);
    expect(getInput("元ページの URL").value).toBe(INITIAL_TAB.url);
    expect(saveButton().getAttribute("aria-disabled")).toBe("true");
    expect(dom.window.document.body.textContent).toContain(
      "この保存先を利用できません"
    );
    await click("フォームを管理");
    expect(navigate).toHaveBeenCalledWith("pane-notion", {
      focus: "notion-forms",
      surface: "options",
    });
    expect(pageCreates(requests)).toHaveLength(0);
  });

  describe("title and URL row labels", () => {
    const rowLabels = () =>
      [...dom.window.document.querySelectorAll(".notion-fields label")].map(
        (label) => label.textContent?.trim()
      );
    const URL_COLUMN = [
      { id: "url", name: "記事 URL", type: "url" },
    ] satisfies NotionDatabaseSchema["properties"];

    it("names the rows after the title column and the URL column", async () => {
      const { runtime } = testRuntime({
        forms: [{ ...FORM, urlPropertyId: "url" }],
        respond: () => Result.succeed(schema(SOURCE_A, URL_COLUMN)),
      });
      await render(runtime);
      await click(CHOOSE_ARTICLES);
      expect(rowLabels()).toEqual(["Title", "記事 URL"]);
    });

    it("calls the URL row the title link when the form has no URL column", async () => {
      const { runtime } = testRuntime({ forms: [FORM] });
      await render(runtime);
      await click(CHOOSE_ARTICLES);
      expect(rowLabels()).toEqual(["Title", "タイトルのリンク"]);
    });

    it("falls back to the fixed URL label when the URL column is missing from the schema", async () => {
      const { runtime } = testRuntime({
        forms: [{ ...FORM, urlPropertyId: "removed" }],
      });
      await render(runtime);
      await click(CHOOSE_ARTICLES);
      expect(rowLabels()).toEqual(["Title", "元ページの URL"]);
    });
  });

  describe("number, email and phone number fields", () => {
    const columns: NotionDatabaseSchema["properties"] = [
      { id: "count", name: "数量", type: "number" },
      { id: "mail", name: "連絡先メール", type: "email" },
      { id: "tel", name: "電話", type: "phone_number" },
    ];
    const contactForm = (
      fieldSettings?: NotionForm["fieldSettings"]
    ): NotionForm => ({
      ...FORM,
      fieldSettings,
      fieldSources: [
        { propertyId: "count", source: "none", type: "number" },
        { propertyId: "mail", source: "none", type: "email" },
        { propertyId: "tel", source: "none", type: "phone_number" },
      ],
    });
    const contactRuntime = (form: NotionForm) =>
      testRuntime({
        forms: [form],
        respond: (request) =>
          request.action === "notionGetDatabaseSchema"
            ? Result.succeed(schema(request.dataSourceId, columns))
            : Result.succeed(PAGE),
      });

    it("renders text inputs suited to each type without a native number input", async () => {
      const { runtime } = contactRuntime(contactForm());
      await render(runtime);
      await click(CHOOSE_ARTICLES);
      const count = getInput("数量");
      expect(count.type).toBe("text");
      expect(count.getAttribute("inputmode")).toBe("decimal");
      expect(getInput("連絡先メール").type).toBe("email");
      expect(getInput("連絡先メール").maxLength).toBe(200);
      expect(getInput("電話").type).toBe("tel");
      expect(getInput("電話").maxLength).toBe(200);
    });

    it("sends the typed values as strings", async () => {
      const { requests, runtime } = contactRuntime(contactForm());
      await render(runtime);
      await click(CHOOSE_ARTICLES);
      await edit("数量", "12.5");
      await edit("連絡先メール", "me@example.test");
      await edit("電話", "03-1234-5678");
      await clickSave();
      expect(pageCreates(requests)).toHaveLength(1);
      expect(pageCreates(requests)[0]?.values).toEqual(
        expect.arrayContaining([
          { propertyId: "count", type: "number", value: "12.5" },
          { propertyId: "mail", type: "email", value: "me@example.test" },
          { propertyId: "tel", type: "phone_number", value: "03-1234-5678" },
        ])
      );
    });

    it("keeps an uninterpretable number in the field, shows the format error and does not save", async () => {
      const { requests, runtime } = contactRuntime(contactForm());
      await render(runtime);
      await click(CHOOSE_ARTICLES);
      await edit("数量", "1e3");
      expect(getInput("数量").value).toBe("1e3");
      await clickSave();
      expect(getInput("数量").getAttribute("aria-invalid")).toBe("true");
      expect(dom.window.document.body.textContent).toContain(
        "半角の数値で入力してください。"
      );
      expect(pageCreates(requests)).toHaveLength(0);
      await edit("数量", "1000");
      await clickSave();
      expect(pageCreates(requests)).toHaveLength(1);
    });

    it("shows the format error instead of the required message for an invalid required number", async () => {
      const { requests, runtime } = contactRuntime(
        contactForm([{ propertyId: "count", required: true }])
      );
      await render(runtime);
      await click(CHOOSE_ARTICLES);
      expect(getInput("数量 *").required).toBe(true);
      await clickSave();
      expect(dom.window.document.body.textContent).toContain(
        "必須のフィールドです。値を入力してください。"
      );
      await edit("数量 *", "abc");
      await clickSave();
      const { textContent } = dom.window.document.body;
      expect(textContent).toContain("半角の数値で入力してください。");
      expect(textContent).not.toContain("必須のフィールドです。");
      expect(pageCreates(requests)).toHaveLength(0);
    });

    it("rejects an email or phone number over 200 characters", async () => {
      const { requests, runtime } = contactRuntime(contactForm());
      await render(runtime);
      await click(CHOOSE_ARTICLES);
      await edit("連絡先メール", "あ".repeat(201));
      await edit("電話", "1".repeat(201));
      await clickSave();
      const { textContent } = dom.window.document.body;
      expect(textContent).toContain(
        "メールアドレスを200文字以内で入力してください。"
      );
      expect(textContent).toContain(
        "電話番号を200文字以内で入力してください。"
      );
      expect(pageCreates(requests)).toHaveLength(0);
    });
  });

  describe("image sources", () => {
    const ICON = "https://cdn.example.com/favicon.ico";
    const AVATAR = "https://cdn.example.com/avatar.jpg";
    const columns: NotionDatabaseSchema["properties"] = [
      { id: "icon", name: "アイコン", type: "files" },
      { id: "avatar", name: "著者画像", type: "files" },
    ];
    const imageForm: NotionForm = {
      ...FORM,
      coverSource: "site-icon",
      fieldSources: [
        { propertyId: "icon", source: "site-icon", type: "files" },
        { propertyId: "avatar", source: "author-avatar", type: "files" },
      ],
    };
    const imageRuntime = (
      readArticle: PopupRuntime["readNotionArticle"],
      form = imageForm
    ) =>
      testRuntime({
        forms: [form],
        readArticle,
        respond: (request) =>
          request.action === "notionGetDatabaseSchema"
            ? Result.succeed(schema(request.dataSourceId, columns))
            : Result.succeed(PAGE),
      });

    function fileThumbnail(name: string) {
      const thumbnail = getButton(`${name}を変更`).parentElement?.querySelector(
        "button[aria-hidden='true']"
      );
      if (!(thumbnail instanceof dom.window.HTMLButtonElement)) {
        throw new Error(`Thumbnail not found: ${name}`);
      }
      return thumbnail;
    }

    it("resets open image editors and failed thumbnails when a chip switches forms in the same database", async () => {
      const { runtime } = testRuntime({
        forms: STATUS_FORMS.map(({ defaults, id }) => ({
          ...imageForm,
          defaults,
          id,
        })),
        lastFormId: FORM_A,
        readArticle: async () =>
          Result.succeed({
            images: { "author-avatar": AVATAR, "site-icon": ICON },
          }),
        respond: (request) =>
          request.action === "notionGetDatabaseSchema"
            ? Result.succeed(
                schema(request.dataSourceId, [...columns, ...STATUS_COLUMNS])
              )
            : Result.succeed(PAGE),
      });
      await renderDirect(runtime);
      const avatar = fileThumbnail("著者画像").querySelector("img");
      await act(() => avatar?.dispatchEvent(new dom.window.Event("error")));
      expect(fileThumbnail("著者画像").textContent).toBe("表示不可");
      await click("表紙を変更");
      await click("アイコンを変更");
      expect(getInput("表紙").value).toBe(ICON);
      expect(getInput("アイコン").value).toBe(ICON);

      await click(REFERENCE_CHIP);

      expect(getButton(REFERENCE_CHIP).getAttribute("aria-pressed")).toBe(
        "true"
      );
      expect(getButton("アイコンを変更").disabled).toBe(false);
      expect(getButton("表紙を変更").disabled).toBe(false);
      expect(coverThumb().querySelector("img")?.getAttribute("src")).toBe(ICON);
      expect(
        fileThumbnail("アイコン").querySelector("img")?.getAttribute("src")
      ).toBe(ICON);
      expect(
        fileThumbnail("著者画像").querySelector("img")?.getAttribute("src")
      ).toBe(AVATAR);
    });

    it("requests only the used sources, fills the fields and saves the cover with the files", async () => {
      const { requests, runtime } = imageRuntime(async () =>
        Result.succeed({
          images: { "author-avatar": AVATAR, "site-icon": ICON },
        })
      );
      await render(runtime);
      await click(CHOOSE_ARTICLES);
      expect(runtime.readNotionArticle).toHaveBeenCalledExactlyOnceWith({
        id: INITIAL_TAB.id,
        imageSources: ["author-avatar", "site-icon"],
        url: INITIAL_TAB.url,
      });
      expect(coverThumb().querySelector("img")?.getAttribute("src")).toBe(ICON);
      expect(
        fileThumbnail("アイコン").querySelector("img")?.getAttribute("src")
      ).toBe(ICON);
      expect(
        fileThumbnail("著者画像").querySelector("img")?.getAttribute("src")
      ).toBe(AVATAR);
      await clickSave();
      expect(pageCreates(requests)).toMatchObject([
        {
          coverUrl: ICON,
          values: [
            { propertyId: "icon", type: "files", value: ICON },
            { propertyId: "avatar", type: "files", value: AVATAR },
          ],
        },
      ]);
    });

    it("lets the user correct a fetched URL for this clip only", async () => {
      const { requests, runtime } = imageRuntime(async () =>
        Result.succeed({ images: { "site-icon": ICON } })
      );
      await render(runtime);
      await click(CHOOSE_ARTICLES);
      await click("アイコンを変更");
      expect(getInput("アイコン").value).toBe(ICON);
      await edit("アイコン", "http://cdn.example.com/insecure.ico");
      await click("完了（アイコン）");
      expect(fileThumbnail("アイコン").querySelector("img")).toBeNull();
      await clickSave();
      expect(pageCreates(requests)).toHaveLength(0);
      const input = getInput("アイコン");
      const descriptions =
        input.getAttribute("aria-describedby")?.split(" ") ?? [];
      expect(
        descriptions.map(
          (id) => dom.window.document.getElementById(id)?.textContent
        )
      ).toContain("公開 HTTPS の URL を2,000文字以内で入力してください。");
      await edit("アイコン", "https://cdn.example.com/other.ico");
      await click("完了（アイコン）");
      await clickSave();
      expect(pageCreates(requests)[0]?.values).toContainEqual({
        propertyId: "icon",
        type: "files",
        value: "https://cdn.example.com/other.ico",
      });
      expect(await runtime.storageLocalGet(["notionForms"])).toEqual(
        Result.succeed({ notionForms: [imageForm] })
      );
    });

    it("saves without a cover or files when no image could be read", async () => {
      const { requests, runtime } = imageRuntime(async () =>
        Result.succeed({ images: {} })
      );
      await render(runtime);
      await click(CHOOSE_ARTICLES);
      const thumbnail = fileThumbnail("アイコン");
      expect(thumbnail.textContent).toBe("画像なし");
      expect(thumbnail.title).toContain("ページに画像が見つかりませんでした");
      await clickSave();
      const [saved] = pageCreates(requests);
      expect(saved).toMatchObject({ values: [] });
      expect(saved).not.toHaveProperty("coverUrl");
    });

    it("shows when the source could not be read and leaves the file URL editable", async () => {
      const { runtime } = imageRuntime(async () => Result.fail("unavailable"));
      await render(runtime);
      await click(CHOOSE_ARTICLES);
      expect(fileThumbnail("アイコン").textContent).toBe("取得不可");
      await click("アイコンを変更");
      expect(getInput("アイコン").value).toBe("");
    });

    it("retries a failed thumbnail when the editor closes with the same URL", async () => {
      const { requests, runtime } = imageRuntime(async () =>
        Result.succeed({ images: { "site-icon": ICON } })
      );
      await render(runtime);
      await click(CHOOSE_ARTICLES);
      const image = fileThumbnail("アイコン").querySelector("img");
      await act(() => image?.dispatchEvent(new dom.window.Event("error")));
      expect(fileThumbnail("アイコン").textContent).toBe("表示不可");
      await click("アイコンを変更");
      expect(getInput("アイコン").value).toBe(ICON);
      await click("完了（アイコン）");
      expect(
        fileThumbnail("アイコン").querySelector("img")?.getAttribute("src")
      ).toBe(ICON);
      await clickSave();
      expect(pageCreates(requests)[0]?.values).toContainEqual({
        propertyId: "icon",
        type: "files",
        value: ICON,
      });
    });

    it("fills a files column from an image source without setting a cover", async () => {
      const filesOnly = imageRuntime(
        async () => Result.succeed({ images: { "main-image": ICON } }),
        {
          ...FORM,
          fieldSources: [
            { propertyId: "icon", source: "main-image", type: "files" },
          ],
        }
      );
      await render(filesOnly.runtime);
      await click(CHOOSE_ARTICLES);
      await clickSave();
      const [saved] = pageCreates(filesOnly.requests);
      expect(saved).toMatchObject({
        values: [{ propertyId: "icon", type: "files", value: ICON }],
      });
      expect(saved).not.toHaveProperty("coverUrl");
    });
  });

  it("shows field errors before sending malformed input", async () => {
    const { runtime, requests } = testRuntime();
    await render(runtime);
    await click(CHOOSE_ARTICLES);
    await edit("Title", "");
    await edit("タイトルのリンク", "javascript:bad()");
    await clickSave();
    expect(getInput("Title").getAttribute("aria-invalid")).toBe("true");
    expect(getInput("タイトルのリンク").getAttribute("aria-invalid")).toBe(
      "true"
    );
    expect(pageCreates(requests)).toHaveLength(0);
  });

  it("offers a verified destination link and stops popup resubmission after an unverified response", async () => {
    const databaseUrl = "https://www.notion.so/bookmarks";
    const { runtime, requests } = testRuntime({
      resolveDestinations: () => [
        {
          databaseId: DATABASE,
          dataSourceId: SOURCE_A,
          label: "記事一覧",
          url: databaseUrl,
        },
      ],
      respond: (request) =>
        request.action === "notionGetDatabaseSchema"
          ? Result.succeed(schema())
          : Result.succeed({ ...PAGE, url: "http://example.test/untrusted" }),
    });
    await render(runtime);
    await click(CHOOSE_ARTICLES);
    await edit("Title", "消えない入力");
    await clickSave();

    const { body } = dom.window.document;
    expect(body.textContent).toContain("保存先 記事一覧");
    expect(body.textContent).toContain("記事タイトル 消えない入力");
    expect(body.textContent).toContain(
      "別タブで確認するとポップアップが閉じます。二重保存を避けるため、記事がない場合だけ元の記事から保存し直してください。"
    );
    expect(body.querySelector('[role="alert"]')?.textContent).toBe(
      UNKNOWN_SAVE
    );
    expect(body.textContent).not.toContain("未作成を確認して再送");
    expect(body.querySelector("form")).toBeNull();
    await act(async () => {
      dom.window.document.activeElement?.dispatchEvent(
        new dom.window.KeyboardEvent("keydown", { bubbles: true, key: "Enter" })
      );
      dom.window.dispatchEvent(new dom.window.Event("online"));
      await flush(dom.window);
    });
    expect(pageCreates(requests)).toHaveLength(1);
    expect(runtime.openUrl).not.toHaveBeenCalled();
    await click("Notion で保存先を確認");
    expect(runtime.openUrl).toHaveBeenCalledWith(databaseUrl);
  });

  it("recovers the destination name on the unknown-outcome screen without resending the article", async () => {
    const baseOption = {
      databaseId: DATABASE,
      dataSourceId: SOURCE_A,
      label: "記事一覧",
    };
    let options = [baseOption];
    const { runtime, requests } = testRuntime({
      resolveDestinations: () => options,
      respond: (request) =>
        request.action === "notionGetDatabaseSchema"
          ? Result.succeed(schema())
          : Result.fail({ kind: "unknown-outcome" }),
    });
    await render(runtime);
    await click(CHOOSE_ARTICLES);
    await edit("Title", "送信した記事のタイトル");
    await clickSave();
    options = [];
    await replaceToken(runtime, "ntn_changed_connection_test");
    expect(dom.window.document.body.textContent).toContain("名称不明の保存先");
    expect(getButton("フォームを管理")).toBeDefined();

    options = [{ ...baseOption, label: "改名後の記事一覧" }];
    await click("再試行");
    expect(dom.window.document.body.textContent).toContain(
      "保存先 改名後の記事一覧"
    );
    expect(dom.window.document.body.textContent).toContain(
      "送信した記事のタイトル"
    );
    expect(pageCreates(requests)).toHaveLength(1);
  });

  it.each(["保存済みとして戻る", "未作成を確認して再送"])(
    "keeps the Options clip unsent until the user chooses %s",
    async (decision) => {
      const saveResult = vi
        .fn<() => unknown>()
        .mockReturnValue(Result.fail({ kind: "unknown-outcome" }));
      const { runtime, requests } = testRuntime({
        respond: (request) => {
          if (request.action === "notionGetDatabaseSchema") {
            return Result.succeed({
              ...schema(),
              databaseUrl: "https://example.test/unverified",
            });
          }
          return saveResult();
        },
      });
      await render(runtime, "options");
      await click(CHOOSE_ARTICLES);
      await edit("Title", "送信した記事");
      await clickSave();

      const { body } = dom.window.document;
      expect(body.querySelector('[role="alert"]')?.textContent).toBe(
        UNKNOWN_SAVE
      );
      expect(body.textContent).toContain(
        "Notion で保存先を検索し、この記事があるか確認してください。"
      );
      expect(body.textContent).toContain(
        "見つかったら「保存済みとして戻る」を選んでください。重複防止のため、なければ再送できます。"
      );
      expect(body.textContent).not.toContain("Notion で保存先を確認");
      saveResult.mockReturnValue(Result.succeed(PAGE));
      await act(async () => {
        dom.window.dispatchEvent(new dom.window.Event("online"));
        await flush(dom.window);
      });
      expect(pageCreates(requests)).toHaveLength(1);
      if (decision === "未作成を確認して再送") {
        await runtime.storageLocalRemove("notionApiToken");
        await click(decision);
        expect(notify.error).toHaveBeenCalledWith(
          expect.objectContaining({
            title: "Notion の連携トークンを設定してください。",
          })
        );
        await replaceToken(runtime, "ntn_recovered_for_test");
        expect(pageCreates(requests)).toHaveLength(1);
        expect(body.querySelector("form")).toBeNull();
      }
      await click(decision);
      if (decision === "保存済みとして戻る") {
        expect(pageCreates(requests)).toHaveLength(1);
        expect(getButton(CHOOSE_ARTICLES)).toBeDefined();
      } else {
        expect(pageCreates(requests)[1]).toMatchObject({
          title: "送信した記事",
          url: INITIAL_TAB.url,
        });
        expect(heading()).toBe("Notion に保存しました");
      }
    }
  );

  it("updates stale schema fields without repeating a POST or replacing the title and URL", async () => {
    let refreshed = false;
    const oldOptions = [{ id: "old", name: "旧状態" }];
    const currentOptions = [{ id: "new", name: "新状態" }];
    const { runtime, requests } = testRuntime({
      forms: [
        {
          ...FORM,
          defaults: [
            ...FORM.defaults,
            { propertyId: "state", type: "status", value: "old" },
          ],
        },
      ],
      respond: (request) => {
        if (request.action === "notionGetDatabaseSchema") {
          const options = refreshed ? currentOptions : oldOptions;
          return Result.succeed(
            schema(SOURCE_A, [
              { id: "state", name: "状態", options, type: "status" },
            ])
          );
        }
        refreshed = true;
        return Result.fail({ kind: "validation", propertyId: "state" });
      },
    });
    await render(runtime);
    await click(CHOOSE_ARTICLES);
    expect(getInput("状態").value).toBe("旧状態");
    await edit("Title", "維持するタイトル");
    await clickSave();
    expect(getInput("状態").value).toBe("");
    expect(dom.window.document.body.textContent).toContain(
      "入力内容を見直してください"
    );
    expect(getInput("Title").value).toBe("維持するタイトル");
    expect(getInput("タイトルのリンク").value).toBe(INITIAL_TAB.url);
    expect(pageCreates(requests)).toHaveLength(1);
  });

  it("retains the draft until the user reloads a changed revision and saves against the new revision", async () => {
    const { runtime, requests } = testRuntime({
      respond: (request) =>
        request.action === "notionGetDatabaseSchema"
          ? Result.succeed(
              schema(request.dataSourceId, [
                { id: "optional-url", name: "関連 URL", type: "url" },
              ])
            )
          : Result.succeed(PAGE),
    });
    await render(runtime);
    await click(CHOOSE_ARTICLES);
    await edit("Title", "自分の入力");
    await click("さらに1件のフィールド");
    await edit("関連 URL", "https://example.test/related");
    const latest = {
      ...FORM,
      dataSourceId: SOURCE_B,
      revision: 2,
    };
    await act(async () => {
      await runtime.storageLocalSet({ notionForms: [latest] });
      for (const listener of storageChangeListeners) {
        listener({ notionForms: { newValue: [latest] } }, "local");
      }
      await flush(dom.window);
    });
    expect(dom.window.document.body.textContent).toContain(
      "フォームが変更されました"
    );
    expect(getInput("Title").value).toBe("自分の入力");
    expect(saveButton().getAttribute("aria-disabled")).toBe("true");
    await click("フォームを再読み込み");
    expect(heading()).toBe("別の保存先");
    expect(getInput("Title").value).toBe("自分の入力");
    expect(getInput("関連 URL").value).toBe("https://example.test/related");
    expect(runtime.getActiveTab).toHaveBeenCalledTimes(1);
    await clickSave();
    expect(pageCreates(requests)).toHaveLength(1);
    expect(pageCreates(requests)[0]).toMatchObject({
      revision: 2,
      title: "自分の入力",
    });
  });
});

describe("Notion direct clip", () => {
  const NOTED_FORM: NotionForm = {
    ...FORM,
    dataSourceId: SOURCE_C,
    defaults: [
      ...FORM.defaults,
      { propertyId: "note", type: "rich_text", value: "メモ" },
    ],
    id: FORM_C,
  };

  it("opens the last used form with the title focused and resolves the forms its chips need", async () => {
    const resolveDestinations = vi.fn(
      (pairs: { databaseId: string; dataSourceId: string }[]) =>
        pairs.map((pair) => ({
          ...pair,
          label: pair.dataSourceId === SOURCE_B ? "別の保存先" : "記事一覧",
        }))
    );
    const { runtime } = testRuntime({
      forms: [FORM, SECOND_FORM, NOTED_FORM],
      lastFormId: FORM_B,
      resolveDestinations,
    });
    const search = focusSearchStandIn();
    await renderDirect(runtime);

    expect(heading()).toBe("別の保存先");
    expect(getInput("Title").value).toBe(INITIAL_TAB.title);
    expect(dom.window.document.activeElement).toBe(getInput("Title"));
    expect(saveButton().textContent).toBe("保存");
    expect(
      dom.window.document.getElementById(
        saveButton().getAttribute("aria-describedby") ?? ""
      )?.textContent
    ).toBe("別の保存先");
    expect(resolveDestinations.mock.calls).toEqual([
      [
        [
          { databaseId: DATABASE, dataSourceId: SOURCE_A },
          { databaseId: DATABASE, dataSourceId: SOURCE_B },
        ],
      ],
      [[{ databaseId: DATABASE, dataSourceId: SOURCE_C }]],
    ]);
    expect(notify.error).not.toHaveBeenCalled();

    await click("その他");
    expect(heading()).toBe("保存先を選択");
    expect(resolveDestinations).toHaveBeenLastCalledWith([
      { databaseId: DATABASE, dataSourceId: SOURCE_A },
      { databaseId: DATABASE, dataSourceId: SOURCE_B },
      { databaseId: DATABASE, dataSourceId: SOURCE_C },
    ]);
    expect(
      dom.window.document.querySelectorAll(".notion-form-row")
    ).toHaveLength(3);
    search.remove();
  });

  it("opens the only form when nothing is recorded", async () => {
    const { runtime } = testRuntime();
    await renderDirect(runtime);
    expect(heading()).toBe("記事一覧");
    expect(getInput("タイトルのリンク").value).toBe(INITIAL_TAB.url);
  });

  it("asks for a choice instead of switching forms when the recorded form is gone, then records the choice", async () => {
    const { requests, runtime } = testRuntime({
      forms: [FORM, SECOND_FORM],
      lastFormId: FORM_C,
    });
    await renderDirect(runtime);
    expect(heading()).toBe("保存先を選択");
    expect(requests).not.toHaveBeenCalled();
    expect(runtime.getActiveTab).not.toHaveBeenCalled();

    await click(CHOOSE_OTHER);
    expect(heading()).toBe("別の保存先");
    expect(
      dom.window.document.activeElement?.getAttribute("aria-pressed")
    ).toBe("true");
    expect(await runtime.storageLocalGet(["notionLastFormId"])).toEqual(
      Result.succeed({ notionLastFormId: FORM_B })
    );
  });

  it("asks for a choice when the last used form cannot be told apart from another", async () => {
    const { requests, runtime } = testRuntime({
      forms: [FORM, SECOND_FORM],
      lastFormId: FORM_A,
      resolveDestinations: (pairs) =>
        pairs.map((pair) => ({ ...pair, label: "記事一覧" })),
    });
    await renderDirect(runtime);
    expect(heading()).toBe("保存先を選択");
    expect(requests).not.toHaveBeenCalled();
    const rows = [
      ...dom.window.document.querySelectorAll<HTMLButtonElement>(
        ".notion-form-select"
      ),
    ];
    expect(rows.map((row) => row.disabled)).toEqual([true, true]);
  });

  it("shows the unconfigured state without a toast or a Notion request when the token is missing", async () => {
    const resolveDestinations = vi.fn(() => []);
    const { requests, runtime } = testRuntime({
      lastFormId: FORM_A,
      resolveDestinations,
      token: "",
    });
    await renderDirect(runtime);
    expect(getButton("設定を開く")).toBeDefined();
    expect(dom.window.document.querySelector("h2")).toBeNull();
    expect(requests).not.toHaveBeenCalled();
    expect(resolveDestinations).not.toHaveBeenCalled();
    expect(notify.error).not.toHaveBeenCalled();
  });

  it("keeps a startup load failure inside the pane and leaves the selector reachable", async () => {
    const schemaResponse = deferred<unknown>();
    const { runtime } = testRuntime({
      lastFormId: FORM_A,
      respond: () => schemaResponse.promise,
    });
    await renderDirect(runtime);
    await runtime.storageLocalRemove("notionApiToken");
    await act(async () => {
      schemaResponse.complete(Result.fail({ kind: "token-missing" }));
      await flush(dom.window);
    });
    expect(heading()).toBe("記事一覧");
    expect(dom.window.document.body.textContent).toContain(
      "Notion の連携トークンを設定してください。"
    );
    expect(notify.error).not.toHaveBeenCalled();
    await click("保存先を切り替え");
    expect(getButton(CHOOSE_ARTICLES)).toBeDefined();
  });

  it("says why destinations could not be resolved and opens the clip after a retry", async () => {
    let failure: NotionError | undefined = {
      kind: "rate-limited",
      status: 429,
    };
    const { runtime } = testRuntime({
      resolveDestinations: (pairs) =>
        failure
          ? Result.fail(failure)
          : pairs.map((pair) => ({ ...pair, label: "記事一覧" })),
    });
    await renderDirect(runtime);
    const { body } = dom.window.document;
    expect(body.textContent).toContain(
      "Notion の利用上限に達しました。時間をおいてお試しください。"
    );
    expect(body.textContent).not.toContain(
      "保存先を確認できないフォームがあります。"
    );
    expect(notify.error).not.toHaveBeenCalled();

    failure = undefined;
    await click("再試行");
    expect(heading()).toBe("記事一覧");
    expect(getInput("Title").value).toBe(INITIAL_TAB.title);
  });

  it("offers token settings and a retry when the destination fails to resolve during a clip", async () => {
    let failure: NotionError | undefined;
    const { requests, runtime } = testRuntime({
      resolveDestinations: (pairs) =>
        failure
          ? Result.fail(failure)
          : pairs.map((pair) => ({ ...pair, label: "記事一覧" })),
    });
    await renderDirect(runtime);
    await edit("Title", "維持するタイトル");
    failure = { kind: "unauthorized", status: 401 };
    await replaceToken(runtime, "ntn_revoked_for_test");

    expect(dom.window.document.body.textContent).toContain(
      "Notion の連携トークンを確認してください。"
    );
    expect(saveButton().getAttribute("aria-disabled")).toBe("true");
    expect(getButton("設定を開く")).toBeDefined();
    expect(saveButton().textContent).toBe("保存");
    expect(saveButton().hasAttribute("aria-label")).toBe(false);

    failure = undefined;
    await click("再試行");
    await clickSave();
    expect(pageCreates(requests)).toMatchObject([
      { title: "維持するタイトル" },
    ]);
  });

  it("shows the assignment under the destination when forms share a database", async () => {
    const { runtime } = testRuntime({
      forms: STATUS_FORMS,
      lastFormId: FORM_B,
      respond: (request) =>
        request.action === "notionGetDatabaseSchema"
          ? Result.succeed(schema(SOURCE_A, STATUS_COLUMNS))
          : Result.succeed(PAGE),
    });
    await renderDirect(runtime);
    expect(saveButton().textContent).toBe("保存");
    expect(destinationBlock()).toContain("状態 = 資料");
    expect(
      dom.window.document.querySelector(".notion-editor-footer")?.textContent
    ).not.toContain("状態 = 資料");
  });

  it("focuses the title field for a clip-intent launch that opens the clip", async () => {
    const { runtime } = testRuntime({ forms: [FORM] });
    const search = focusSearchStandIn();
    await renderDirect(runtime, { target: "notion-clip" });
    expect(dom.window.document.activeElement).toBe(getInput("Title"));
    search.remove();
  });

  it("leaves focus alone when a clip-intent launch shows the list, then focuses the selected chip after a choice", async () => {
    const { runtime } = testRuntime({ forms: [FORM, SECOND_FORM] });
    const search = focusSearchStandIn();
    await renderDirect(runtime, { target: "notion-clip" });
    expect(heading()).toBe("保存先を選択");
    expect(dom.window.document.activeElement).toBe(search);
    await click(CHOOSE_ARTICLES);
    expect(
      dom.window.document.activeElement?.getAttribute("aria-pressed")
    ).toBe("true");
    expect(dom.window.document.activeElement?.textContent).toContain(
      "記事一覧"
    );
    search.remove();
  });

  it("clips the tab fixed at launch instead of looking up the tab in view", async () => {
    const launched = {
      id: 42,
      title: "起動時の記事",
      url: "https://example.test/launched",
    };
    const { runtime } = testRuntime({
      getTab: async () => Result.succeed(launched),
    });
    await renderDirect(runtime, { target: "notion-clip" }, launched.id);
    expect(runtime.getTab).toHaveBeenCalledWith(launched.id);
    expect(runtime.getActiveTab).not.toHaveBeenCalled();
    expect(getInput("タイトルのリンク").value).toBe(launched.url);
    expect(getInput("Title").value).toBe(launched.title);
  });
});

describe("Notion clip hierarchy", () => {
  const CLOSE_WARNING = "ポップアップを閉じると、編集中の入力が消えます。";
  const closeNote = () =>
    dom.window.document.querySelector(".notion-close-note");

  async function pressEnterWithImplicitSubmission(input: HTMLInputElement) {
    await act(async () => {
      const allowed = input.dispatchEvent(
        new dom.window.KeyboardEvent("keydown", {
          bubbles: true,
          cancelable: true,
          key: "Enter",
        })
      );
      const defaultButton = input.form?.querySelector<HTMLButtonElement>(
        'button[type="submit"]'
      );
      if (allowed && defaultButton && !defaultButton.disabled) {
        defaultButton.click();
      }
      await flush(dom.window);
    });
  }

  async function renderOptionsClip(runtime: PopupRuntime) {
    await act(async () => {
      root.render(
        <NotionPane
          initialForm={FORM}
          navigate={navigate}
          notify={notify}
          onBack={noop}
          runtime={runtime}
          surface="options"
        />
      );
      await flush(dom.window);
    });
  }

  it("puts the destination with its switch button and the details at the top", async () => {
    const { runtime } = testRuntime({ forms: [FORM] });
    await renderDirect(runtime);
    const top = dom.window.document.querySelector(".notion-clip-destination");
    expect(
      top?.firstElementChild?.classList.contains("notion-clip-heading")
    ).toBe(true);
    const title = dom.window.document.querySelector("h2");
    expect(title?.textContent).toBe("記事一覧");
    const switchButton = getButton("保存先を切り替え");
    expect(switchButton.textContent).toBe("切り替え");
    expect(title?.nextElementSibling?.firstElementChild).toBe(switchButton);
    expect(switchButton.nextElementSibling).toBe(
      getButton("このフォームを編集")
    );
    expect(top?.contains(clipActionGroup())).toBe(false);
    expect(
      dom.window.document.querySelector("form")?.getAttribute("aria-labelledby")
    ).toBe(title?.id);
  });

  it("keeps the back label without an accessible-name override on the options surface", async () => {
    const { runtime } = testRuntime({ forms: [FORM] });
    await renderOptionsClip(runtime);
    const back = getButton("一覧に戻る");
    expect(back.textContent).toBe("一覧に戻る");
    expect(back.hasAttribute("aria-label")).toBe(false);
  });

  it("shows the shared-database assignment under the details at the top", async () => {
    const { runtime } = testRuntime({
      forms: STATUS_FORMS,
      lastFormId: FORM_B,
      respond: (request) =>
        request.action === "notionGetDatabaseSchema"
          ? Result.succeed(schema(SOURCE_A, STATUS_COLUMNS))
          : Result.succeed(PAGE),
    });
    await renderDirect(runtime);
    const hints = [
      ...dom.window.document.querySelectorAll(".notion-clip-destination .hint"),
    ].map((hint) => hint.textContent);
    expect(hints.at(-1)).toContain("状態 = 資料");
  });

  it("describes a save method only when it changes what is saved", async () => {
    const { runtime } = testRuntime({ forms: [FORM] });
    await renderDirect(runtime);
    expect(selectedClipAction()).toBe("リンクのみ");
    expect(clipActionDescriptionText("リンクのみ")).toBeUndefined();
    expect(clipActionDescriptionText("Web ページ")).toBeUndefined();
  });

  it("warns about closing only while the input differs from where it started", async () => {
    const { runtime } = testRuntime({ forms: [FORM] });
    await renderDirect(runtime);
    expect(closeNote()).toBeNull();
    await edit("Title", "変更したタイトル");
    expect(closeNote()?.textContent).toBe(CLOSE_WARNING);
    expect(closeNote()?.closest(".notion-editor-status")).not.toBeNull();
    await edit("Title", INITIAL_TAB.title);
    expect(closeNote()).toBeNull();
  });

  it("does not warn about closing when only the save method changes", async () => {
    const { runtime } = testRuntime({ forms: [FORM] });
    await renderDirect(runtime);
    await chooseClipAction("Web ページ");
    expect(selectedClipAction()).toBe("Web ページ");
    expect(closeNote()).toBeNull();
  });

  it("has no close warning on the options surface", async () => {
    const { runtime } = testRuntime({ forms: [FORM] });
    await renderOptionsClip(runtime);
    await edit("Title", "変更したタイトル");
    expect(closeNote()).toBeNull();
    expect(dom.window.document.body.textContent).not.toContain(CLOSE_WARNING);
  });

  it("saves when Enter is pressed in the focused title field", async () => {
    const { requests, runtime } = testRuntime({ forms: [FORM] });
    await renderDirect(runtime);
    const title = getInput("Title");
    expect(dom.window.document.activeElement).toBe(title);
    await pressEnterWithImplicitSubmission(title);
    expect(pageCreates(requests)).toHaveLength(1);
  });

  it("puts the caret at the end of the title when the title takes focus", async () => {
    const { runtime } = testRuntime({ forms: [FORM] });
    await renderDirect(runtime);
    const title = getInput("Title");
    expect(title.selectionStart).toBe(title.value.length);
    expect(title.selectionEnd).toBe(title.value.length);
  });

  it("focuses the title only once and not again when the save method changes", async () => {
    const { runtime } = testRuntime({ forms: [FORM] });
    await renderDirect(runtime);
    await chooseClipAction("Web ページ");
    const search = focusSearchStandIn();
    await edit("Title", "変更したタイトル");
    expect(dom.window.document.activeElement).toBe(search);
    search.remove();
  });

  it("waits for the pane to become active before moving focus to the title", async () => {
    const { runtime } = testRuntime({ forms: [FORM] });
    const search = focusSearchStandIn();
    const renderWith = async (isActive: boolean) => {
      await act(async () => {
        root.render(
          <NotionPane
            direct
            isActive={isActive}
            navigate={navigate}
            notify={notify}
            runtime={runtime}
            surface="popup"
          />
        );
        await flush(dom.window);
      });
    };
    await renderWith(false);
    expect(getInput("Title")).toBeDefined();
    expect(dom.window.document.activeElement).toBe(search);
    await renderWith(true);
    expect(dom.window.document.activeElement).toBe(getInput("Title"));
    search.remove();
  });
});

const RETRY_BUTTON = /^(再試行|フォームを再読み込み)$/u;
const UNKNOWN_SAVE =
  "保存結果は不明です。再度保存する前に Notion で確認してください。";
const REFUSAL_LEAD = "今回は再送できませんでした。";
const EXISTING_CHECK_FAILED =
  "既存ページを確認できなかったため、保存していません。もう一度保存すると確認し直します。";

function liveRegionsWith(text: string): HTMLElement[] {
  return Array.from(
    dom.window.document.querySelectorAll<HTMLElement>(
      '[role="alert"], [role="status"]'
    )
  ).filter((region) => region.textContent?.includes(text));
}

const UNKNOWN_OVERWRITE =
  "上書き結果は不明です。既存ページを開いて確認してください。";

describe("Notion existing page detection", () => {
  const DETECTING_FORM: NotionForm = {
    ...FORM,
    detectExistingPages: true,
    urlPropertyId: "source",
  };
  const URL_COLUMN = [
    { id: "source", name: "出典", type: "url" },
  ] satisfies NotionDatabaseSchema["properties"];
  const EXISTING_PAGE = {
    pageId: "5d2c8f0e-4f4b-4c0f-9a53-1c0f6f1f3a11",
    title: "保存済みの記事",
    url: "https://www.notion.so/existing",
  };
  const FOUND = { existing: [EXISTING_PAGE], more: false };
  const OVERWRITTEN_PAGE = { ...PAGE, update: "properties" };
  const LOOKUP_FAILED = "既存ページを確認できなかったため、保存していません。";

  type CreateRequest = Extract<NotionRequest, { action: "notionCreatePage" }>;
  type OverwriteRequest = Extract<
    NotionRequest,
    { action: "notionOverwritePage" }
  >;

  async function openDetectingClip(
    create: (request: CreateRequest) => unknown,
    overwrite: (request: OverwriteRequest) => unknown = () =>
      Result.succeed(OVERWRITTEN_PAGE),
    options: Pick<
      Parameters<typeof testRuntime>[0] & object,
      "forms" | "readArticle" | "readContent" | "resolveDestinations"
    > = {}
  ) {
    const context = testRuntime({
      forms: [DETECTING_FORM],
      ...options,
      respond: (request) => {
        switch (request.action) {
          case "notionGetDatabaseSchema":
            return Result.succeed({
              ...schema(SOURCE_A, URL_COLUMN),
              databaseUrl: "https://www.notion.so/database",
            });
          case "notionCreatePage":
            return create(request);
          case "notionOverwritePage":
            return overwrite(request);
          default:
            return Result.fail({ kind: "invalid-request" });
        }
      },
    });
    await render(context.runtime);
    await click(CHOOSE_ARTICLES);
    return context;
  }

  function pageText() {
    return dom.window.document.body.textContent ?? "";
  }

  async function pressEscape() {
    await act(async () => {
      dom.window.document.dispatchEvent(
        new dom.window.KeyboardEvent("keydown", {
          bubbles: true,
          cancelable: true,
          key: "Escape",
        })
      );
      await flush(dom.window);
    });
  }

  it("stops the save and shows one heading, the first match's title and two actions", async () => {
    const { requests, runtime } = await openDetectingClip(() =>
      Result.succeed(FOUND)
    );

    await clickSave();

    expect(heading()).toBe("記事一覧");
    const notice = dom.window.document.querySelector(
      '.notion-outcome-context[tabindex="-1"]'
    );
    expect(notice?.textContent).toBe("重複しています。上書きしますか？");
    expect(dom.window.document.activeElement).toBe(notice);
    expect(pageText()).toContain(EXISTING_PAGE.title);
    expect(pageText()).not.toContain(EXISTING_PAGE.url);
    expect(pageText()).not.toContain(INITIAL_TAB.url);
    expect(pageText()).not.toContain("まだ保存していません");
    const titled = dom.window.document.querySelector(".notion-existing-title");
    expect(titled?.textContent).toBe(EXISTING_PAGE.title);
    expect(titled?.getAttribute("title")).toBe(
      `${EXISTING_PAGE.title}\n${EXISTING_PAGE.url}`
    );
    expect(getButton("上書きする").className).toContain("btn-primary");
    expect(getButton("既存ページを開く").className).toContain("btn-outline");
    expect(getButton("入力に戻る").className).toContain("btn-ghost");
    expect(
      [...dom.window.document.querySelectorAll("button")].map(
        (button) => button.textContent
      )
    ).not.toContain("新規に保存");
    expect(pageText()).not.toContain("ほかに一致");
    expect(runtime.openUrl).not.toHaveBeenCalled();

    await click("既存ページを開く");

    expect(runtime.openUrl).toHaveBeenCalledWith(EXISTING_PAGE.url);
    expect(pageCreates(requests)).toHaveLength(1);
    expect(pageOverwrites(requests)).toHaveLength(0);
  });

  it("overwrites the first match with the kept input and reports it", async () => {
    const second = {
      pageId: "9b6d3a52-0b1d-4f6e-8d7c-2a1e5c4b7f22",
      title: "二件目",
      url: "https://www.notion.so/existing-second",
    };
    const { requests } = await openDetectingClip(() =>
      Result.succeed({ existing: [EXISTING_PAGE, second], more: false })
    );
    await edit("Title", "上書きする題");
    await clickSave();

    await click("上書きする");

    expect(heading()).toBe("上書きしました");
    expect(dom.window.document.activeElement?.tagName).toBe("H2");
    expect(pageCreates(requests)).toHaveLength(1);
    expect(pageOverwrites(requests)).toHaveLength(1);
    expect(pageOverwrites(requests)[0]).toMatchObject({
      pageId: EXISTING_PAGE.pageId,
      title: "上書きする題",
      url: INITIAL_TAB.url,
    });
    expect(pageOverwrites(requests)[0]).not.toHaveProperty("blocks");
  });

  it.each([
    {
      result: { ...PAGE, update: "none" },
      title: "更新する項目がありませんでした",
    },
    { result: { ...PAGE, update: "cover" }, title: "表紙のみ更新しました" },
    { result: PAGE, title: "更新内容は不明です" },
  ])(
    "shows $title and can open the existing page",
    async ({ result, title }) => {
      const { runtime } = await openDetectingClip(
        () => Result.succeed(FOUND),
        () => Result.succeed(result)
      );
      await clickSave();
      await click("上書きする");

      expect(heading()).toBe(title);
      await click("Notion で開く");
      expect(runtime.openUrl).toHaveBeenCalledWith(result.url);
    }
  );

  it("says the body is kept before overwriting a Web page", async () => {
    const { requests } = await openDetectingClip(
      () => Result.succeed(FOUND),
      () => Result.succeed(OVERWRITTEN_PAGE),
      {
        forms: [{ ...DETECTING_FORM, clipAction: "webpage-content" }],
        readArticle: async () => Result.succeed({ images: {} }),
        readContent: async () =>
          Result.succeed({
            blocks: [
              {
                paragraph: {
                  rich_text: [{ text: { content: "本文" }, type: "text" }],
                },
                type: "paragraph",
              },
            ],
            truncated: false,
          }),
      }
    );
    await clickSave();

    expect(dom.window.document.activeElement?.textContent).toBe(
      "重複しています。本文を残して上書きしますか？"
    );
    expect(pageOverwrites(requests)).toHaveLength(0);
    await click("上書きする");

    expect(heading()).toBe("上書きしました（本文はそのまま）");
    expect(pageOverwrites(requests)[0]).not.toHaveProperty("blocks");
  });

  it("does not send a second overwrite or leave the popup while one is running", async () => {
    let release: (value: unknown) => void = () => undefined;
    const pending = new Promise((resolve) => {
      release = resolve;
    });
    const { requests, runtime } = await openDetectingClip(
      () => Result.succeed({ ...FOUND, more: true }),
      () => pending
    );
    await clickSave();

    await click("上書きする");
    await click("上書きする");

    expect(getButton("上書きする").getAttribute("aria-disabled")).toBe("true");
    expect(pageText().split("上書き中")).toHaveLength(2);
    expect(getButton("入力に戻る").disabled).toBe(true);
    expect(getButton("既存ページを開く").disabled).toBe(true);
    expect(getButton("Notion の保存先を開く").disabled).toBe(true);
    await act(async () => {
      getButton("既存ページを開く").click();
      getButton("Notion の保存先を開く").click();
      await flush(dom.window);
    });
    expect(runtime.openUrl).not.toHaveBeenCalled();
    getButton("上書きする").focus();
    await pressEscape();
    expect(pageText()).toContain("重複しています。上書きしますか？");
    expect(dom.window.document.activeElement).toBe(getButton("上書きする"));
    expect(pageOverwrites(requests)).toHaveLength(1);

    await act(async () => {
      release(Result.succeed(OVERWRITTEN_PAGE));
      await flush(dom.window);
    });

    expect(heading()).toBe("上書きしました");
    expect(pageOverwrites(requests)).toHaveLength(1);
  });

  it.each([
    { beforeSwitch: true, timing: "before leaving" },
    { beforeSwitch: false, timing: "while away" },
  ])(
    "focuses only the existing-page button on return when the overwrite outcome became unknown $timing",
    async ({ beforeSwitch }) => {
      const pending = deferred<unknown>();
      const { runtime } = await openDetectingClip(
        () => Result.succeed(FOUND),
        () => pending.promise
      );
      const setPaneActive = async (isActive: boolean) => {
        await act(async () => {
          root.render(
            <NotionPane
              isActive={isActive}
              navigate={navigate}
              notify={notify}
              runtime={runtime}
              surface="popup"
            />
          );
          await flush(dom.window);
        });
      };
      const finishOverwrite = async () => {
        await act(async () => {
          pending.complete(Result.fail({ kind: "unknown-outcome" }));
          await flush(dom.window);
        });
      };
      await clickSave();
      await click("上書きする");
      if (beforeSwitch) {
        await finishOverwrite();
      }
      await setPaneActive(false);
      const search = focusSearchStandIn();
      if (!beforeSwitch) {
        await finishOverwrite();
      }
      expect(pageText()).toContain(UNKNOWN_OVERWRITE);
      expect(dom.window.document.activeElement).toBe(search);

      const focusTargets: (EventTarget | null)[] = [];
      const recordFocus = (event: FocusEvent) =>
        focusTargets.push(event.target);
      dom.window.document.addEventListener("focusin", recordFocus);
      try {
        await setPaneActive(true);
      } finally {
        dom.window.document.removeEventListener("focusin", recordFocus);
        search.remove();
      }
      const open = getButton("既存ページを開く");
      expect(dom.window.document.activeElement).toBe(open);
      expect(focusTargets).toEqual([open]);
    }
  );

  it.each([
    {
      error: { kind: "update-forbidden", status: 403 },
      message:
        "上書きには、Notion の連携に「コンテンツを更新」の権限が要ります。",
    },
    {
      error: { kind: "unknown-outcome" },
      message: UNKNOWN_OVERWRITE,
    },
    {
      error: { kind: "conflict", status: 409 },
      message: "変更が競合しました。再読み込みしてからお試しください。",
    },
    {
      error: { kind: "overloaded", status: 503 },
      message: "Notion が混み合っています。",
    },
    {
      error: { kind: "rate-limited", status: 429 },
      message: "Notion の利用上限に達しました。",
    },
  ] satisfies { error: NotionError; message: string }[])(
    "stays on the duplicate screen with the kept input when an overwrite fails with $error.kind",
    async ({ error, message }) => {
      const { requests } = await openDetectingClip(
        () => Result.succeed(FOUND),
        () => Result.fail(error)
      );
      await edit("Title", "残す入力");
      await clickSave();

      await click("上書きする");

      expect(pageText()).toContain(message);
      expect(pageText()).not.toContain("保存結果は不明です。");
      expect(pageText()).toContain("重複しています。上書きしますか？");
      expect(pageText()).toContain(EXISTING_PAGE.title);
      expect(getButton("上書きする").getAttribute("aria-disabled")).toBe(
        "false"
      );
      expect(pageOverwrites(requests)).toHaveLength(1);

      await click("入力に戻る");

      expect(getInput("Title").value).toBe("残す入力");
      expect(pageText()).not.toContain(message);
      expect(pageText()).not.toContain("保存結果は不明です。");
    }
  );

  it.each([
    { kind: "conflict", retry: true },
    { kind: "stale-form", retry: true },
    { kind: "stale-connection", retry: true },
    { kind: "not-found", retry: true },
  ] satisfies { kind: NotionError["kind"]; retry: boolean }[])(
    "offers the editor's recovery buttons when an overwrite fails with $kind",
    async ({ kind }) => {
      await openDetectingClip(
        () => Result.succeed(FOUND),
        () => Result.fail({ kind })
      );
      await clickSave();

      await click("上書きする");

      expect(pageText()).toContain("重複しています。上書きしますか？");
      expect(getButton(RETRY_BUTTON)).toBeTruthy();
      if (kind === "not-found") {
        expect(getButton("フォームを管理")).toBeTruthy();
      }
    }
  );

  it("reloads the form from the duplicate screen after a conflict and returns to the editor", async () => {
    const { requests } = await openDetectingClip(
      () => Result.succeed(FOUND),
      () => Result.fail({ kind: "conflict", status: 409 })
    );
    await edit("Title", "残す入力");
    await clickSave();
    await click("上書きする");
    const schemaReads = () =>
      requests.mock.calls.filter(
        ([request]) => request.action === "notionGetDatabaseSchema"
      ).length;
    const before = schemaReads();

    await click("フォームを再読み込み");

    expect(schemaReads()).toBeGreaterThan(before);
    expect(pageText()).not.toContain("重複しています。上書きしますか？");
    expect(getInput("Title").value).toBe("残す入力");
  });

  it("moves focus to the editor heading after a keyboard reload from the duplicate screen", async () => {
    await openDetectingClip(
      () => Result.succeed(FOUND),
      () => Result.fail({ kind: "conflict", status: 409 })
    );
    await clickSave();
    await click("上書きする");
    const reload = getButton("フォームを再読み込み");
    reload.focus();

    await act(async () => {
      reload.click();
      await flush(dom.window);
    });

    expect(pageText()).not.toContain("重複しています。上書きしますか？");
    expect(dom.window.document.activeElement?.tagName).toBe("H2");
  });

  it("keeps 上書きする enabled after a conflict and sends the same target again", async () => {
    const { requests } = await openDetectingClip(
      () => Result.succeed(FOUND),
      () => Result.fail({ kind: "conflict", status: 409 })
    );
    await clickSave();
    await click("上書きする");

    expect(getButton("上書きする").getAttribute("aria-disabled")).toBe("false");
    await click("上書きする");

    const sent = pageOverwrites(requests);
    expect(sent).toHaveLength(2);
    expect(sent[1]?.pageId).toBe(EXISTING_PAGE.pageId);
  });

  it.each([{ kind: "stale-connection" }, { kind: "stale-form" }] satisfies {
    kind: NotionError["kind"];
  }[])(
    "keeps the earlier unknown outcome when the resend is rejected with $kind before writing",
    async ({ kind }) => {
      let attempts = 0;
      const { requests } = await openDetectingClip(
        () => Result.succeed(FOUND),
        () => {
          attempts += 1;
          return Result.fail(
            attempts === 1 ? { kind: "unknown-outcome" } : { kind }
          );
        }
      );
      await clickSave();
      await click("上書きする");
      expect(pageText()).toContain(UNKNOWN_OVERWRITE);

      await click("上書きする");

      expect(pageOverwrites(requests)).toHaveLength(2);
      expect(pageText()).toContain(UNKNOWN_OVERWRITE);
      expect(pageText()).not.toContain(REFUSAL_LEAD);
      expect(() => getButton("フォームを再読み込み")).toThrow();
      expect(() => getButton("再試行")).toThrow();
    }
  );

  it.each([
    {
      error: { kind: "rate-limited", status: 429 },
      notice: "Notion の利用上限に達しました。",
    },
    {
      error: {
        kind: "rate-limited",
        rateLimitReason: "public_api_space_request_rate_limit",
        status: 429,
      },
      notice:
        "ワークスペース全体で利用上限に達しました。各連携の利用分は合算されます。",
    },
    {
      error: { kind: "overloaded", status: 529 },
      notice: "Notion が混み合っています。",
    },
    {
      error: { kind: "network" },
      notice: "Notion に接続できませんでした。",
    },
    {
      error: { kind: "invalid-response" },
      notice: "Notion の応答を読み取れませんでした。",
    },
  ] satisfies { error: NotionError; notice: string }[])(
    "keeps the earlier unknown outcome and adds the notice when the overwrite resend is refused with $error.kind",
    async ({ error, notice }) => {
      let attempts = 0;
      const { requests } = await openDetectingClip(
        () => Result.succeed(FOUND),
        () => {
          attempts += 1;
          return Result.fail(
            attempts === 1 ? { kind: "unknown-outcome" } : error
          );
        }
      );
      await clickSave();
      await click("上書きする");
      expect(pageText()).not.toContain(notice);

      await click("上書きする");

      expect(pageOverwrites(requests)).toHaveLength(2);
      expect(pageText()).toContain(UNKNOWN_OVERWRITE);
      expect(pageText()).toContain(notice);
      expect(pageText()).toContain(REFUSAL_LEAD);
      expect(pageText()).not.toContain(EXISTING_CHECK_FAILED);
      const regions = liveRegionsWith(notice);
      expect(regions).toHaveLength(1);
      expect(regions[0]?.getAttribute("role")).toBe("alert");
      expect(regions[0]?.textContent).toContain(UNKNOWN_OVERWRITE);
      expect(() => getButton("フォームを再読み込み")).toThrow();
      expect(() => getButton("再試行")).toThrow();
    }
  );

  it("drops the refusal notice once a later overwrite fails with something else", async () => {
    const outcomes: NotionError[] = [
      { kind: "unknown-outcome" },
      { kind: "rate-limited", status: 429 },
      { kind: "unknown-outcome" },
    ];
    let attempts = 0;
    await openDetectingClip(
      () => Result.succeed(FOUND),
      () => {
        attempts += 1;
        return Result.fail(outcomes[attempts - 1]);
      }
    );
    await clickSave();
    await click("上書きする");
    await click("上書きする");
    expect(pageText()).toContain("Notion の利用上限に達しました。");

    await click("上書きする");

    expect(pageText()).toContain(UNKNOWN_OVERWRITE);
    expect(pageText()).not.toContain("Notion の利用上限に達しました。");
  });

  it("shows the overwrite's unknown outcome over a form change that happened while waiting, without a reload button", async () => {
    let release: (value: unknown) => void = () => undefined;
    const pending = new Promise((resolve) => {
      release = resolve;
    });
    const { runtime } = await openDetectingClip(
      () => Result.succeed(FOUND),
      () => pending
    );
    await clickSave();
    await click("上書きする");
    const latest = { ...DETECTING_FORM, revision: 2 };
    await act(async () => {
      await runtime.storageLocalSet({ notionForms: [latest] });
      for (const listener of storageChangeListeners) {
        listener({ notionForms: { newValue: [latest] } }, "local");
      }
      await flush(dom.window);
    });

    await act(async () => {
      release(Result.fail({ kind: "unknown-outcome" }));
      await flush(dom.window);
    });

    expect(pageText()).toContain(UNKNOWN_OVERWRITE);
    expect(pageText()).not.toContain("フォームが変更されました");
    const open = getButton("既存ページを開く");
    expect(dom.window.document.activeElement).toBe(open);
    expect(open.disabled).toBe(false);
    expect(getButton("上書きする").getAttribute("aria-disabled")).toBe("true");
    expect(() => getButton("フォームを再読み込み")).toThrow();
    expect(() => getButton("再試行")).toThrow();
  });

  it("shows why the overwrite is unavailable when the form changed, and offers a reload", async () => {
    const { requests, runtime } = await openDetectingClip(() =>
      Result.succeed(FOUND)
    );
    await clickSave();
    const latest = { ...DETECTING_FORM, revision: 2 };

    await act(async () => {
      await runtime.storageLocalSet({ notionForms: [latest] });
      for (const listener of storageChangeListeners) {
        listener({ notionForms: { newValue: [latest] } }, "local");
      }
      await flush(dom.window);
    });

    expect(pageText()).toContain("重複しています。上書きしますか？");
    expect(pageText()).toContain("フォームが変更されました");
    expect(getButton("上書きする").getAttribute("aria-disabled")).toBe("true");
    await click("上書きする");
    expect(pageOverwrites(requests)).toHaveLength(0);

    await click("フォームを再読み込み");

    expect(pageText()).not.toContain("重複しています。上書きしますか？");
  });

  it("shows why the overwrite is unavailable when the destination is lost, and offers the form settings", async () => {
    const destination: { listed: boolean } = { listed: true };
    const { requests, runtime } = await openDetectingClip(
      () => Result.succeed(FOUND),
      () => Result.succeed(PAGE),
      {
        resolveDestinations: (pairs) =>
          destination.listed
            ? pairs.map((pair) => ({ ...pair, label: "記事一覧" }))
            : [],
      }
    );
    await clickSave();
    destination.listed = false;

    await replaceToken(runtime, "ntn_changed_connection_test");

    expect(pageText()).toContain("重複しています。上書きしますか？");
    expect(getButton("上書きする").getAttribute("aria-disabled")).toBe("true");
    expect(pageText()).toContain(
      "この保存先を利用できません。フォームの保存先を確認してください。"
    );
    expect(getButton("フォームを管理")).toBeTruthy();
    await click("上書きする");
    expect(pageOverwrites(requests)).toHaveLength(0);
  });

  it("offers the token settings when the integration cannot update content", async () => {
    await openDetectingClip(
      () => Result.succeed(FOUND),
      () => Result.fail({ kind: "update-forbidden", status: 403 })
    );
    await clickSave();

    await click("上書きする");
    await click("設定を開く");

    expect(navigate).toHaveBeenCalledWith("pane-notion", {
      focus: "notion-token",
      surface: "options",
    });
  });

  it("returns to the editor with the message when the existing page is gone, and saving again checks for duplicates", async () => {
    let creates = 0;
    const { requests } = await openDetectingClip(
      () => {
        creates += 1;
        return Result.succeed(creates === 1 ? FOUND : PAGE);
      },
      () => Result.fail({ kind: "page-not-found", status: 404 })
    );
    await edit("Title", "残す入力");
    await clickSave();

    await click("上書きする");

    expect(pageText()).toContain(
      "既存ページが見つかりません。もう一度保存してください。"
    );
    expect(pageText()).not.toContain("重複しています。上書きしますか？");
    expect(getInput("Title").value).toBe("残す入力");
    expect(dom.window.document.activeElement?.tagName).toBe("H2");

    await clickSave();

    expect(heading()).toBe("Notion に保存しました");
    expect(pageCreates(requests)).toHaveLength(2);
    expect(pageOverwrites(requests)).toHaveLength(1);
  });

  it("returns to the kept input with the close button and checks again when saving with another URL", async () => {
    const { requests } = await openDetectingClip((request) =>
      Result.succeed(request.url === INITIAL_TAB.url ? FOUND : PAGE)
    );
    await edit("Title", "残す入力");
    await clickSave();

    await click("入力に戻る");

    expect(dom.window.document.activeElement?.tagName).toBe("H2");
    expect(getInput("Title").value).toBe("残す入力");
    expect(pageText()).not.toContain(EXISTING_PAGE.title);

    await edit("出典", "https://example.test/another");
    await clickSave();

    expect(heading()).toBe("Notion に保存しました");
    expect(pageCreates(requests)).toHaveLength(2);
    expect(pageCreates(requests)[1]).toMatchObject({
      url: "https://example.test/another",
    });
    expect(pageOverwrites(requests)).toHaveLength(0);
  });

  it("returns to the kept input with Escape", async () => {
    await openDetectingClip(() => Result.succeed(FOUND));
    await edit("Title", "残す入力");
    await clickSave();

    await pressEscape();

    expect(dom.window.document.activeElement?.tagName).toBe("H2");
    expect(getInput("Title").value).toBe("残す入力");
    expect(pageText()).not.toContain("重複しています。上書きしますか？");
  });

  it("leaves Escape inside a menu or dialog to that popup", async () => {
    await openDetectingClip(() => Result.succeed(FOUND));
    await clickSave();
    const menu = dom.window.document.createElement("div");
    menu.setAttribute("role", "menu");
    dom.window.document.body.append(menu);

    await act(async () => {
      menu.dispatchEvent(
        new dom.window.KeyboardEvent("keydown", {
          bubbles: true,
          cancelable: true,
          key: "Escape",
        })
      );
      await flush(dom.window);
    });
    menu.remove();

    expect(pageText()).toContain("重複しています。上書きしますか？");
  });

  it("shows only the first match, notes the others and opens the destination", async () => {
    const second = {
      pageId: "9b6d3a52-0b1d-4f6e-8d7c-2a1e5c4b7f22",
      title: " ",
      url: "https://www.notion.so/existing-second",
    };
    const { runtime } = await openDetectingClip(() =>
      Result.succeed({ existing: [EXISTING_PAGE, second], more: true })
    );

    await clickSave();

    expect(pageText()).toContain(EXISTING_PAGE.title);
    expect(pageText()).not.toContain("無題");
    expect(pageText()).toContain(
      "ほかに一致するページがあります。上書きするのは、最後に編集した 1 件です。"
    );
    expect(pageText()).not.toContain("Notion の保存先で確認してください");
    await click("Notion の保存先を開く");
    expect(runtime.openUrl).toHaveBeenCalledWith(
      "https://www.notion.so/database"
    );
  });

  it("keeps the input and says nothing was saved when the lookup fails, then checks again on the next save", async () => {
    let attempts = 0;
    const { requests } = await openDetectingClip(() => {
      attempts += 1;
      return attempts === 1
        ? Result.fail({ kind: "network", step: "existing-pages" })
        : Result.succeed(PAGE);
    });
    await edit("Title", "残す入力");

    await clickSave();

    expect(pageText()).toContain("Notion に接続できませんでした。");
    expect(pageText()).toContain(LOOKUP_FAILED);
    expect(getInput("Title").value).toBe("残す入力");
    expect(heading()).toBe("記事一覧");

    await clickSave();

    expect(heading()).toBe("Notion に保存しました");
    expect(pageCreates(requests)).toHaveLength(2);
  });

  it("checks again when an unknown outcome is resent and shows the page the earlier request created", async () => {
    let attempts = 0;
    const context = testRuntime({
      forms: [DETECTING_FORM],
      respond: (request) => {
        if (request.action === "notionGetDatabaseSchema") {
          return Result.succeed(schema(SOURCE_A, URL_COLUMN));
        }
        attempts += 1;
        return attempts === 1
          ? Result.fail({ kind: "unknown-outcome" })
          : Result.succeed(FOUND);
      },
    });
    await render(context.runtime, "options");
    await click(CHOOSE_ARTICLES);
    await clickSave();

    await click("未作成を確認して再送");

    expect(pageText()).toContain(EXISTING_PAGE.title);
    expect(pageText()).not.toContain("保存結果は不明です。");
    expect(pageCreates(context.requests)).toHaveLength(2);
  });

  it.each([
    {
      error: { kind: "rate-limited", status: 429 },
      notice: "Notion の利用上限に達しました。",
    },
    {
      error: { kind: "overloaded", status: 529 },
      notice: "Notion が混み合っています。",
    },
    {
      error: { kind: "network" },
      notice: "Notion に接続できませんでした。",
    },
    {
      error: { kind: "invalid-response" },
      notice: "Notion の応答を読み取れませんでした。",
    },
  ] satisfies { error: NotionError; notice: string }[])(
    "keeps the unknown outcome and adds the notice when the resend is refused with $error.kind",
    async ({ error, notice }) => {
      let attempts = 0;
      const context = testRuntime({
        forms: [DETECTING_FORM],
        respond: (request) => {
          if (request.action === "notionGetDatabaseSchema") {
            return Result.succeed(schema(SOURCE_A, URL_COLUMN));
          }
          attempts += 1;
          return Result.fail(
            attempts === 1 ? { kind: "unknown-outcome" } : error
          );
        },
      });
      await render(context.runtime, "options");
      await click(CHOOSE_ARTICLES);
      await clickSave();
      expect(pageText()).not.toContain(notice);
      const [warning] = liveRegionsWith(UNKNOWN_SAVE);
      expect(warning).toBeDefined();

      await click("未作成を確認して再送");

      expect(pageCreates(context.requests)).toHaveLength(2);
      expect(pageText()).toContain(UNKNOWN_SAVE);
      expect(pageText()).toContain(notice);
      expect(pageText()).toContain(REFUSAL_LEAD);
      expect(pageText()).not.toContain(EXISTING_CHECK_FAILED);
      const regions = liveRegionsWith(notice);
      expect(regions).toHaveLength(1);
      expect(regions[0]?.getAttribute("role")).toBe("alert");
      expect(regions[0]?.textContent).toContain(UNKNOWN_SAVE);
      expect(regions[0]).toBe(warning);
      expect(warning?.isConnected).toBe(true);
      expect(getButton("未作成を確認して再送")).toBeTruthy();
    }
  );

  it("does not explain a failed lookup on a resend as if the earlier save had not happened", async () => {
    let attempts = 0;
    const context = testRuntime({
      forms: [DETECTING_FORM],
      respond: (request) => {
        if (request.action === "notionGetDatabaseSchema") {
          return Result.succeed(schema(SOURCE_A, URL_COLUMN));
        }
        attempts += 1;
        return Result.fail(
          attempts === 1
            ? { kind: "unknown-outcome" }
            : { kind: "network", step: "existing-pages" }
        );
      },
    });
    await render(context.runtime, "options");
    await click(CHOOSE_ARTICLES);
    await clickSave();

    await click("未作成を確認して再送");

    expect(pageText()).toContain(UNKNOWN_SAVE);
    expect(pageText()).toContain(REFUSAL_LEAD);
    expect(pageText()).not.toContain(EXISTING_CHECK_FAILED);
    expect(pageText()).not.toContain(LOOKUP_FAILED);
  });

  it("does not add the lookup explanation to a failure of the save itself", async () => {
    await openDetectingClip(() => Result.fail({ kind: "network" }));

    await clickSave();

    expect(pageText()).toContain("Notion に接続できませんでした。");
    expect(pageText()).not.toContain(LOOKUP_FAILED);
  });
});
