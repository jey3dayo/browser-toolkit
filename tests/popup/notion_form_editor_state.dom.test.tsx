import { Result } from "@praha/byethrow";
import { act, type ComponentProps } from "react";
import { describe, expect, it, vi } from "vite-plus/test";
import { NotionFormEditor } from "@/popup/panes/notion/NotionFormEditor";
import type {
  NotionDatabaseSchema,
  NotionError,
  NotionForm,
  NotionRequest,
} from "@/schemas/notion";
import { flush } from "../helpers/async";
import { selectBaseUiOption } from "../helpers/forms";
import {
  chooseMenuItem,
  click,
  DATABASE,
  deferred,
  dom,
  edit,
  FORM,
  FORM_A,
  getButton,
  getInput,
  noop,
  openRow,
  registerNotionPaneFixture,
  root,
  SOURCE_A,
  SOURCE_B,
  schema,
  searchResult,
  testRuntime,
} from "./notion_pane_fixture";

registerNotionPaneFixture();

type EditorProps = ComponentProps<typeof NotionFormEditor>;
type Properties = NotionDatabaseSchema["properties"];
type Mutation = Extract<NotionRequest, { action: "notionMutateForm" }>;

const acceptChange: EditorProps["confirmDestinationChange"] = (proceed) =>
  proceed();

const REJECT_ALL = (): never => {
  throw new Error("unexpected request");
};

function runtimeFor({
  createOption = REJECT_ALL,
  form = FORM,
  mutate = () => Result.succeed([form]),
  properties = [],
  schemaFor = () => properties,
}: {
  createOption?: (request: NotionRequest) => unknown;
  form?: NotionForm;
  mutate?: (request: Mutation) => unknown;
  properties?: Properties;
  schemaFor?: (dataSourceId: string) => Properties;
} = {}) {
  const built = testRuntime({
    forms: [form],
    respond: (request) => {
      switch (request.action) {
        case "notionListDatabases":
          return searchResult([
            {
              databaseId: DATABASE,
              dataSourceId: SOURCE_A,
              label: "記事一覧",
            },
            {
              databaseId: DATABASE,
              dataSourceId: SOURCE_B,
              label: "別の保存先",
            },
          ]);
        case "notionGetDatabaseSchema":
          return Result.succeed(
            schema(request.dataSourceId, schemaFor(request.dataSourceId))
          );
        case "notionMutateForm":
          return mutate(request);
        case "notionCreateOption":
          return createOption(request);
        default:
          return REJECT_ALL();
      }
    },
  });
  return built;
}

async function renderEditor(
  runtime: EditorProps["runtime"],
  form: NotionForm | undefined,
  props: Partial<EditorProps> = {}
) {
  await act(async () => {
    root.render(
      <NotionFormEditor
        confirmDestinationChange={acceptChange}
        form={form}
        onCancel={noop}
        onDirtyChange={noop}
        onOpenTokenSettings={noop}
        onReload={noop}
        onSaved={noop}
        runtime={runtime}
        savedToken="ntn_example_for_test"
        stale={false}
        {...props}
      />
    );
    await flush(dom.window);
  });
}

function mutations(requests: ReturnType<typeof testRuntime>["requests"]) {
  return requests.mock.calls.flatMap(([request]) =>
    request.action === "notionMutateForm" ? [request.mutation] : []
  );
}

function lastSavedForm(requests: ReturnType<typeof testRuntime>["requests"]) {
  const mutation = mutations(requests).at(-1);
  if (!mutation || mutation.operation === "delete") {
    throw new Error("Form was not saved");
  }
  return mutation.form;
}

async function submitForm() {
  await act(async () => {
    const form = dom.window.document.querySelector("form");
    if (!form) {
      throw new Error("Form element not found");
    }
    form.dispatchEvent(
      new dom.window.Event("submit", { bubbles: true, cancelable: true })
    );
    await flush(dom.window);
  });
}

async function chooseFromSelect(label: string, option: string) {
  const trigger = dom.window.document.querySelector<HTMLElement>(
    `[aria-label="${label}"]`
  );
  if (!trigger) {
    throw new Error(`Select not found: ${label}`);
  }
  await act(async () => {
    await selectBaseUiOption(dom.window, trigger, option);
  });
}

async function chooseDestination(label: string) {
  await click("保存先を変更");
  await act(async () => {
    const match = [
      ...dom.window.document.querySelectorAll<HTMLElement>('[role="option"]'),
    ].find((option) => option.textContent?.includes(label));
    if (!match) {
      throw new Error(`Destination not found: ${label}`);
    }
    match.click();
    await flush(dom.window);
  });
}

const alerts = () =>
  [...dom.window.document.querySelectorAll('[role="alert"]')].map(
    (alert) => alert.textContent ?? ""
  );
const SAVE_FAILED = "フォームを保存できませんでした。もう一度お試しください。";

describe("Notion form editor: submitting", () => {
  it("sends nothing when the form is submitted while it is stale", async () => {
    const { requests, runtime } = runtimeFor();
    await renderEditor(runtime, FORM, { stale: true });
    await submitForm();
    expect(mutations(requests)).toHaveLength(0);
  });

  it("sends the form once when it is submitted again while the save is pending", async () => {
    const pending = deferred<unknown>();
    const onSaved = vi.fn();
    const { requests, runtime } = runtimeFor({
      mutate: () => pending.promise,
    });
    await renderEditor(runtime, FORM, { onSaved });
    await submitForm();
    await submitForm();
    expect(mutations(requests)).toHaveLength(1);
    expect(getButton("フォームを保存").disabled).toBe(true);
    expect(getButton("キャンセル").disabled).toBe(true);
    await act(async () => {
      pending.complete(Result.succeed([FORM]));
      await flush(dom.window);
    });
    expect(onSaved).toHaveBeenCalledTimes(1);
    expect(onSaved).toHaveBeenCalledWith([FORM], FORM_A);
    expect(getButton("フォームを保存").disabled).toBe(false);
    expect(getButton("キャンセル").disabled).toBe(false);
  });

  it("allows another save after a failed one", async () => {
    const replies: unknown[] = [
      Result.fail<NotionError>({ kind: "storage" }),
      Result.succeed([FORM]),
    ];
    const onSaved = vi.fn();
    const { requests, runtime } = runtimeFor({
      mutate: () => replies.shift(),
    });
    await renderEditor(runtime, FORM, { onSaved });
    await click("フォームを保存");
    expect(onSaved).not.toHaveBeenCalled();
    expect(getButton("キャンセル").disabled).toBe(false);
    expect(alerts().join("")).toContain(SAVE_FAILED);
    await click("フォームを保存");
    expect(mutations(requests)).toHaveLength(2);
    expect(onSaved).toHaveBeenCalledTimes(1);
    expect(alerts().join("")).not.toContain(SAVE_FAILED);
  });

  it.each([
    ["stale-form", "フォームが変更されました。"],
    ["conflict", "変更が競合しました。"],
  ] as const)(
    "asks for a reload and blocks saving when the save fails with %s",
    async (kind, message) => {
      const { runtime } = runtimeFor({
        mutate: () => Result.fail({ kind }),
      });
      await renderEditor(runtime, FORM);
      await click("フォームを保存");
      expect(alerts().join("")).toContain(message);
      expect(getButton("フォームを再読み込み").disabled).toBe(false);
      expect(getButton("フォームを保存").disabled).toBe(true);
    }
  );
});

describe("Notion form editor: what is saved", () => {
  it("saves a fixed checkbox with an off value when its source is switched to fixed", async () => {
    const checkbox = { id: "pinned", name: "ピン留め", type: "checkbox" };
    const form: NotionForm = {
      ...FORM,
      fieldSources: [
        { propertyId: "pinned", source: "none", type: "checkbox" },
      ],
    };
    const { requests, runtime } = runtimeFor({
      form,
      properties: [checkbox],
    });
    await renderEditor(runtime, form);
    await openRow("ピン留め");
    await chooseFromSelect("「ピン留め」の値の取得元", "固定値");
    await click("フォームを保存");
    expect(lastSavedForm(requests).defaults).toContainEqual({
      propertyId: "pinned",
      type: "checkbox",
      value: false,
    });
  });

  it("drops the title default when its source is switched to a page value", async () => {
    const { requests, runtime } = runtimeFor();
    await renderEditor(runtime, FORM);
    await openRow("Title");
    await chooseFromSelect("「Title」の値の取得元", "ページの説明");
    await click("フォームを保存");
    expect(lastSavedForm(requests).defaults).not.toContainEqual(
      expect.objectContaining({ propertyId: "title" })
    );
  });
});

describe("Notion form editor: the URL column", () => {
  const urlColumns: Properties = [
    { id: "source", name: "Source", type: "url" },
    { id: "ref", name: "Ref", type: "url" },
  ];

  const toggleDetection = async () => {
    await act(async () => {
      dom.window.document
        .querySelector<HTMLElement>('[role="switch"]')
        ?.click();
      await flush(dom.window);
    });
  };
  const chooseUrlColumn = (option: string) =>
    chooseFromSelect("元ページの URL を入れる列", option);
  const reviewNote = () =>
    [...dom.window.document.querySelectorAll('[role="status"]')]
      .map((note) => note.textContent ?? "")
      .join("");
  const REVIEW_DEFAULTS = "保存先で変更された項目の初期値を見直してください。";

  const detectingForm: NotionForm = {
    ...FORM,
    defaults: [
      FORM.defaults[0],
      { propertyId: "source", type: "url", value: FORM.defaultUrl ?? "" },
    ],
    defaultUrl: undefined,
    detectExistingPages: true,
    urlPropertyId: "source",
  };

  it("turns detection on again when a URL column is chosen again after the title link", async () => {
    const { requests, runtime } = runtimeFor({
      form: detectingForm,
      properties: urlColumns,
    });
    await renderEditor(runtime, detectingForm);
    await openRow("Source");
    await chooseUrlColumn("タイトルのリンク");
    await chooseUrlColumn("Source");
    await click("フォームを保存");
    expect(lastSavedForm(requests)).toMatchObject({
      detectExistingPages: true,
      urlPropertyId: "source",
    });
  });

  it("saves detection as off when the user turns it off after choosing the URL column again", async () => {
    const { requests, runtime } = runtimeFor({
      form: detectingForm,
      properties: urlColumns,
    });
    await renderEditor(runtime, detectingForm);
    await openRow("Source");
    await chooseUrlColumn("タイトルのリンク");
    await chooseUrlColumn("Source");
    await toggleDetection();
    await click("フォームを保存");
    expect(lastSavedForm(requests)).toMatchObject({
      detectExistingPages: false,
      urlPropertyId: "source",
    });
  });

  it("keeps detection off when the same URL column is chosen again after the user turned it off", async () => {
    const { requests, runtime } = runtimeFor({
      form: detectingForm,
      properties: urlColumns,
    });
    await renderEditor(runtime, detectingForm);
    await openRow("Source");
    await toggleDetection();
    await chooseUrlColumn("Source");
    await click("フォームを保存");
    expect(lastSavedForm(requests)).toMatchObject({
      detectExistingPages: false,
      urlPropertyId: "source",
    });
  });

  describe("a field assignment of a column that was the URL column for a while", () => {
    const assigned: NotionForm = {
      ...FORM,
      defaults: [
        FORM.defaults[0],
        { propertyId: "source", type: "url", value: FORM.defaultUrl ?? "" },
      ],
      defaultUrl: undefined,
      fieldSettings: [{ propertyId: "ref", required: true }],
      fieldSources: [{ propertyId: "ref", source: "url", type: "url" }],
      urlPropertyId: "source",
    };

    it("is kept with its settings once the column is no longer the URL column", async () => {
      const { requests, runtime } = runtimeFor({
        form: assigned,
        properties: urlColumns,
      });
      await renderEditor(runtime, assigned);
      await openRow("Source");
      await chooseUrlColumn("Ref");
      await chooseUrlColumn("Source");
      await click("フォームを保存");
      expect(lastSavedForm(requests)).toMatchObject({
        fieldSettings: [{ propertyId: "ref", required: true }],
        fieldSources: [{ propertyId: "ref", source: "url", type: "url" }],
        urlPropertyId: "source",
      });
      expect(lastSavedForm(requests).defaults).not.toContainEqual(
        expect.objectContaining({ propertyId: "ref" })
      );
    });

    it("is not reported as lost while the column is the URL column", async () => {
      const { runtime } = runtimeFor({
        form: assigned,
        properties: urlColumns,
      });
      await renderEditor(runtime, assigned);
      await openRow("Source");
      await chooseUrlColumn("Ref");
      expect(reviewNote()).not.toContain(REVIEW_DEFAULTS);
    });

    it("is not saved while the column is the URL column", async () => {
      const { requests, runtime } = runtimeFor({
        form: assigned,
        properties: urlColumns,
      });
      await renderEditor(runtime, assigned);
      await openRow("Source");
      await chooseUrlColumn("Ref");
      await click("フォームを保存");
      const saved = lastSavedForm(requests);
      expect(saved.urlPropertyId).toBe("ref");
      expect(saved.fieldSources).toBeUndefined();
      expect(saved.fieldSettings).toBeUndefined();
    });

    it("keeps the settings of the column when another field is changed while it is the URL column", async () => {
      const withMemo: NotionForm = {
        ...assigned,
        fieldSources: [
          ...(assigned.fieldSources ?? []),
          { propertyId: "memo", source: "none", type: "rich_text" },
        ],
      };
      const { requests, runtime } = runtimeFor({
        form: withMemo,
        properties: [
          ...urlColumns,
          { id: "memo", name: "メモ", type: "rich_text" },
        ],
      });
      await renderEditor(runtime, withMemo);
      await openRow("Source");
      await chooseUrlColumn("Ref");
      await click("「メモ」の設定");
      await chooseMenuItem("必須");
      await chooseUrlColumn("Source");
      await click("フォームを保存");
      const saved = lastSavedForm(requests);
      expect(saved.fieldSettings).toContainEqual({
        propertyId: "ref",
        required: true,
      });
      expect(saved.fieldSettings).toContainEqual({
        propertyId: "memo",
        required: true,
      });
    });
  });

  describe("a fixed value of a column that is the URL column for a while", () => {
    const FIXED = "https://example.test/ref-fixed";
    const EDITED = "https://example.test/edited";
    const fixed: NotionForm = {
      ...FORM,
      defaults: [
        FORM.defaults[0],
        { propertyId: "source", type: "url", value: FORM.defaultUrl ?? "" },
        { propertyId: "ref", type: "url", value: FIXED },
      ],
      defaultUrl: undefined,
      fieldSources: [{ propertyId: "ref", source: "fixed", type: "url" }],
      urlPropertyId: "source",
    };
    const editUrlInput = () => edit("取得できない場合の URL", EDITED);
    const savedValues = (
      requests: ReturnType<typeof testRuntime>["requests"],
      propertyId: string
    ) =>
      lastSavedForm(requests).defaults.filter(
        (entry) => entry.propertyId === propertyId
      );

    it("is restored to the column, apart from the URL input, when the column is no longer the URL column", async () => {
      const { requests, runtime } = runtimeFor({
        form: fixed,
        properties: urlColumns,
      });
      await renderEditor(runtime, fixed);
      await openRow("Source");
      await chooseUrlColumn("Ref");
      await editUrlInput();
      await chooseUrlColumn("Source");
      await click("フォームを保存");
      expect(savedValues(requests, "ref")).toEqual([
        { propertyId: "ref", type: "url", value: FIXED },
      ]);
      expect(savedValues(requests, "source")).toEqual([
        { propertyId: "source", type: "url", value: EDITED },
      ]);
    });

    it("stays empty when the column has a fixed source with no value and is no longer the URL column", async () => {
      const emptied: NotionForm = {
        ...fixed,
        defaults: fixed.defaults.filter(
          ({ propertyId }) => propertyId !== "ref"
        ),
      };
      const { requests, runtime } = runtimeFor({
        form: emptied,
        properties: urlColumns,
      });
      await renderEditor(runtime, emptied);
      await openRow("Source");
      await chooseUrlColumn("Ref");
      await editUrlInput();
      await chooseUrlColumn("Source");
      await click("フォームを保存");
      expect(savedValues(requests, "ref")).toEqual([]);
      expect(savedValues(requests, "source")).toEqual([
        { propertyId: "source", type: "url", value: EDITED },
      ]);
      expect(lastSavedForm(requests).fieldSources).toEqual([
        { propertyId: "ref", source: "fixed", type: "url" },
      ]);
    });

    it("keeps a value of a column with no assignment when the column is no longer the URL column", async () => {
      const unassigned: NotionForm = { ...fixed, fieldSources: undefined };
      const { requests, runtime } = runtimeFor({
        form: unassigned,
        properties: urlColumns,
      });
      await renderEditor(runtime, unassigned);
      await openRow("Source");
      await chooseUrlColumn("Ref");
      await editUrlInput();
      await chooseUrlColumn("Source");
      await click("フォームを保存");
      expect(savedValues(requests, "ref")).toEqual([
        { propertyId: "ref", type: "url", value: FIXED },
      ]);
      expect(savedValues(requests, "source")).toEqual([
        { propertyId: "source", type: "url", value: EDITED },
      ]);
    });

    it("is not saved while the column is the URL column", async () => {
      const { requests, runtime } = runtimeFor({
        form: fixed,
        properties: urlColumns,
      });
      await renderEditor(runtime, fixed);
      await openRow("Source");
      await chooseUrlColumn("Ref");
      await editUrlInput();
      await click("フォームを保存");
      expect(savedValues(requests, "ref")).toEqual([
        { propertyId: "ref", type: "url", value: EDITED },
      ]);
    });
  });

  describe("an assignment of a column whose type changed to the URL type", () => {
    const retyped: NotionForm = {
      ...FORM,
      defaults: [
        FORM.defaults[0],
        { propertyId: "source", type: "url", value: FORM.defaultUrl ?? "" },
      ],
      defaultUrl: undefined,
      fieldSources: [{ propertyId: "ref", source: "url", type: "rich_text" }],
      urlPropertyId: "source",
    };

    it("is not reported as lost while the column is the URL column, and is again once it is not", async () => {
      const { runtime } = runtimeFor({
        form: retyped,
        properties: urlColumns,
      });
      await renderEditor(runtime, retyped);
      expect(reviewNote()).toContain("Ref");
      await openRow("Source");
      await chooseUrlColumn("Ref");
      expect(reviewNote()).not.toContain("Ref");
      await chooseUrlColumn("Source");
      expect(reviewNote()).toContain("Ref");
    });
  });
});

describe("Notion form editor: changing the destination", () => {
  it("asks nothing and changes nothing when the current destination is chosen again", async () => {
    const confirm = vi.fn();
    const onDirtyChange = vi.fn();
    const { runtime } = runtimeFor();
    await renderEditor(runtime, FORM, {
      confirmDestinationChange: confirm,
      onDirtyChange,
    });
    await chooseDestination("記事一覧");
    expect(confirm).not.toHaveBeenCalled();
    expect(onDirtyChange).not.toHaveBeenCalledWith(true);
  });

  it("hands the change to the confirmation with the discarded names, and applies it only when proceeded", async () => {
    const confirm = vi.fn<EditorProps["confirmDestinationChange"]>();
    const onDirtyChange = vi.fn();
    const { runtime } = runtimeFor();
    await renderEditor(runtime, FORM, {
      confirmDestinationChange: confirm,
      onDirtyChange,
    });
    await chooseDestination("別の保存先");
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(confirm.mock.calls[0][1]).toContain("Title");
    expect(onDirtyChange).not.toHaveBeenCalledWith(true);
    expect(dom.window.document.body.textContent).not.toContain("別の保存先");
    await act(async () => {
      confirm.mock.calls[0][0]();
      await flush(dom.window);
    });
    expect(onDirtyChange).toHaveBeenLastCalledWith(true);
    expect(dom.window.document.body.textContent).toContain("別の保存先");
  });

  it("clears a save error other than a reload request, and keeps the reload request", async () => {
    const replies: unknown[] = [
      Result.fail<NotionError>({ kind: "storage" }),
      Result.fail<NotionError>({ kind: "conflict" }),
    ];
    const { runtime } = runtimeFor({ mutate: () => replies.shift() });
    await renderEditor(runtime, FORM);
    await click("フォームを保存");
    expect(alerts().join("")).toContain(SAVE_FAILED);
    await chooseDestination("別の保存先");
    expect(alerts().join("")).not.toContain(SAVE_FAILED);
    await click("フォームを保存");
    expect(alerts().join("")).toContain("変更が競合しました。");
    await chooseDestination("記事一覧");
    expect(alerts().join("")).toContain("変更が競合しました。");
  });
});

describe("Notion form editor: creating an option", () => {
  const category = {
    id: "category",
    name: "カテゴリ",
    options: [{ id: "cat-a", name: "既存カテゴリ" }],
    type: "select",
  } satisfies Properties[number];
  const form: NotionForm = {
    ...FORM,
    defaults: [
      ...FORM.defaults,
      { propertyId: "category", type: "select", value: "cat-a" },
    ],
  };

  async function requestCreation(name: string) {
    const input = getInput("カテゴリ");
    await act(async () => {
      input.focus();
      Object.getOwnPropertyDescriptor(
        dom.window.HTMLInputElement.prototype,
        "value"
      )?.set?.call(input, name);
      input.dispatchEvent(
        new dom.window.InputEvent("input", {
          bubbles: true,
          data: name,
          inputType: "insertText",
        })
      );
      await flush(dom.window);
    });
    await act(async () => {
      input.dispatchEvent(
        new dom.window.KeyboardEvent("keydown", {
          bubbles: true,
          cancelable: true,
          key: "Enter",
        })
      );
      await flush(dom.window);
    });
  }

  it("keeps the confirmation with the error and the saved value when the creation fails", async () => {
    const { requests, runtime } = runtimeFor({
      createOption: () => Result.fail({ kind: "forbidden" }),
      form,
      properties: [category],
    });
    await renderEditor(runtime, form);
    await openRow("カテゴリ");
    await requestCreation("新カテゴリ");
    await click("追加する");
    expect(
      [
        ...dom.window.document.querySelectorAll(
          ".notion-option-confirm [role='alert']"
        ),
      ].map((alert) => alert.textContent)
    ).toEqual(["Notion の権限と保存先の共有設定を確認してください。"]);
    await click("フォームを保存");
    expect(lastSavedForm(requests).defaults).toContainEqual({
      propertyId: "category",
      type: "select",
      value: "cat-a",
    });
  });
});

describe("Notion form editor: reporting unsaved changes", () => {
  const properties: Properties = [
    { id: "source", name: "Source", type: "url" },
    { id: "ref", name: "Ref", type: "url" },
    { id: "memo", name: "メモ", type: "rich_text" },
  ];
  const saved: NotionForm = {
    ...FORM,
    clipAction: "webpage-content",
    content: { imageSource: "main-image" },
    coverSource: "main-image",
    defaults: [
      FORM.defaults[0],
      { propertyId: "source", type: "url", value: FORM.defaultUrl ?? "" },
    ],
    defaultUrl: undefined,
    detectExistingPages: true,
    fieldSources: [{ propertyId: "memo", source: "none", type: "rich_text" }],
    urlPropertyId: "source",
  };

  const toggleDetection = async () => {
    await act(async () => {
      dom.window.document
        .querySelector<HTMLElement>('[role="switch"]')
        ?.click();
      await flush(dom.window);
    });
  };
  const chooseClipAction = async (name: string) => {
    const radio = [
      ...dom.window.document.querySelectorAll<HTMLElement>('[role="radio"]'),
    ].find(
      (candidate) => candidate.closest("label")?.textContent?.trim() === name
    );
    await act(async () => {
      radio?.click();
      await flush(dom.window);
    });
  };
  const chooseByLabel = async (label: string, option: string) => {
    const trigger = [...dom.window.document.querySelectorAll("label")].find(
      (item) => item.textContent?.trim() === label
    )?.control;
    if (!(trigger instanceof dom.window.HTMLElement)) {
      throw new Error(`Select not found: ${label}`);
    }
    await act(async () => {
      await selectBaseUiOption(dom.window, trigger, option);
    });
  };

  it.each([
    {
      change: () => toggleDetection(),
      name: "the detection setting",
      revert: () => toggleDetection(),
    },
    {
      change: () => chooseClipAction("リンクのみ"),
      name: "the clip action",
      revert: () => chooseClipAction("Web ページ"),
    },
    {
      change: async () => {
        await openRow("表紙");
        await chooseFromSelect("「表紙」の値の取得元", "なし");
      },
      name: "the cover",
      revert: () => chooseFromSelect("「表紙」の値の取得元", "メイン画像"),
    },
    {
      change: () => chooseByLabel("本文の先頭に置く画像", "なし"),
      name: "the leading image of the content",
      revert: () => chooseByLabel("本文の先頭に置く画像", "メイン画像"),
    },
    {
      change: async () => {
        await openRow("メモ");
        await chooseFromSelect("「メモ」の値の取得元", "ページ URL");
      },
      name: "the source of a field",
      revert: () => chooseFromSelect("「メモ」の値の取得元", "なし"),
    },
  ])(
    "reports $name as unsaved, and as saved again once it is put back",
    async ({ change, revert }) => {
      const onDirtyChange = vi.fn();
      const { runtime } = runtimeFor({ form: saved, properties });
      await renderEditor(runtime, saved, { onDirtyChange });
      expect(onDirtyChange).toHaveBeenLastCalledWith(false);
      await change();
      expect(onDirtyChange).toHaveBeenLastCalledWith(true);
      await revert();
      expect(onDirtyChange).toHaveBeenLastCalledWith(false);
    }
  );
});
