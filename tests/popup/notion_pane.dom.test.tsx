import { Result } from "@praha/byethrow";
import type { JSDOM } from "jsdom";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { safeParse } from "valibot";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PaneSurface } from "@/popup/panes";
import { NotionPane } from "@/popup/panes/NotionPane";
import { NotionFormEditor } from "@/popup/panes/notion/NotionFormEditor";
import { NotionOptionsPane } from "@/popup/panes/notion/NotionOptionsPane";
import type { PopupRuntime } from "@/popup/runtime";
import { createStoryPopupRuntime } from "@/popup/storybook/createStoryPopupRuntime";
import {
  type NotionDatabaseSchema,
  type NotionForm,
  type NotionRequest,
  NotionRequestSchema,
} from "@/schemas/notion";
import { flush } from "../helpers/async";
import { inputValue, selectBaseUiOption } from "../helpers/forms";
import { createPopupDom } from "../helpers/popupDom";

const FORM_A = "b7c65d60-0c76-4482-b715-2a42e98070fe";
const FORM_B = "eccd903e-f9c8-4398-92d4-6953a22f27a2";
const DATABASE = "295ea6a4-eaa8-4aac-836e-70f58b27a4a4";
const SOURCE_A = "7a0f31ae-5cca-42d9-9ef5-0235c21b9508";
const SOURCE_B = "5ca3991f-d32d-44db-ac13-ab9d06cebe75";
const PAGE = {
  pageId: "74b37ecf-37f5-4ac2-8d7e-6a7ab89efe31",
  url: "https://www.notion.so/saved",
};

const FORM: NotionForm = {
  clipAction: "bookmark",
  databaseId: DATABASE,
  dataSourceId: SOURCE_A,
  defaults: [{ propertyId: "title", type: "title", value: "初期タイトル" }],
  defaultUrl: "https://example.test/default",
  destinationLabel: "記事一覧",
  id: FORM_A,
  name: "記事",
  revision: 1,
};
const SECOND_FORM = {
  ...FORM,
  dataSourceId: SOURCE_B,
  id: FORM_B,
  name: "別のフォーム",
};

const INITIAL_TAB = {
  id: 1,
  title: "現在のタブ",
  url: "https://example.test/current",
};

function schema(
  dataSourceId = SOURCE_A,
  extra: NotionDatabaseSchema["properties"] = []
): NotionDatabaseSchema {
  return {
    databaseId: DATABASE,
    dataSourceId,
    properties: [{ id: "title", name: "Title", type: "title" }, ...extra],
  };
}

const STALE_DEFAULTS = {
  form: {
    ...FORM,
    defaults: [
      ...FORM.defaults,
      { propertyId: "removed", type: "rich_text", value: "削除済み" },
      { propertyId: "retagged", type: "rich_text", value: "旧テキスト" },
      { propertyId: "select", type: "select", value: "missing" },
      { propertyId: "status", type: "status", value: "missing" },
      { propertyId: "tags", type: "multi_select", value: ["keep", "missing"] },
    ],
  },
  properties: [
    { id: "retagged", name: "型を変更した項目", type: "date" },
    { id: "select", name: "カテゴリ", options: [], type: "select" },
    { id: "status", name: "状態", options: [], type: "status" },
    {
      id: "tags",
      name: "タグ",
      options: [{ id: "keep", name: "残すタグ" }],
      type: "multi_select",
    },
  ],
} satisfies {
  form: NotionForm;
  properties: NotionDatabaseSchema["properties"];
};

type StorageChangeListener = (
  changes: Record<string, chrome.storage.StorageChange>,
  area: string
) => void;

function deferred<T>() {
  let complete: (value: T) => void = () => undefined;
  const promise = new Promise<T>((resolve) => {
    complete = resolve;
  });
  return { complete, promise };
}

let dom: JSDOM;
let root: Root;
let storageChangeListeners: Set<StorageChangeListener>;
const navigate = vi.fn();
const notify = { error: vi.fn(), info: vi.fn(), success: vi.fn() };

beforeEach(() => {
  dom = createPopupDom("chrome-extension://test/popup.html#pane-notion");
  storageChangeListeners = new Set();
  vi.stubGlobal("window", dom.window);
  vi.stubGlobal("document", dom.window.document);
  vi.stubGlobal("navigator", dom.window.navigator);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("chrome", {
    storage: {
      onChanged: {
        addListener: (listener: StorageChangeListener) =>
          storageChangeListeners.add(listener),
        removeListener: (listener: StorageChangeListener) =>
          storageChangeListeners.delete(listener),
      },
    },
  });
  const mount = dom.window.document.getElementById("root");
  if (!mount) {
    throw new Error("Missing mount");
  }
  root = createRoot(mount);
  navigate.mockReset();
  notify.error.mockReset();
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  expect(storageChangeListeners.size).toBe(0);
  vi.unstubAllGlobals();
  dom.window.close();
});

function testRuntime({
  forms = [FORM],
  token = "ntn_example_for_test",
  getActive = async () => Result.succeed(INITIAL_TAB),
  respond = (request) =>
    request.action === "notionGetDatabaseSchema"
      ? Result.succeed(schema(request.dataSourceId))
      : Result.succeed(PAGE),
}: {
  forms?: NotionForm[];
  token?: string;
  getActive?: PopupRuntime["getActiveTab"];
  respond?: (request: NotionRequest) => unknown | Promise<unknown>;
} = {}) {
  const base = createStoryPopupRuntime({
    local: { notionApiToken: token, notionForms: forms },
  });
  const requests = vi.fn(respond);
  function send<TRequest, TResponse>(
    request: TRequest
  ): Promise<Result.Result<TResponse, string>>;
  async function send(
    request: unknown
  ): Promise<Result.Result<unknown, string>> {
    const parsed = safeParse(NotionRequestSchema, request);
    if (!parsed.success) {
      return Result.fail("Unexpected test request");
    }
    return Result.succeed(await requests(parsed.output));
  }
  const runtime = {
    ...base,
    getActiveTab: vi.fn(getActive),
    isExtensionPage: true,
    openUrl: vi.fn<(url: string) => void>(),
    sendMessageToBackground: send,
  } satisfies PopupRuntime;
  return { requests, runtime };
}

async function render(runtime: PopupRuntime, surface: PaneSurface = "popup") {
  await act(async () => {
    root.render(
      <NotionPane
        navigate={navigate}
        notify={notify}
        runtime={runtime}
        surface={surface}
      />
    );
    await flush(dom.window);
  });
}

function getButton(label: string): HTMLButtonElement {
  const match = [...dom.window.document.querySelectorAll("button")].find(
    (button) =>
      (button.getAttribute("aria-label") ?? button.textContent?.trim()) ===
      label
  );
  if (!match) {
    throw new Error(`Button not found: ${label}`);
  }
  return match;
}

function getInput(label: string): HTMLInputElement {
  const labelElement = [...dom.window.document.querySelectorAll("label")].find(
    (item) => item.textContent?.trim() === label
  );
  const control = labelElement?.control;
  if (!(control instanceof dom.window.HTMLInputElement)) {
    throw new Error(`Input not found: ${label}`);
  }
  return control;
}

async function click(label: string) {
  await act(async () => {
    getButton(label).click();
    await flush(dom.window);
  });
}

async function edit(label: string, value: string) {
  await act(async () => {
    inputValue(dom.window, getInput(label), value);
    await flush(dom.window);
  });
}

function heading() {
  return dom.window.document.querySelector("h2")?.textContent;
}

function pageCreates(requests: ReturnType<typeof testRuntime>["requests"]) {
  return requests.mock.calls.flatMap(([request]) =>
    request.action === "notionCreatePage" ? [request] : []
  );
}

const noop = () => undefined;

async function renderFormEditor(runtime: PopupRuntime, form: NotionForm) {
  await act(async () => {
    root.render(
      <NotionFormEditor
        confirmDestinationChange={noop}
        form={form}
        onCancel={noop}
        onDirtyChange={noop}
        onReload={noop}
        onSaved={noop}
        runtime={runtime}
        stale={false}
      />
    );
    await flush(dom.window);
  });
}

function editorRuntime(
  form: NotionForm,
  properties: NotionDatabaseSchema["properties"]
) {
  return testRuntime({
    respond: (request) => {
      if (request.action === "notionListDatabases") {
        return Result.succeed([
          {
            databaseId: form.databaseId,
            dataSourceId: form.dataSourceId,
            label: form.destinationLabel,
          },
        ]);
      }
      if (request.action === "notionGetDatabaseSchema") {
        return Result.succeed(schema(form.dataSourceId, properties));
      }
      return Result.succeed([form]);
    },
  });
}

describe("Notion form editor", () => {
  it("filters unidentifiable legacy results and preserves live names ending in hex", async () => {
    const hiddenIds = [
      "1a2b3c4d",
      "295ea6a4-eaa8-4aac-836e-70f58b27a4a4",
      "a1b2c3d4",
      "b2c3d4e5",
    ];
    const { runtime } = testRuntime({
      respond: (request) => {
        if (request.action !== "notionListDatabases") {
          return Result.succeed(schema(request.dataSourceId));
        }
        return Result.succeed([
          {
            databaseId: DATABASE,
            dataSourceId: SOURCE_A,
            identifiable: true,
            label: "Web Clips",
          },
          {
            databaseId: DATABASE,
            dataSourceId: "bcb3991f-d32d-44db-ac13-ab9d06cebe75",
            identifiable: true,
            label: "WEB CLIPS",
          },
          {
            databaseId: DATABASE,
            dataSourceId: SOURCE_B,
            identifiable: false,
            label: "区別できない保存先",
          },
          {
            databaseId: DATABASE,
            dataSourceId: "00000000-0000-4000-8000-00001a2b3c4d",
            label: "1a2b3c4d",
          },
          {
            databaseId: DATABASE,
            dataSourceId: "295ea6a4-eaa8-4aac-836e-70f58b27a4a4",
            label: "295ea6a4-eaa8-4aac-836e-70f58b27a4a4",
          },
          {
            databaseId: DATABASE,
            dataSourceId: "00000000-0000-4000-8000-0000a1b2c3d4",
            label: "Same Name (a1b2c3d4)",
          },
          {
            databaseId: DATABASE,
            dataSourceId: "00000000-0000-4000-8000-0000b2c3d4e5",
            label: "Same Name (b2c3d4e5)",
          },
          {
            databaseId: DATABASE,
            dataSourceId: "00000000-0000-4000-8000-00009c0d1e2f",
            identifiable: true,
            label: "Reading Room (2b3c4d5e)",
            parentLabel: "Library (5e6f7a8b)",
            sourceName: "Book Notes (9c0d1e2f)",
          },
        ]);
      },
    });

    await renderFormEditor(runtime, FORM);
    await click("保存先を変更");
    const options = () => [
      ...dom.window.document.querySelectorAll('[role="option"]'),
    ];
    expect(options()).toHaveLength(3);
    const names = options().map((option) => option.textContent ?? "");
    expect(names).toContain("Web Clips");
    expect(names).toContain("WEB CLIPS");
    expect(names.some((name) => name.includes("Reading Room (2b3c4d5e)"))).toBe(
      true
    );
    expect(dom.window.document.body.textContent).toContain(
      "Library (5e6f7a8b)"
    );
    expect(dom.window.document.body.textContent).toContain(
      "Book Notes (9c0d1e2f)"
    );
    expect(
      options()
        .map((option) => option.textContent)
        .join(" ")
    ).not.toContain("Same Name");
    expect(dom.window.document.body.textContent).not.toContain(
      "区別できない保存先"
    );
    expect(
      hiddenIds.some((value) =>
        dom.window.document.body.textContent?.includes(value)
      )
    ).toBe(false);

    await edit("保存先を検索", "web clips");
    expect(options().map((option) => option.textContent)).toEqual([
      "Web Clips",
      "WEB CLIPS",
    ]);
    await edit("保存先を検索", "9c0d1e2f");
    expect(options()).toHaveLength(1);
    expect(options()[0]?.textContent).toContain("Book Notes (9c0d1e2f)");
    await edit("保存先を検索", "Book Notes");
    expect(options()).toHaveLength(1);
    expect(options()[0]?.getAttribute("aria-disabled")).not.toBe("true");
  });

  it("shows same-titled databases when source names distinguish them", async () => {
    const { runtime } = testRuntime({
      respond: (request) => {
        if (request.action !== "notionListDatabases") {
          return Result.succeed(schema(request.dataSourceId));
        }
        return Result.succeed([
          {
            databaseId: DATABASE,
            dataSourceId: SOURCE_A,
            identifiable: true,
            label: "Web Clips",
            sourceName: "Articles",
          },
          {
            databaseId: FORM_B,
            dataSourceId: SOURCE_B,
            identifiable: true,
            label: "Web Clips",
            sourceName: "Videos",
          },
          {
            databaseId: DATABASE,
            dataSourceId: "00000000-0000-4000-8000-000000001234",
            identifiable: true,
            label: "Web Clips / Notes（Library）",
            parentLabel: "Library",
            sourceName: "Notes",
          },
        ]);
      },
    });

    await renderFormEditor(runtime, FORM);
    await click("保存先を変更");
    const options = () => [
      ...dom.window.document.querySelectorAll('[role="option"]'),
    ];
    expect(options()).toHaveLength(3);
    expect(options().map((option) => option.textContent)).toEqual([
      "Web ClipsArticles",
      "Web ClipsVideos",
      "Web Clips / Notes（Library）",
    ]);

    await edit("保存先を検索", "videos");
    expect(options()).toHaveLength(1);
    expect(options()[0]?.textContent).toBe("Web ClipsVideos");
  });

  it("keeps a confirmed title matching the ID suffix in the saved popup list", async () => {
    const dataSourceId = "00000000-0000-4000-8000-000020261130";
    const destinationLabel = "Web Clips (20261130)";
    const form = { ...FORM, dataSourceId, destinationLabel };
    const legacyForm: NotionForm = {
      ...form,
      destinationLabel: "Legacy Clips (20261130)",
      id: FORM_B,
      name: "既存フォーム",
    };
    const { runtime } = testRuntime({
      forms: [form, legacyForm],
      respond: async (request) => {
        switch (request.action) {
          case "notionListDatabases":
            return Result.succeed([
              {
                databaseId: DATABASE,
                dataSourceId,
                identifiable: true,
                label: destinationLabel,
              },
            ]);
          case "notionGetDatabaseSchema":
            return Result.succeed(schema(dataSourceId));
          case "notionMutateForm": {
            if (request.mutation.operation !== "update") {
              return Result.fail({ kind: "invalid-request" });
            }
            const updated = { ...request.mutation.form, revision: 2 };
            const forms = [updated, legacyForm];
            await runtime.storageLocalSet({ notionForms: forms });
            return Result.succeed(forms);
          }
          default:
            return Result.fail({ kind: "invalid-request" });
        }
      },
    });

    await renderFormEditor(runtime, form);
    expect(dom.window.document.body.textContent).toContain(destinationLabel);
    await click("フォームを保存");

    await render(runtime);
    expect(
      getButton("「記事」を選択").closest(".notion-form-row")?.textContent
    ).toContain(destinationLabel);
    const legacyRow = getButton("「既存フォーム」を選択").closest(
      ".notion-form-row"
    );
    expect(legacyRow?.textContent).toContain("Legacy Clips");
    expect(legacyRow?.textContent).not.toContain("20261130");
  });

  it("keeps a selected legacy destination label safe if a refresh omits its ID", async () => {
    const form: NotionForm = {
      ...FORM,
      defaults: [],
      defaultUrl: undefined,
    };
    const dataSourceId = "00000000-0000-4000-8000-000000001234";
    let refreshCount = 0;
    const { runtime } = testRuntime({
      respond: (request) => {
        if (request.action === "notionListDatabases") {
          refreshCount += 1;
          return Result.succeed(
            refreshCount === 1
              ? [
                  {
                    databaseId: DATABASE,
                    dataSourceId,
                    label: "Saved articles (00001234)",
                    parentLabel: `Library (${DATABASE.slice(-8)})`,
                    sourceName: "Alternate source (00001234)",
                  },
                ]
              : []
          );
        }
        if (request.action === "notionGetDatabaseSchema") {
          return Result.succeed(schema(request.dataSourceId));
        }
        return Result.succeed([form]);
      },
    });
    await renderFormEditor(runtime, form);
    await click("保存先を変更");
    const option =
      dom.window.document.querySelector<HTMLElement>('[role="option"]');
    expect(option?.textContent).toBe(
      "Saved articlesAlternate source · Library"
    );
    await act(async () => {
      option?.click();
      await flush(dom.window);
    });
    await click("保存先を変更");
    await click("再取得");
    expect(dom.window.document.body.textContent).toContain("Saved articles");
    expect(dom.window.document.body.textContent).toContain(
      "Alternate source · Library"
    );
    expect(dom.window.document.body.textContent).not.toContain("00001234");
    expect(dom.window.document.body.textContent).not.toContain(
      DATABASE.slice(-8)
    );
  });

  it.each(["", "1a2b3c4d"])(
    "preserves a saved destination label and URL when lookup returns %s",
    async (label) => {
      const savedForm: NotionForm = {
        ...FORM,
        ...(label === "1a2b3c4d" && {
          dataSourceId: "00000000-0000-4000-8000-00001a2b3c4d",
        }),
        defaults: [
          { propertyId: "title", type: "title", value: "Saved title" },
        ],
        destinationLabel: "Known saved destination",
        urlPropertyId: undefined,
      };
      const savedUrl = "https://app.notion.com/p/saved-destination";
      const { requests, runtime } = testRuntime({
        respond: (request) => {
          if (request.action === "notionListDatabases") {
            return Result.succeed([
              {
                databaseId: savedForm.databaseId,
                dataSourceId: savedForm.dataSourceId,
                label,
                url: savedUrl,
              },
            ]);
          }
          if (request.action === "notionGetDatabaseSchema") {
            return Result.succeed(schema(request.dataSourceId));
          }
          return Result.succeed([savedForm]);
        },
      });
      await renderFormEditor(runtime, savedForm);
      expect(dom.window.document.body.textContent).toContain(
        "Known saved destination"
      );
      expect(
        dom.window.document.querySelector<HTMLAnchorElement>(
          'a[href="https://app.notion.com/p/saved-destination"]'
        )
      ).not.toBeNull();
      await click("フォームを保存");
      const update = requests.mock.calls
        .map(([request]) => request)
        .find((request) => request.action === "notionMutateForm")?.mutation;
      expect(update).toMatchObject({
        form: { destinationLabel: "Known saved destination" },
        operation: "update",
      });
    }
  );

  it.each([
    {
      message: "Notion で元のデータベースをこの連携に接続してください。",
      name: "Notion returns no destinations",
      options: [],
    },
    {
      message:
        "名前で区別できません。Notion で保存先やソースの名前を設定してください。",
      name: "every returned name is unidentifiable",
      options: [
        {
          databaseId: DATABASE,
          dataSourceId: SOURCE_B,
          identifiable: false,
          label: "Shared name",
        },
        {
          databaseId: DATABASE,
          dataSourceId: "00000000-0000-4000-8000-0000f6a7b8c9",
          label: "f6a7b8c9",
        },
      ],
    },
  ])("guides the user when $name", async ({ message, options }) => {
    const { runtime } = testRuntime({
      respond: (request) =>
        request.action === "notionListDatabases"
          ? Result.succeed(options)
          : Result.succeed(schema(request.dataSourceId)),
    });
    await renderFormEditor(runtime, FORM);
    await click("保存先を変更");
    expect(
      dom.window.document.querySelectorAll('[role="option"]')
    ).toHaveLength(0);
    expect(dom.window.document.body.textContent).toContain(message);
  });

  it("calls out stale defaults in an existing form and preserves valid choices", async () => {
    const { form, properties } = STALE_DEFAULTS;
    const { requests, runtime } = editorRuntime(form, properties);
    await renderFormEditor(runtime, form);
    expect(dom.window.document.body.textContent).toContain(
      "保存先で変更された項目の初期値を見直してください。"
    );
    expect(getInput("取得できない場合のタイトル").value).toBe("初期タイトル");
    expect(dom.window.document.body.textContent).toContain("型を変更した項目");
    await click("フォームを保存");
    expect(requests).toHaveBeenCalledWith({
      action: "notionMutateForm",
      mutation: {
        form: {
          ...form,
          defaults: [
            { propertyId: "tags", type: "multi_select", value: ["keep"] },
            form.defaults[0],
          ],
        },
        operation: "update",
      },
    });
  });

  it.each([
    { columns: [], mapping: undefined, name: "no URL columns" },
    {
      columns: ["reference"],
      mapping: undefined,
      name: "a single unassigned URL column",
    },
    {
      columns: ["reference"],
      mapping: "reference",
      name: "a single assigned URL column",
    },
    {
      columns: ["other", "reference"],
      mapping: "reference",
      name: "multiple URL columns",
    },
    {
      columns: ["other", "reference"],
      mapping: undefined,
      name: "multiple unassigned URL columns",
    },
  ])(
    "preserves the target and default values with $name",
    async ({ columns, mapping }) => {
      const properties: NotionDatabaseSchema["properties"] = [
        ...columns.map((id) => ({ id, name: id, type: "url" as const })),
        { id: "pinned", name: "Pinned", type: "checkbox" },
      ];
      const preset = "https://example.test/preset";
      const form: NotionForm = {
        ...FORM,
        defaults: [
          ...FORM.defaults,
          { propertyId: "pinned", type: "checkbox", value: false },
          ...(mapping
            ? [{ propertyId: mapping, type: "url" as const, value: preset }]
            : []),
        ],
        defaultUrl: mapping ? undefined : preset,
        urlPropertyId: mapping,
      };
      const { requests, runtime } = editorRuntime(form, properties);
      await renderFormEditor(runtime, form);
      await click("フォームを保存");
      expect(pageCreates(requests)).toHaveLength(0);
      const mutation = requests.mock.calls
        .map(([request]) => request)
        .find((request) => request.action === "notionMutateForm")?.mutation;
      if (mutation?.operation !== "update") {
        throw new Error("Missing form update");
      }
      const stored = mutation.form;
      expect(stored.urlPropertyId).toBe(mapping);
      const verifyClip = async (tab: typeof INITIAL_TAB | null) => {
        const clip = testRuntime({
          forms: [stored],
          getActive: async () => Result.succeed(tab),
          respond: (request) =>
            request.action === "notionGetDatabaseSchema"
              ? Result.succeed(schema(SOURCE_A, properties))
              : Result.succeed(PAGE),
        });
        await render(clip.runtime);
        await click("「記事」を選択");
        await click("保存");
        expect(pageCreates(clip.requests)).toMatchObject([
          {
            title: tab?.title ?? "初期タイトル",
            url: tab?.url ?? preset,
            values: [{ propertyId: "pinned", type: "checkbox", value: false }],
          },
        ]);
        await click("一覧に戻る");
      };
      await verifyClip(INITIAL_TAB);
      await verifyClip(null);
    }
  );

  it("reopens an explicit off default and can remove it independently", async () => {
    const form: NotionForm = {
      ...FORM,
      defaults: [{ propertyId: "pinned", type: "checkbox", value: false }],
    };
    const { requests, runtime } = editorRuntime(form, [
      { id: "pinned", name: "Pinned", type: "checkbox" },
    ]);
    await renderFormEditor(runtime, form);
    expect(getInput("Pinned").checked).toBe(false);
    await click("「Pinned」の割当を解除");
    await click("フォームを保存");

    const update = requests.mock.calls
      .map(([request]) => request)
      .find((request) => request.action === "notionMutateForm")?.mutation;
    expect(update).toMatchObject({
      form: { defaults: [] },
      operation: "update",
    });
  });

  it("disables the open destination picker while the form is being saved", async () => {
    const pending = deferred<unknown>();
    const { requests, runtime } = testRuntime({
      respond: (request) => {
        switch (request.action) {
          case "notionListDatabases":
            return Result.succeed([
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
            return Result.succeed(schema(request.dataSourceId));
          default:
            return pending.promise;
        }
      },
    });
    await renderFormEditor(runtime, FORM);
    await click("保存先を変更");
    const search = getInput("保存先を検索");
    expect(search.disabled).toBe(false);
    await click("フォームを保存");
    expect(search.disabled).toBe(true);
    const candidates = [
      ...dom.window.document.querySelectorAll('[role="option"]'),
    ];
    expect(candidates).toHaveLength(2);
    expect(
      candidates.every(
        (option) => option.getAttribute("aria-disabled") === "true"
      )
    ).toBe(true);
    expect(pageCreates(requests)).toHaveLength(0);
    await act(async () => {
      pending.complete(Result.succeed([FORM]));
      await flush(dom.window);
    });
  });

  it("keeps a missing assignment blocked even if no URL columns remain", async () => {
    const form: NotionForm = { ...FORM, urlPropertyId: "lost-column" };
    const { requests, runtime } = editorRuntime(form, []);
    await renderFormEditor(runtime, form);
    expect(getButton("フォームを保存").disabled).toBe(true);
    expect(dom.window.document.body.textContent).toContain(
      "元ページの URL を入れる列を選び直してください。"
    );
    expect(
      requests.mock.calls.some(
        ([request]) => request.action === "notionMutateForm"
      )
    ).toBe(false);
  });

  it("requires an explicit replacement when an existing URL mapping is lost", async () => {
    const form: NotionForm = {
      ...FORM,
      defaults: [
        ...FORM.defaults,
        { propertyId: "old-url", type: "url", value: FORM.defaultUrl ?? "" },
      ],
      defaultUrl: undefined,
      urlPropertyId: "old-url",
    };
    const { requests, runtime } = editorRuntime(form, [
      { id: "new-url", name: "代替URL", type: "url" },
    ]);
    await renderFormEditor(runtime, form);
    expect(getButton("フォームを保存").disabled).toBe(true);
    expect(dom.window.document.body.textContent).toContain(
      "元ページの URL を入れる列を選び直してください。"
    );
    const trigger = [...dom.window.document.querySelectorAll("label")].find(
      (label) => label.textContent === "元ページの URL を入れる列"
    )?.control;
    if (!trigger) {
      throw new Error("Missing URL column selector");
    }
    await act(async () => {
      await selectBaseUiOption(dom.window, trigger, "代替URL");
    });
    expect(getInput("取得できない場合の URL").value).toBe(FORM.defaultUrl);
    await click("フォームを保存");
    expect(requests).toHaveBeenCalledWith({
      action: "notionMutateForm",
      mutation: {
        form: {
          ...form,
          defaults: [
            form.defaults[0],
            { propertyId: "new-url", type: "url", value: FORM.defaultUrl },
          ],
          urlPropertyId: "new-url",
        },
        operation: "update",
      },
    });
  });
});

describe("Notion Options management", () => {
  it("starts a clip on the same pane after creating a form and sends only on clip save", async () => {
    const { runtime, requests } = testRuntime({
      forms: [],
      getActive: async () => Result.fail("tab unavailable"),
      respond: async (request) => {
        switch (request.action) {
          case "notionListDatabases":
            return Result.succeed([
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
    await act(async () => {
      root.render(
        <NotionOptionsPane
          focusRequest={null}
          navigationGuard={{ current: null }}
          navigate={navigate}
          notify={notify}
          runtime={runtime}
        />
      );
      await flush(dom.window);
    });
    await click("最初のフォームを作成");
    expect(dom.window.document.activeElement).toBe(getInput("フォーム名"));
    await edit("フォーム名", "あとで読む");
    await click("保存先を選択");
    const option =
      dom.window.document.querySelector<HTMLElement>('[role="option"]');
    expect(option?.textContent).toBe("記事一覧");
    await act(async () => {
      option?.click();
      await flush(dom.window);
    });
    await click("フォームを保存");
    expect(pageCreates(requests)).toHaveLength(0);
    await click("このフォームでクリップ");
    expect(heading()).toBe("あとで読む");
    expect(dom.window.document.body.textContent).toContain(
      "タイトルと URL は手入力できます。"
    );
    expect(pageCreates(requests)).toHaveLength(0);

    await edit("タイトル", "手入力の記事");
    await edit("元ページの URL", "https://example.test/manual");
    await click("一覧に戻る");
    await click("編集に戻る");
    expect(getInput("タイトル").value).toBe("手入力の記事");
    await click("保存");
    expect(pageCreates(requests)).toMatchObject([
      { title: "手入力の記事", url: "https://example.test/manual" },
    ]);
    expect(navigate).not.toHaveBeenCalled();
  });
});

describe("Notion clip pane", () => {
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

    await click("「記事」を選択");
    expect(heading()).toBe("記事");
    expect(dom.window.document.activeElement?.tagName).toBe("H2");
    expect(runtime.getActiveTab).toHaveBeenCalledWith({
      fallbackToWebTab: false,
    });
    expect(requests).toHaveBeenCalledWith({
      action: "notionGetDatabaseSchema",
      databaseId: DATABASE,
      dataSourceId: SOURCE_A,
      includeDatabaseUrl: true,
    });

    await act(async () => {
      schemaResponse.complete(Result.succeed(schema()));
      tabResponse.complete(Result.succeed(INITIAL_TAB));
      await flush(dom.window);
    });
    expect(getInput("タイトル").value).toBe(INITIAL_TAB.title);
    expect(getInput("元ページの URL").value).toBe(INITIAL_TAB.url);
    await edit("タイトル", "編集したタイトル");
    await edit("元ページの URL", "https://example.test/edited");

    await act(async () => {
      const button = getButton("保存");
      button.focus();
      button.click();
      button.click();
      await flush(dom.window);
    });
    expect(getButton("保存中").getAttribute("aria-disabled")).toBe("true");
    expect(getInput("タイトル").value).toBe("編集したタイトル");
    expect(getButton("一覧に戻る").disabled).toBe(true);
    expect(
      dom.window.document.querySelector('[role="status"]')?.textContent
    ).toContain("保存中");
    expect(pageCreates(requests)).toEqual([
      {
        action: "notionCreatePage",
        formId: FORM_A,
        revision: 1,
        title: "編集したタイトル",
        url: "https://example.test/edited",
        values: [],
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
    await click("一覧に戻る");
    expect(dom.window.document.activeElement).toBe(getButton("「記事」を選択"));
  });

  it("collapses additional properties beyond the first three behind a toggle", async () => {
    const extra: NotionDatabaseSchema["properties"] = [1, 2, 3, 4, 5].map(
      (index) => ({
        id: `field-${index}`,
        name: `フィールド${index}`,
        type: "rich_text",
      })
    );
    const { runtime } = testRuntime({
      respond: () => Result.succeed(schema(SOURCE_A, extra)),
    });
    await render(runtime);
    await click("「記事」を選択");
    const fieldLabels = () =>
      [...dom.window.document.querySelectorAll("label")].map((label) =>
        label.textContent?.trim()
      );
    expect(fieldLabels()).toContain("フィールド1");
    expect(fieldLabels()).toContain("フィールド3");
    expect(fieldLabels()).not.toContain("フィールド4");
    expect(fieldLabels()).not.toContain("フィールド5");
    await click("さらに2件のフィールド");
    expect(fieldLabels()).toContain("フィールド4");
    expect(fieldLabels()).toContain("フィールド5");
    await click("フィールドを閉じる");
    expect(fieldLabels()).not.toContain("フィールド4");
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
    await click("「記事」を選択");
    await click("一覧に戻る");
    await click("「別のフォーム」を選択");
    expect(getInput("タイトル").value).toBe("2番目のタブ");
    await edit("タイトル", "編集中");
    await act(async () => {
      oldSchema.complete(Result.succeed(schema()));
      oldTab.complete(Result.succeed(INITIAL_TAB));
      await flush(dom.window);
    });
    expect(heading()).toBe("別のフォーム");
    expect(getInput("タイトル").value).toBe("編集中");
  });

  it("uses stored title and link defaults when the popup's active URL is unsupported", async () => {
    const { runtime } = testRuntime({
      getActive: async () =>
        Result.succeed({ id: 1, title: "設定", url: "chrome://settings" }),
    });
    await render(runtime);
    await click("「記事」を選択");
    expect(getInput("タイトル").value).toBe("初期タイトル");
    expect(getInput("元ページの URL").value).toBe(FORM.defaultUrl);
    expect(dom.window.document.body.textContent).toContain(
      "タイトルと URL は手入力できます"
    );
    expect(runtime.getActiveTab).toHaveBeenCalledWith({
      fallbackToWebTab: false,
    });
  });

  it("permits the existing web-tab fallback on Options and explains where the values came from", async () => {
    const { runtime } = testRuntime();
    await render(runtime, "options");
    await click("「記事」を選択");
    expect(runtime.getActiveTab).toHaveBeenCalledWith();
    expect(getInput("元ページの URL").value).toBe(INITIAL_TAB.url);
    expect(dom.window.document.body.textContent).toContain(
      "同じウィンドウの直近の Web タブから入力"
    );
  });

  it("offers token settings and prevents the save when the token disappears during editing", async () => {
    const { runtime, requests } = testRuntime();
    await render(runtime);
    await click("「記事」を選択");
    await edit("タイトル", "トークン変更前の入力");
    await runtime.storageLocalRemove("notionApiToken");
    await click("保存");
    expect(notify.error).toHaveBeenCalledWith(
      expect.objectContaining({
        description: expect.any(Object),
        title: "Notion の連携トークンを設定してください。",
      })
    );
    expect(pageCreates(requests)).toHaveLength(0);
    expect(getInput("タイトル").value).toBe("トークン変更前の入力");
    await click("設定を開く");
    expect(navigate).not.toHaveBeenCalled();
    await click("破棄して移動");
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
    await click("「記事」を選択");
    expect(dom.window.document.body.textContent).toContain(
      "保存先の項目が変更されました。入力内容を見直してください。"
    );
    expect(getInput("型を変更した項目").value).toBe("");
    await click("保存");
    expect(pageCreates(requests)).toEqual([
      {
        action: "notionCreatePage",
        formId: FORM_A,
        revision: 1,
        title: INITIAL_TAB.title,
        url: INITIAL_TAB.url,
        values: [{ propertyId: "tags", type: "multi_select", value: ["keep"] }],
      },
    ]);
  });

  it("blocks a save when the form's URL column no longer exists", async () => {
    const { runtime, requests } = testRuntime({
      forms: [{ ...FORM, urlPropertyId: "removed" }],
    });
    await render(runtime);
    await click("「記事」を選択");
    expect(getInput("元ページの URL").value).toBe(INITIAL_TAB.url);
    expect(getButton("保存").getAttribute("aria-disabled")).toBe("true");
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

  it("shows field errors before sending malformed input", async () => {
    const { runtime, requests } = testRuntime();
    await render(runtime);
    await click("「記事」を選択");
    await edit("タイトル", "");
    await edit("元ページの URL", "javascript:bad()");
    await click("保存");
    expect(getInput("タイトル").getAttribute("aria-invalid")).toBe("true");
    expect(getInput("元ページの URL").getAttribute("aria-invalid")).toBe(
      "true"
    );
    expect(pageCreates(requests)).toHaveLength(0);
  });

  it("offers a verified destination link and stops popup resubmission after an unverified response", async () => {
    const databaseUrl = "https://www.notion.so/bookmarks";
    const { runtime, requests } = testRuntime({
      respond: (request) =>
        request.action === "notionGetDatabaseSchema"
          ? Result.succeed({ ...schema(), databaseUrl })
          : Result.succeed({ ...PAGE, url: "http://example.test/untrusted" }),
    });
    await render(runtime);
    await click("「記事」を選択");
    await edit("タイトル", "消えない入力");
    await click("保存");

    const { body } = dom.window.document;
    expect(body.textContent).toContain("保存先 記事一覧");
    expect(body.textContent).toContain("記事タイトル 消えない入力");
    expect(body.textContent).toContain("ポップアップが閉じます");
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

  it.each(["保存済み", "未作成を確認して再送"])(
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
      await click("「記事」を選択");
      await edit("タイトル", "送信した記事");
      await click("保存");

      const { body } = dom.window.document;
      expect(body.textContent).toContain("保存先名を検索");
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
        await runtime.storageLocalSet({
          notionApiToken: "ntn_recovered_for_test",
        });
        expect(pageCreates(requests)).toHaveLength(1);
        expect(body.querySelector("form")).toBeNull();
      }
      await click(decision);
      if (decision === "保存済み") {
        expect(pageCreates(requests)).toHaveLength(1);
        expect(getButton("「記事」を選択")).toBeDefined();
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
    await click("「記事」を選択");
    expect(getInput("状態").value).toBe("旧状態");
    await edit("タイトル", "維持するタイトル");
    await click("保存");
    expect(getInput("状態").value).toBe("");
    expect(dom.window.document.body.textContent).toContain(
      "入力内容を見直してください"
    );
    expect(getInput("タイトル").value).toBe("維持するタイトル");
    expect(getInput("元ページの URL").value).toBe(INITIAL_TAB.url);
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
    await click("「記事」を選択");
    await edit("タイトル", "自分の入力");
    await edit("関連 URL", "https://example.test/related");
    const latest = {
      ...FORM,
      dataSourceId: SOURCE_B,
      name: "新しいフォーム名",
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
    expect(getInput("タイトル").value).toBe("自分の入力");
    expect(getButton("保存").getAttribute("aria-disabled")).toBe("true");
    await click("フォームを再読み込み");
    expect(heading()).toBe("新しいフォーム名");
    expect(getInput("タイトル").value).toBe("自分の入力");
    expect(getInput("関連 URL").value).toBe("https://example.test/related");
    expect(runtime.getActiveTab).toHaveBeenCalledTimes(1);
    await click("保存");
    expect(pageCreates(requests)).toHaveLength(1);
    expect(pageCreates(requests)[0]).toMatchObject({
      revision: 2,
      title: "自分の入力",
    });
  });
});
