import { Result } from "@praha/byethrow";
import { act } from "react";
import { describe, expect, it } from "vite-plus/test";
import type { PopupRuntime } from "@/popup/runtime";
import {
  NOTION_PROTOCOL_VERSION,
  type NotionDatabaseSchema,
  type NotionForm,
  type NotionRequest,
} from "@/schemas/notion";
import { flush } from "../helpers/async";

import {
  CHOOSE_ARTICLES,
  chooseFieldFromMenu,
  chooseMenuItem,
  click,
  clickSave,
  DATABASE,
  deferred,
  dom,
  edit,
  FORM,
  getButton,
  getInput,
  MORE_FIELDS,
  openRow,
  PAGE,
  pageCreates,
  registerNotionPaneFixture,
  render,
  renderFormEditor,
  SOURCE_A,
  testRuntime,
} from "./notion_pane_fixture";

registerNotionPaneFixture();

describe("Notion option creation", () => {
  const tagOptions = [{ id: "keep", name: "残すタグ" }];
  const baseColumns = [
    { id: "title", name: "Title", type: "title" },
    { id: "tags", name: "タグ", options: tagOptions, type: "multi_select" },
    {
      id: "category",
      name: "カテゴリ",
      options: [{ id: "cat-a", name: "既存カテゴリ" }],
      type: "select",
    },
    {
      id: "state",
      name: "状態",
      options: [{ id: "unread-id", name: "未読" }],
      type: "status",
    },
  ] satisfies NotionDatabaseSchema["properties"];
  const optionsForm: NotionForm = {
    ...FORM,
    defaults: [
      ...FORM.defaults,
      { propertyId: "tags", type: "multi_select", value: ["keep"] },
      { propertyId: "category", type: "select", value: "cat-a" },
      { propertyId: "state", type: "status", value: "unread-id" },
    ],
  };
  const NEW_TAG = "新タグ";
  const NEW_OPTION_ID = "created-option-id";

  function withNewOption(
    propertyId: string,
    name: string
  ): NotionDatabaseSchema["properties"] {
    return baseColumns.map((column) =>
      column.id === propertyId && "options" in column
        ? {
            ...column,
            options: [...column.options, { id: NEW_OPTION_ID, name }],
          }
        : column
    );
  }

  function creations(requests: ReturnType<typeof testRuntime>["requests"]) {
    return requests.mock.calls.flatMap(([request]) =>
      request.action === "notionCreateOption" ? [request] : []
    );
  }

  function optionRuntime(
    onCreate: (
      request: Extract<NotionRequest, { action: "notionCreateOption" }>
    ) => unknown = (request) =>
      Result.succeed({
        optionId: NEW_OPTION_ID,
        properties: withNewOption(request.propertyId, request.name),
      }),
    form: NotionForm = optionsForm,
    properties: NotionDatabaseSchema["properties"] = baseColumns
  ) {
    return testRuntime({
      forms: [form],
      respond: (request) => {
        switch (request.action) {
          case "notionGetDatabaseSchema":
            return Result.succeed({
              databaseId: DATABASE,
              dataSourceId: request.dataSourceId,
              properties,
            });
          case "notionCreateOption":
            return onCreate(request);
          case "notionMutateForm":
            return Result.succeed([form]);
          default:
            return Result.succeed(PAGE);
        }
      },
    });
  }

  async function typeInto(label: string, text: string) {
    const input = getInput(label);
    await act(async () => {
      input.focus();
      Object.getOwnPropertyDescriptor(
        dom.window.HTMLInputElement.prototype,
        "value"
      )?.set?.call(input, text);
      input.dispatchEvent(
        new dom.window.InputEvent("input", {
          bubbles: true,
          data: text,
          inputType: "insertText",
        })
      );
      await flush(dom.window);
    });
  }

  async function pressEnter(label: string) {
    await act(async () => {
      getInput(label).dispatchEvent(
        new dom.window.KeyboardEvent("keydown", {
          bubbles: true,
          cancelable: true,
          key: "Enter",
        })
      );
      await flush(dom.window);
    });
  }

  async function requestCreation(label: string, name: string) {
    await typeInto(label, name);
    await pressEnter(label);
  }

  const bodyText = () => dom.window.document.body.textContent ?? "";
  const confirmText = (name: string) =>
    `「${name}」を選択肢として Notion に追加します。`;
  const createRows = () =>
    dom.window.document.querySelectorAll(".mbu-choice-select-create");

  async function openClipEditor(runtime: PopupRuntime) {
    await render(runtime);
    await click(CHOOSE_ARTICLES);
  }

  it("asks for confirmation before sending anything, and cancelling sends nothing", async () => {
    const { requests, runtime } = optionRuntime();
    await openClipEditor(runtime);
    await requestCreation("タグ", NEW_TAG);
    expect(bodyText()).toContain(confirmText(NEW_TAG));
    expect(creations(requests)).toHaveLength(0);
    expect(dom.window.document.activeElement).toBe(getButton("追加する"));
    await click("キャンセル");
    expect(bodyText()).not.toContain(confirmText(NEW_TAG));
    expect(creations(requests)).toHaveLength(0);
    expect(dom.window.document.activeElement).toBe(getInput("タグ"));
  });

  it("does not ask for confirmation when the input only loses focus", async () => {
    const { requests, runtime } = optionRuntime();
    await openClipEditor(runtime);
    await typeInto("タグ", NEW_TAG);
    await act(async () => {
      getInput("タグ").blur();
      await flush(dom.window);
    });
    expect(bodyText()).not.toContain(confirmText(NEW_TAG));
    expect(creations(requests)).toHaveLength(0);
  });

  it("adds a new tag to the selection and saves its id with the page", async () => {
    const { requests, runtime } = optionRuntime();
    await openClipEditor(runtime);
    await requestCreation("タグ", NEW_TAG);
    await click("追加する");
    expect(creations(requests)).toEqual([
      {
        action: "notionCreateOption",
        databaseId: DATABASE,
        dataSourceId: SOURCE_A,
        name: NEW_TAG,
        propertyId: "tags",
        version: NOTION_PROTOCOL_VERSION,
      },
    ]);
    expect(bodyText()).not.toContain(confirmText(NEW_TAG));
    expect(getButton(`「${NEW_TAG}」を解除`)).toBeDefined();
    expect(getButton("「残すタグ」を解除")).toBeDefined();
    expect(dom.window.document.activeElement).toBe(getInput("タグ"));
    await clickSave();
    expect(pageCreates(requests)).toMatchObject([
      {
        values: expect.arrayContaining([
          {
            propertyId: "tags",
            type: "multi_select",
            value: ["keep", NEW_OPTION_ID],
          },
        ]),
      },
    ]);
  });

  it("focuses the field that blocks saving when an earlier option name is invalid", async () => {
    const { requests, runtime } = optionRuntime(
      undefined,
      {
        ...optionsForm,
        fieldSources: [
          { propertyId: "reference", source: "none", type: "url" },
        ],
      },
      [...baseColumns, { id: "reference", name: "出典", type: "url" }]
    );
    await openClipEditor(runtime);
    await requestCreation("タグ", "新,タグ");
    expect(bodyText()).toContain("選択肢の名前に「,」は使えません。");
    await edit("出典", "invalid");
    await clickSave();

    expect(dom.window.document.activeElement).toBe(getInput("出典"));
    expect(pageCreates(requests)).toHaveLength(0);
  });

  it("selects the created option of a select field", async () => {
    const { requests, runtime } = optionRuntime();
    await openClipEditor(runtime);
    await requestCreation("カテゴリ", "新カテゴリ");
    await click("追加する");
    expect(creations(requests)).toMatchObject([
      { name: "新カテゴリ", propertyId: "category" },
    ]);
    expect(getInput("カテゴリ").value).toBe("新カテゴリ");
    await clickSave();
    expect(pageCreates(requests)).toMatchObject([
      {
        values: expect.arrayContaining([
          { propertyId: "category", type: "select", value: NEW_OPTION_ID },
        ]),
      },
    ]);
  });

  it("creates from the collapsed extra fields too", async () => {
    const { requests, runtime } = optionRuntime(undefined, FORM);
    await openClipEditor(runtime);
    await click(MORE_FIELDS);
    await requestCreation("タグ", NEW_TAG);
    await click("追加する");
    expect(creations(requests)).toHaveLength(1);
    expect(getButton(`「${NEW_TAG}」を解除`)).toBeDefined();
  });

  it("keeps the confirmation and the value when creation fails, and allows a retry", async () => {
    let attempts = 0;
    const { requests, runtime } = optionRuntime((request) => {
      attempts += 1;
      return attempts === 1
        ? Result.fail({ kind: "forbidden" })
        : Result.succeed({
            optionId: NEW_OPTION_ID,
            properties: withNewOption(request.propertyId, request.name),
          });
    });
    await openClipEditor(runtime);
    await requestCreation("タグ", NEW_TAG);
    await click("追加する");
    const alerts = [
      ...dom.window.document.querySelectorAll(
        ".notion-option-confirm [role='alert']"
      ),
    ];
    expect(alerts.map((alert) => alert.textContent)).toEqual([
      "Notion の権限と保存先の共有設定を確認してください。",
    ]);
    expect(bodyText()).toContain(confirmText(NEW_TAG));
    expect(() => getButton(`「${NEW_TAG}」を解除`)).toThrow();
    expect(getButton("「残すタグ」を解除")).toBeDefined();
    await click("追加する");
    expect(creations(requests)).toHaveLength(2);
    expect(bodyText()).not.toContain(confirmText(NEW_TAG));
    expect(getButton(`「${NEW_TAG}」を解除`)).toBeDefined();
  });

  it("rejects a name with a comma without confirming or sending", async () => {
    const { requests, runtime } = optionRuntime();
    await openClipEditor(runtime);
    await requestCreation("タグ", "a,b");
    expect(createRows().length).toBeLessThanOrEqual(1);
    const alerts = [
      ...dom.window.document.querySelectorAll("[role='alert']"),
    ].map((alert) => alert.textContent);
    expect(alerts).toContain("選択肢の名前に「,」は使えません。");
    expect(bodyText()).not.toContain("を選択肢として Notion に追加します");
    expect(creations(requests)).toHaveLength(0);
  });

  it("never offers creation on a status field", async () => {
    const { runtime } = optionRuntime();
    await openClipEditor(runtime);
    await typeInto("状態", "新しい状態");
    expect(createRows()).toHaveLength(0);
    await typeInto("カテゴリ", "新しい状態");
    expect(createRows()).toHaveLength(1);
  });

  it("keeps edits made to other fields while the creation is pending", async () => {
    const pending = deferred<unknown>();
    const { runtime } = optionRuntime(() => pending.promise);
    await openClipEditor(runtime);
    await requestCreation("タグ", NEW_TAG);
    await click("追加する");
    expect(dom.window.document.body.textContent).toContain(
      "選択肢を追加しています"
    );
    expect(getButton("追加する").getAttribute("aria-disabled")).toBe("true");
    await edit("Title", "待機中に編集したタイトル");
    await act(async () => {
      pending.complete(
        Result.succeed({
          optionId: NEW_OPTION_ID,
          properties: withNewOption("tags", NEW_TAG),
        })
      );
      await flush(dom.window);
    });
    expect(getInput("Title").value).toBe("待機中に編集したタイトル");
    expect(getButton(`「${NEW_TAG}」を解除`)).toBeDefined();
  });

  it("does not apply a result that arrives after returning to the form list", async () => {
    const pending = deferred<unknown>();
    const { requests, runtime } = optionRuntime(() => pending.promise);
    await openClipEditor(runtime);
    await requestCreation("タグ", NEW_TAG);
    await click("追加する");
    await click("保存先を切り替え");
    await act(async () => {
      pending.complete(
        Result.succeed({
          optionId: NEW_OPTION_ID,
          properties: withNewOption("tags", NEW_TAG),
        })
      );
      await flush(dom.window);
    });
    await click(CHOOSE_ARTICLES);
    expect(() => getButton(`「${NEW_TAG}」を解除`)).toThrow();
    expect(creations(requests)).toHaveLength(1);
  });

  describe("in the form editor", () => {
    const fixedForm: NotionForm = {
      ...optionsForm,
      fieldSettings: [{ propertyId: "category", required: true }],
    };

    function savedDefaults(
      requests: ReturnType<typeof testRuntime>["requests"]
    ) {
      const mutation = requests.mock.calls
        .map(([request]) => request)
        .flatMap((request) =>
          request.action === "notionMutateForm" ? [request.mutation] : []
        )
        .at(-1);
      if (mutation?.operation !== "update") {
        throw new Error("Form was not saved");
      }
      return mutation.form.defaults;
    }

    it("saves the created option as the fixed value", async () => {
      const { requests, runtime } = optionRuntime(undefined, fixedForm);
      await renderFormEditor(runtime, fixedForm);
      await openRow("カテゴリ");
      await requestCreation("カテゴリ", "新カテゴリ");
      expect(creations(requests)).toHaveLength(0);
      await click("追加する");
      expect(creations(requests)).toMatchObject([
        { name: "新カテゴリ", propertyId: "category" },
      ]);
      await click("フォームを保存");
      expect(savedDefaults(requests)).toContainEqual({
        propertyId: "category",
        type: "select",
        value: NEW_OPTION_ID,
      });
    });

    it("does not mark the fixed-value label as required", async () => {
      const { runtime } = optionRuntime(undefined, fixedForm);
      await renderFormEditor(runtime, fixedForm);
      await openRow("カテゴリ");
      const labels = [
        ...dom.window.document.querySelectorAll(".notion-row-panel label"),
      ].map((label) => label.textContent?.trim());
      expect(labels).toContain("カテゴリ");
      expect(labels).not.toContain("カテゴリ *");
    });

    describe("columns assigned only by a stored default", () => {
      const legacyForm: NotionForm = {
        ...FORM,
        defaults: [
          ...FORM.defaults,
          { propertyId: "tags", type: "multi_select", value: ["keep"] },
          { propertyId: "category", type: "select", value: "cat-a" },
        ],
        fieldSettings: [
          { hidden: true, propertyId: "category" },
          { propertyId: "tags", required: true },
        ],
      };

      const lastMutation = (
        requests: ReturnType<typeof testRuntime>["requests"]
      ) => {
        const mutation = requests.mock.calls
          .map(([request]) => request)
          .flatMap((request) =>
            request.action === "notionMutateForm" ? [request.mutation] : []
          )
          .at(-1);
        if (mutation?.operation !== "update") {
          throw new Error("Form was not saved");
        }
        return mutation.form;
      };

      const rowNames = () =>
        [...dom.window.document.querySelectorAll(".notion-row-name")].map(
          (element) => element.textContent
        );

      const chooseSource = async (name: string, label: string) => {
        await click(`「${name}」の値の取得元`);
        const option = [
          ...dom.window.document.querySelectorAll<HTMLElement>(
            '[role="option"]'
          ),
        ].find((item) => item.textContent?.trim().startsWith(label));
        if (!option) {
          throw new Error(`Source option not found: ${label}`);
        }
        await act(async () => {
          option.dispatchEvent(
            new dom.window.MouseEvent("mousemove", { bubbles: true })
          );
          await flush(dom.window);
          option.click();
          await flush(dom.window);
        });
      };

      const startCreation = async (runtime: PopupRuntime) => {
        await renderFormEditor(runtime, legacyForm);
        await openRow("カテゴリ");
        await requestCreation("カテゴリ", "新カテゴリ");
        await click("追加する");
      };

      const completeCreation = async (pending: {
        complete: (value: unknown) => void;
      }) => {
        await act(async () => {
          pending.complete(
            Result.succeed({
              optionId: NEW_OPTION_ID,
              properties: withNewOption("category", "新カテゴリ"),
            })
          );
          await flush(dom.window);
        });
      };

      const expectSavedWithoutStaleCategory = async (
        requests: ReturnType<typeof testRuntime>["requests"]
      ) => {
        await click("フォームを保存");
        const saved = lastMutation(requests);
        expect(
          saved.defaults.map(({ propertyId }) => propertyId)
        ).not.toContain("category");
        for (const entry of saved.defaults) {
          const source = saved.fieldSources?.find(
            ({ propertyId }) => propertyId === entry.propertyId
          );
          expect(source === undefined || source.source === "fixed").toBe(true);
        }
      };

      it("keeps the row and its settings when the last chip is removed", async () => {
        const { requests, runtime } = optionRuntime(undefined, legacyForm);
        await renderFormEditor(runtime, legacyForm);
        await openRow("タグ");
        await click("「残すタグ」を解除");
        expect(getButton("「タグ」の編集欄")).toBeDefined();
        expect(getInput("タグ").disabled).toBe(false);
        await typeInto("タグ", "残");
        await pressEnter("タグ");
        expect(getButton("「残すタグ」を解除")).toBeDefined();
        await click("「残すタグ」を解除");
        await requestCreation("タグ", NEW_TAG);
        await click("追加する");
        expect(getButton(`「${NEW_TAG}」を解除`)).toBeDefined();
        await click(`「${NEW_TAG}」を解除`);
        expect(getButton("「タグ」の編集欄")).toBeDefined();
        await click("フォームを保存");
        const saved = lastMutation(requests);
        expect(saved.fieldSources).toEqual([
          { propertyId: "tags", source: "fixed", type: "multi_select" },
        ]);
        expect(
          saved.defaults.map(({ propertyId }) => propertyId)
        ).not.toContain("tags");
        expect(saved.fieldSettings).toEqual([
          { hidden: true, propertyId: "category" },
          { propertyId: "tags", required: true },
        ]);
      });

      it("does not add a source to a form whose values were not touched", async () => {
        const { requests, runtime } = optionRuntime(undefined, legacyForm);
        await renderFormEditor(runtime, legacyForm);
        await openRow("Title");
        await edit("取得できない場合のタイトル", "別のタイトル");
        await click("フォームを保存");
        expect(lastMutation(requests).fieldSources).toBeUndefined();
      });

      it("ignores a created option when the source was switched to none meanwhile", async () => {
        const pending = deferred<unknown>();
        const { requests, runtime } = optionRuntime(
          () => pending.promise,
          legacyForm
        );
        await startCreation(runtime);
        await chooseSource("カテゴリ", "未選択");
        await completeCreation(pending);
        await expectSavedWithoutStaleCategory(requests);
        expect(lastMutation(requests).fieldSources).toContainEqual({
          propertyId: "category",
          source: "none",
          type: "select",
        });
      });

      it("still offers the created option as a candidate after ignoring it", async () => {
        const pending = deferred<unknown>();
        const { requests, runtime } = optionRuntime(
          () => pending.promise,
          legacyForm
        );
        await startCreation(runtime);
        await chooseSource("カテゴリ", "未選択");
        await completeCreation(pending);
        await chooseSource("カテゴリ", "固定値");
        await typeInto("カテゴリ", "新");
        const candidates = [
          ...dom.window.document.querySelectorAll('[role="option"]'),
        ].map((option) => option.textContent?.trim());
        expect(candidates).toContain("新カテゴリ");
        await expectSavedWithoutStaleCategory(requests);
      });

      it("does not bring a removed row back when the created option arrives", async () => {
        const pending = deferred<unknown>();
        const { requests, runtime } = optionRuntime(
          () => pending.promise,
          legacyForm
        );
        await startCreation(runtime);
        await chooseFieldFromMenu("「カテゴリ」の設定", "フィールドを外す");
        await completeCreation(pending);
        expect(rowNames()).not.toContain("カテゴリ");
        await expectSavedWithoutStaleCategory(requests);
      });

      it("does not carry a created option to the column that replaced its row", async () => {
        const pending = deferred<unknown>();
        const { requests, runtime } = optionRuntime(
          () => pending.promise,
          legacyForm
        );
        await startCreation(runtime);
        await click("「カテゴリ」の設定");
        await chooseMenuItem("別のフィールドに差し替え");
        await chooseMenuItem("状態");
        await completeCreation(pending);
        expect(rowNames()).not.toContain("カテゴリ");
        await expectSavedWithoutStaleCategory(requests);
      });

      it("does not fill a column that was removed and added back meanwhile", async () => {
        const pending = deferred<unknown>();
        const { requests, runtime } = optionRuntime(
          () => pending.promise,
          legacyForm
        );
        await startCreation(runtime);
        await chooseFieldFromMenu("「カテゴリ」の設定", "フィールドを外す");
        await chooseFieldFromMenu("フィールドを追加", "カテゴリ");
        await completeCreation(pending);
        await expectSavedWithoutStaleCategory(requests);
      });
    });
  });
});
