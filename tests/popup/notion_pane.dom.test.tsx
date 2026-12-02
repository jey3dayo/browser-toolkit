import { Result } from "@praha/byethrow";
import type { JSDOM } from "jsdom";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { safeParse } from "valibot";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { NotionArticleMetadata } from "@/popup/notion_article";
import type { NotionArticleContent } from "@/popup/notion_article_blocks";
import type { HomeFocusRequest, PaneSurface } from "@/popup/panes";
import { NotionPane } from "@/popup/panes/NotionPane";
import { NotionFormEditor } from "@/popup/panes/notion/NotionFormEditor";
import { NotionOptionsPane } from "@/popup/panes/notion/NotionOptionsPane";
import { DESTINATION_QUERY_DEBOUNCE_MS } from "@/popup/panes/notion/useDestinationQuerySearch";
import type { PopupRuntime } from "@/popup/runtime";
import { createStoryPopupRuntime } from "@/popup/storybook/createStoryPopupRuntime";
import {
  NOTION_DESTINATION_QUERY_MAX_LENGTH,
  NOTION_PROTOCOL_VERSION,
  type NotionDatabaseOption,
  type NotionDatabaseSchema,
  type NotionError,
  type NotionForm,
  type NotionRequest,
  NotionRequestSchema,
} from "@/schemas/notion";
import { flush } from "../helpers/async";
import { inputValue, selectBaseUiOption } from "../helpers/forms";
import { createPopupDom } from "../helpers/popupDom";

const FORM_A = "b7c65d60-0c76-4482-b715-2a42e98070fe";
const FORM_B = "eccd903e-f9c8-4398-92d4-6953a22f27a2";
const FORM_C = "0d4b7a55-7a1e-4f0c-9d0b-3f1f5f6f7a10";
const DATABASE = "295ea6a4-eaa8-4aac-836e-70f58b27a4a4";
const SOURCE_A = "7a0f31ae-5cca-42d9-9ef5-0235c21b9508";
const SOURCE_B = "5ca3991f-d32d-44db-ac13-ab9d06cebe75";
const SOURCE_C = "c1a0a4f2-52b7-4d0e-8a44-0f6a1f9f6b21";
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
  detectExistingPages: false,
  id: FORM_A,
  revision: 1,
  schemaVersion: 1,
};
const SECOND_FORM = {
  ...FORM,
  dataSourceId: SOURCE_B,
  id: FORM_B,
};

const CONNECTION_ID = "a".repeat(64);
const EDIT_ARTICLES = /^「記事一覧 · .*」を編集$/u;
const CHOOSE_ARTICLES = /^「記事一覧 · .*」を選択$/u;
const CHOOSE_OTHER = /^「別の保存先 · .*」を選択$/u;

function searchResult(options: NotionDatabaseOption[], incomplete = false) {
  return Result.succeed({ incomplete, options });
}

const fixedStatus = { propertyId: "state", type: "status" } as const;
const STATUS_FORMS = [
  { ...FORM, defaults: [{ ...fixedStatus, value: "unread-id" }] },
  {
    ...FORM,
    defaults: [{ ...fixedStatus, value: "reference-id" }],
    id: FORM_B,
  },
] satisfies NotionForm[];
const STATUS_COLUMNS = [
  {
    id: "state",
    name: "状態",
    options: [
      { id: "unread-id", name: "未読" },
      { id: "reference-id", name: "資料" },
    ],
    type: "status",
  },
] satisfies NotionDatabaseSchema["properties"];
const MORE_FIELDS = /^さらに\d+件/u;
const CHOOSE_UNREAD = /状態 = 未読.*を選択/u;
const CHOOSE_REFERENCE = /状態 = 資料.*を選択/u;
const DELETE_REFERENCE = /状態 = 資料.*を削除/u;

const DELETE_ARTICLES = /^「記事一覧 · .*」を削除$/u;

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
  lastFormId,
  token = "ntn_example_for_test",
  getActive = async () => Result.succeed(INITIAL_TAB),
  resolveDestinations = (pairs) =>
    pairs.map((pair) => ({
      ...pair,
      label: pair.dataSourceId === SOURCE_B ? "別の保存先" : "記事一覧",
    })),
  getRecent,
  getTab,
  readArticle,
  readContent,
  watchTab,
  respond = (request) =>
    request.action === "notionGetDatabaseSchema"
      ? Result.succeed(schema(request.dataSourceId))
      : Result.succeed(PAGE),
}: {
  forms?: NotionForm[];
  lastFormId?: string;
  token?: string;
  getActive?: PopupRuntime["getActiveTab"];
  getRecent?: PopupRuntime["getRecentWebTab"];
  getTab?: PopupRuntime["getTab"];
  readArticle?: PopupRuntime["readNotionArticle"];
  readContent?: PopupRuntime["readNotionArticleContent"];
  watchTab?: PopupRuntime["watchNotionTab"];
  resolveDestinations?: (
    pairs: Extract<
      NotionRequest,
      { action: "notionResolveDestinations" }
    >["destinations"]
  ) =>
    | NotionDatabaseOption[]
    | Result.Failure<NotionError>
    | Promise<NotionDatabaseOption[]>;
  respond?: (request: NotionRequest) => unknown | Promise<unknown>;
} = {}) {
  const base = createStoryPopupRuntime({
    local: {
      notionApiToken: token,
      notionForms: forms,
      notionLastFormId: lastFormId,
    },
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
    if (parsed.output.action === "notionReadForms") {
      const stored = await base.storageLocalGet(["notionForms"]);
      return Result.succeed(
        Result.isSuccess(stored)
          ? Result.succeed(stored.value.notionForms ?? [])
          : stored
      );
    }
    if (parsed.output.action === "notionResolveDestinations") {
      const resolved = await resolveDestinations(parsed.output.destinations);
      return Result.succeed(
        Array.isArray(resolved)
          ? Result.succeed(
              resolved.map((destination) => ({
                ...destination,
                connectionId: CONNECTION_ID,
              }))
            )
          : resolved
      );
    }
    return Result.succeed(await requests(parsed.output));
  }
  const runtime = {
    ...base,
    getActiveTab: vi.fn(getActive),
    getRecentWebTab: vi.fn(getRecent ?? getActive),
    getTab: vi.fn(getTab ?? base.getTab),
    isExtensionPage: true,
    openUrl: vi.fn<(url: string) => void>(),
    readNotionArticle: vi.fn(readArticle ?? base.readNotionArticle),
    readNotionArticleContent: vi.fn(
      readContent ?? base.readNotionArticleContent
    ),
    sendMessageToBackground: send,
    watchNotionTab: watchTab ?? base.watchNotionTab,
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

async function renderDirect(
  runtime: PopupRuntime,
  clipIntent: HomeFocusRequest | null = null,
  clipTabId: number | null = null
) {
  await act(async () => {
    root.render(
      <NotionPane
        clipIntent={clipIntent}
        clipTabId={clipTabId}
        direct
        navigate={navigate}
        notify={notify}
        runtime={runtime}
        surface="popup"
      />
    );
    await flush(dom.window);
  });
}

function focusSearchStandIn(): HTMLInputElement {
  const input = dom.window.document.createElement("input");
  dom.window.document.body.append(input);
  input.focus();
  return input;
}

function destinationBlock() {
  return dom.window.document.querySelector(".notion-clip-destination")
    ?.textContent;
}

async function renderOptions(runtime: PopupRuntime, newForm = false) {
  await act(async () => {
    root.render(
      <NotionOptionsPane
        focusRequest={newForm ? { target: "notion-new-form" } : null}
        navigationGuard={{ current: null }}
        navigate={navigate}
        notify={notify}
        runtime={runtime}
      />
    );
    await flush(dom.window);
  });
}

async function replaceToken(runtime: PopupRuntime, token: string) {
  await act(async () => {
    await runtime.storageLocalSet({ notionApiToken: token });
    for (const listener of storageChangeListeners) {
      listener({ notionApiToken: { newValue: token } }, "local");
    }
    await flush(dom.window);
  });
}

function getButton(label: string | RegExp): HTMLButtonElement {
  const match = [...dom.window.document.querySelectorAll("button")].find(
    (button) => {
      const name =
        button.getAttribute("aria-label") ?? button.textContent?.trim() ?? "";
      return typeof label === "string" ? name === label : label.test(name);
    }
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

function clipActionTrigger(): HTMLButtonElement {
  const control = [...dom.window.document.querySelectorAll("label")].find(
    (label) => label.textContent?.trim() === "保存方法"
  )?.control;
  if (!(control instanceof dom.window.HTMLButtonElement)) {
    throw new Error("Clip action select not found");
  }
  return control;
}

function clipActionDescriptionText(): string | undefined {
  const id = clipActionTrigger().getAttribute("aria-describedby");
  return id
    ? (dom.window.document.getElementById(id)?.textContent ?? undefined)
    : undefined;
}

function saveButton(): HTMLButtonElement {
  const match = dom.window.document.querySelector<HTMLButtonElement>(
    "button.notion-save-button"
  );
  if (!match) {
    throw new Error("Save button not found");
  }
  return match;
}

async function clickSave() {
  await act(async () => {
    saveButton().click();
    await flush(dom.window);
  });
}

async function click(label: string | RegExp) {
  await act(async () => {
    getButton(label).click();
    await flush(dom.window);
  });
}

async function openRow(name: string) {
  await click(`「${name}」の値の編集`);
}

function menuItems(): HTMLElement[] {
  return [
    ...dom.window.document.querySelectorAll<HTMLElement>(
      '[role="menuitem"], [role="menuitemcheckbox"]'
    ),
  ];
}

function menuItem(name: string): HTMLElement {
  const match = menuItems().find((item) => item.textContent?.trim() === name);
  if (!match) {
    throw new Error(`Menu item not found: ${name}`);
  }
  return match;
}

async function chooseMenuItem(name: string) {
  await act(async () => {
    menuItem(name).click();
    await flush(dom.window);
  });
}

async function chooseFieldFromMenu(trigger: string, name: string) {
  await click(trigger);
  await chooseMenuItem(name);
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

function reloadedTabs(firstTitle: string, laterTitle: string) {
  return vi
    .fn<PopupRuntime["getActiveTab"]>()
    .mockResolvedValueOnce(
      Result.succeed({ ...INITIAL_TAB, title: firstTitle })
    )
    .mockResolvedValue(Result.succeed({ ...INITIAL_TAB, title: laterTitle }));
}

function reloadWatch(reloads: () => number) {
  return { changed: () => false, reloads, stop: vi.fn() };
}

const realSetTimeout = globalThis.setTimeout;
const noop = () => undefined;
const MISSING_DESTINATION_HINT =
  "保存先が一覧に出ないときは、Notion でそのデータベースに連携を追加して「再取得」を押してください。";
const RETURN_TO_TOKEN_SETTINGS = "連携トークンの設定に戻る";
const acceptDestinationChange = (proceed: () => void) => proceed();

async function renderFormEditor(
  runtime: PopupRuntime,
  form: NotionForm,
  onDirtyChange: (dirty: boolean) => void = noop
) {
  await act(async () => {
    root.render(
      <NotionFormEditor
        confirmDestinationChange={acceptDestinationChange}
        form={form}
        onCancel={noop}
        onDirtyChange={onDirtyChange}
        onOpenTokenSettings={noop}
        onReload={noop}
        onSaved={noop}
        runtime={runtime}
        savedToken="ntn_example_for_test"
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
        return searchResult([
          {
            databaseId: form.databaseId,
            dataSourceId: form.dataSourceId,
            label: "記事一覧",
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
  it("opens the new form directly without resolving destinations of saved forms", async () => {
    const resolveDestinations = vi.fn(() => []);
    const { runtime } = testRuntime({
      forms: [FORM, SECOND_FORM],
      resolveDestinations,
    });
    await renderOptions(runtime, true);
    expect(getButton("既存 DB を接続")).toBeDefined();
    expect(resolveDestinations).not.toHaveBeenCalled();
  });

  it("looks up only the saved destination until a replacement is requested", async () => {
    const resolveDestinations = vi.fn((pairs) =>
      pairs.map((pair: NotionDatabaseOption) => ({
        ...pair,
        label: "記事一覧",
      }))
    );
    const { requests, runtime } = testRuntime({
      resolveDestinations,
      respond: (request) =>
        request.action === "notionListDatabases"
          ? searchResult([])
          : Result.succeed(schema()),
    });
    await renderOptions(runtime);
    await click(EDIT_ARTICLES);
    expect(getButton("フォームを保存").disabled).toBe(false);
    expect(resolveDestinations).toHaveBeenCalledExactlyOnceWith([
      { databaseId: DATABASE, dataSourceId: SOURCE_A },
    ]);
    expect(requests).toHaveBeenCalledExactlyOnceWith({
      action: "notionGetDatabaseSchema",
      allowStale: true,
      databaseId: DATABASE,
      dataSourceId: SOURCE_A,
      version: NOTION_PROTOCOL_VERSION,
    });
    await click("保存先を変更");
    expect(requests).toHaveBeenCalledWith({
      action: "notionListDatabases",
      allowStale: true,
      preview: true,
      version: NOTION_PROTOCOL_VERSION,
    });
    await click("編集に戻る");
    expect(dom.window.document.activeElement).toBe(getButton("保存先を変更"));
  });

  describe("while Notion cannot be reached", () => {
    const NOW = new Date(2026, 11, 2, 15, 30);
    const pageText = () => dom.window.document.body.textContent ?? "";

    beforeEach(() => {
      vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it("stays editable on the last answers, shows when they were fetched and asks Notion again on request", async () => {
      let stale: NotionDatabaseSchema["stale"] = {
        error: { kind: "rate-limited", status: 429 },
        fetchedAt: new Date(2026, 11, 2, 14, 50).toISOString(),
      };
      const { requests, runtime } = testRuntime({
        resolveDestinations: (pairs) =>
          pairs.map((pair) => ({
            ...pair,
            label: "記事一覧",
            ...(stale && { fetchedAt: stale.fetchedAt }),
          })),
        respond: () => Result.succeed({ ...schema(), ...(stale && { stale }) }),
      });
      await renderOptions(runtime);
      expect(pageText()).toContain("14:50 に取得した情報を表示しています。");
      await click(EDIT_ARTICLES);
      expect(pageText()).toContain(
        "Notion の利用上限に達しました。時間をおいてお試しください。"
      );
      expect(pageText()).toContain("14:50 に取得した情報を表示しています。");
      expect(getButton("フォームを保存").disabled).toBe(false);

      stale = undefined;
      await click("再取得");
      expect(requests).toHaveBeenLastCalledWith({
        action: "notionGetDatabaseSchema",
        allowStale: true,
        databaseId: DATABASE,
        dataSourceId: SOURCE_A,
        refresh: true,
        version: NOTION_PROTOCOL_VERSION,
      });
      expect(pageText()).not.toContain("に取得した情報を表示しています。");
      expect(pageText()).not.toContain("Notion の利用上限に達しました。");
    });

    it("names the day when the last answers are from another day", async () => {
      const { runtime } = testRuntime({
        respond: () =>
          Result.succeed({
            ...schema(),
            stale: {
              error: { kind: "network" },
              fetchedAt: new Date(2026, 11, 1, 16, 5).toISOString(),
            },
          }),
      });
      await renderFormEditor(runtime, FORM);
      expect(pageText()).toContain(
        "12/1 16:05 に取得した情報を表示しています。"
      );
    });
  });

  it("keeps detection and mappings on a save failure and asks to reload a conflicting revision", async () => {
    const form: NotionForm = {
      ...FORM,
      defaultUrl: undefined,
      urlPropertyId: "source",
    };
    const replies = [{ kind: "storage" }, { kind: "stale-form" }];
    const { requests, runtime } = testRuntime({
      respond: (request) =>
        request.action === "notionGetDatabaseSchema"
          ? Result.succeed(
              schema(SOURCE_A, [{ id: "source", name: "Source", type: "url" }])
            )
          : Result.fail(replies.shift()),
    });
    await renderFormEditor(runtime, form);
    const detection =
      dom.window.document.querySelector<HTMLElement>('[role="switch"]');
    expect(detection?.getAttribute("aria-checked")).toBe("false");
    await act(async () => {
      detection?.click();
      await flush(dom.window);
    });
    await openRow("Title");
    await edit("取得できない場合のタイトル", "編集中のタイトル");
    await click("フォームを保存");
    expect(
      dom.window.document.querySelector('[role="alert"]')?.textContent
    ).toContain("フォームを保存できませんでした。もう一度お試しください。");
    expect(detection?.getAttribute("aria-checked")).toBe("true");
    expect(getInput("取得できない場合のタイトル").value).toBe(
      "編集中のタイトル"
    );

    await click("フォームを保存");
    expect(requests).toHaveBeenLastCalledWith({
      action: "notionMutateForm",
      mutation: {
        form: expect.objectContaining({
          clipAction: "bookmark",
          detectExistingPages: true,
          id: form.id,
          revision: form.revision,
          urlPropertyId: "source",
        }),
        operation: "update",
      },
      version: NOTION_PROTOCOL_VERSION,
    });
    expect(pageCreates(requests)).toHaveLength(0);
    expect(
      dom.window.document.querySelector('[role="alert"]')?.textContent
    ).toContain("フォームが変更されました。");
    expect(getButton("フォームを再読み込み").disabled).toBe(false);
    expect(getButton("フォームを保存").disabled).toBe(true);
    expect(getInput("取得できない場合のタイトル").value).toBe(
      "編集中のタイトル"
    );
  });

  it("searches live titles and supplemental names as displayed", async () => {
    const { runtime } = testRuntime({
      respond: (request) =>
        request.action === "notionListDatabases"
          ? searchResult([
              {
                databaseId: DATABASE,
                dataSourceId: SOURCE_A,
                label: "Web Clips",
              },
              {
                databaseId: FORM_B,
                dataSourceId: SOURCE_B,
                label: "Reading Room (20261130)",
                parentLabel: "Library",
                sourceName: "Book Notes",
              },
            ])
          : Result.succeed(schema()),
    });
    await renderFormEditor(runtime, FORM);
    await click("保存先を変更");
    const options = () => [
      ...dom.window.document.querySelectorAll('[role="option"]'),
    ];
    expect(options().map((option) => option.textContent)).toEqual([
      "Web Clips",
      "Reading Room (20261130)Book Notes · Library",
    ]);
    await edit("保存先を検索", "web clips");
    expect(options().map((option) => option.textContent)).toEqual([
      "Web Clips",
    ]);
    await edit("保存先を検索", "20261130");
    expect(options()[0]?.textContent).toContain("Reading Room (20261130)");
    await edit("保存先を検索", "Book Notes");
    expect(options()).toHaveLength(1);
    expect(options()[0]?.getAttribute("aria-disabled")).not.toBe("true");
  });

  it("shows same-titled databases when source names distinguish them", async () => {
    const { runtime } = testRuntime({
      respond: (request) => {
        if (request.action !== "notionListDatabases") {
          return Result.succeed(schema());
        }
        return searchResult([
          {
            databaseId: DATABASE,
            dataSourceId: SOURCE_A,
            label: "Web Clips",
            sourceName: "Articles",
          },
          {
            databaseId: FORM_B,
            dataSourceId: SOURCE_B,
            label: "Web Clips",
            sourceName: "Videos",
          },
          {
            databaseId: DATABASE,
            dataSourceId: "00000000-0000-4000-8000-000000001234",
            label: "Web Clips",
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
      "Web ClipsNotes · Library",
    ]);

    await edit("保存先を検索", "videos");
    expect(options()).toHaveLength(1);
    expect(options()[0]?.textContent).toBe("Web ClipsVideos");
  });

  it("keeps a live title ending in digits for both forms with the same destination", async () => {
    const dataSourceId = "00000000-0000-4000-8000-000020261130";
    const label = "Web Clips (20261130)";
    const form = { ...FORM, dataSourceId };
    const other = { ...form, id: FORM_B };
    const { runtime } = testRuntime({
      forms: [form, other],
      resolveDestinations: () => [
        { databaseId: DATABASE, dataSourceId, label },
      ],
    });
    await render(runtime);
    expect(
      [...dom.window.document.querySelectorAll(".notion-form-row")].map(
        (row) => row.textContent
      )
    ).toEqual([expect.stringContaining(label), expect.stringContaining(label)]);
  });

  it("retains the selected parent title when search no longer includes the destination", async () => {
    const dataSourceId = "00000000-0000-4000-8000-000000001234";
    const destination = {
      databaseId: DATABASE,
      dataSourceId,
      label: "Saved articles",
      parentLabel: "Library",
      sourceName: "Alternate source",
    };
    let searches = 0;
    const form = { ...FORM, defaults: [], defaultUrl: undefined };
    const { runtime } = testRuntime({
      resolveDestinations: (pairs) =>
        pairs.map((pair) =>
          pair.dataSourceId === dataSourceId
            ? destination
            : { ...pair, label: "記事一覧" }
        ),
      respond: (request) => {
        if (request.action === "notionListDatabases") {
          searches += 1;
          return searchResult(searches === 1 ? [destination] : []);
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
    expect(dom.window.document.body.textContent).not.toContain(
      dataSourceId.slice(-8)
    );
  });

  it("keeps the name of a destination chosen from search without resolving it again", async () => {
    const chosen = {
      databaseId: DATABASE,
      dataSourceId: SOURCE_B,
      label: "Reading Room",
      parentLabel: "Library",
    };
    const resolveDestinations = vi.fn(
      (pairs: { databaseId: string; dataSourceId: string }[]) =>
        pairs.map((pair) => ({ ...pair, label: "記事一覧" }))
    );
    const { runtime } = testRuntime({
      resolveDestinations,
      respond: (request) => {
        if (request.action === "notionListDatabases") {
          return searchResult([chosen]);
        }
        if (request.action === "notionGetDatabaseSchema") {
          return Result.succeed(schema(request.dataSourceId));
        }
        return Result.succeed([FORM]);
      },
    });
    await renderFormEditor(runtime, FORM);
    resolveDestinations.mockClear();
    await click("保存先を変更");
    await act(async () => {
      dom.window.document
        .querySelector<HTMLElement>('[role="option"]')
        ?.click();
      await flush(dom.window);
    });

    expect(resolveDestinations).not.toHaveBeenCalled();
    const { textContent } = dom.window.document.body;
    expect(textContent).toContain("Reading Room");
    expect(textContent).toContain("Library");
    expect(textContent).not.toContain("名称不明の保存先");
  });

  it("bypasses the destination cache only when the destination is refreshed", async () => {
    const { runtime } = testRuntime({
      respond: (request) => {
        if (request.action === "notionListDatabases") {
          return searchResult([]);
        }
        if (request.action === "notionGetDatabaseSchema") {
          return Result.succeed(schema(request.dataSourceId));
        }
        return Result.succeed([FORM]);
      },
    });
    const sent = vi.spyOn(runtime, "sendMessageToBackground");
    const refreshFlags = () =>
      sent.mock.calls.flatMap(([request]) => {
        const parsed = safeParse(NotionRequestSchema, request);
        return parsed.success &&
          parsed.output.action === "notionResolveDestinations"
          ? [parsed.output.refresh ?? false]
          : [];
      });
    await renderFormEditor(runtime, FORM);
    expect(refreshFlags()).toEqual([false]);

    await click("保存先を変更");
    await click("再取得");
    expect(refreshFlags()).toEqual([false, true]);
  });

  it("shows the repair action when saved destination resolution fails and reflects a renamed database on retry", async () => {
    let options: NotionDatabaseOption[] = [];
    const liveOption = {
      databaseId: DATABASE,
      dataSourceId: SOURCE_A,
      label: "Renamed database",
      url: "https://app.notion.com/p/saved-destination",
    };
    const { requests, runtime } = testRuntime({
      resolveDestinations: () => options,
      respond: (request) =>
        request.action === "notionGetDatabaseSchema"
          ? Result.succeed(schema())
          : Result.succeed([FORM]),
    });
    await renderFormEditor(runtime, FORM);
    expect(dom.window.document.body.textContent).toContain(
      "保存先の確認が必要です"
    );
    expect(getButton("フォームを保存").disabled).toBe(true);
    options = [liveOption];
    await click("再取得");
    expect(dom.window.document.body.textContent).toContain("Renamed database");
    expect(
      dom.window.document.querySelector(
        'a[href="https://app.notion.com/p/saved-destination"]'
      )
    ).not.toBeNull();
    await click("フォームを保存");
    expect(requests.mock.calls.map(([request]) => request)).toContainEqual({
      action: "notionMutateForm",
      mutation: { form: FORM, operation: "update" },
      version: NOTION_PROTOCOL_VERSION,
    });
  });

  it.each([
    {
      incomplete: false,
      message:
        "選べる保存先がありません。保存先のデータベースを Notion で開き、右上の「•••」から連携を追加して、「再取得」を押してください。",
      name: "Notion returns no destinations",
    },
    {
      incomplete: true,
      message: "一部の保存先を取得できませんでした。再取得してください。",
      name: "Notion search is incomplete",
    },
  ])("guides the user when $name", async ({ message, incomplete }) => {
    const { runtime } = testRuntime({
      respond: (request) =>
        request.action === "notionListDatabases"
          ? searchResult([], incomplete)
          : Result.succeed(schema()),
    });
    await renderFormEditor(runtime, FORM);
    await click("保存先を変更");
    expect(
      dom.window.document.querySelectorAll('[role="option"]')
    ).toHaveLength(0);
    expect(dom.window.document.body.textContent).toContain(message);
    expect(dom.window.document.body.textContent).not.toContain(
      MISSING_DESTINATION_HINT
    );
  });

  it("tells how to make a missing destination appear when some destinations are listed", async () => {
    const { runtime } = testRuntime({
      respond: (request) =>
        request.action === "notionListDatabases"
          ? searchResult([
              {
                databaseId: DATABASE,
                dataSourceId: SOURCE_A,
                label: "記事一覧",
              },
            ])
          : Result.succeed(schema()),
    });
    await renderFormEditor(runtime, FORM);
    await click("保存先を変更");
    expect(
      dom.window.document.querySelectorAll('[role="option"]')
    ).toHaveLength(1);
    expect(dom.window.document.body.textContent).toContain(
      MISSING_DESTINATION_HINT
    );
  });

  describe("while the remaining destinations are still resolving", () => {
    const reading: NotionDatabaseOption = {
      databaseId: DATABASE,
      dataSourceId: SOURCE_B,
      label: "Reading Room",
    };
    const archive: NotionDatabaseOption = {
      databaseId: DATABASE,
      dataSourceId: SOURCE_C,
      label: "Archive Notes",
    };
    const RESOLVING = "残りの保存先を確認しています…";
    const INCOMPLETE =
      "一部の保存先を取得できませんでした。再取得してください。";
    const NO_DESTINATIONS =
      "選べる保存先がありません。保存先のデータベースを Notion で開き、右上の「•••」から連携を追加して、「再取得」を押してください。";

    function resolvingRuntime(
      firstOptions: NotionDatabaseOption[],
      settle: () => unknown
    ) {
      return testRuntime({
        respond: (request) => {
          if (request.action === "notionGetDatabaseSchema") {
            return Result.succeed(schema(request.dataSourceId));
          }
          if (request.action !== "notionListDatabases") {
            return Result.succeed([FORM]);
          }
          return request.settle
            ? settle()
            : Result.succeed({
                incomplete: false,
                options: firstOptions,
                resolving: true,
              });
        },
      });
    }

    function pendingSettles() {
      const resolvers: ((value: unknown) => void)[] = [];
      const settle = () =>
        new Promise<unknown>((resolve) => {
          resolvers.push(resolve);
        });
      return { resolvers, settle };
    }

    const optionLabels = () =>
      [...dom.window.document.querySelectorAll('[role="option"]')].map(
        (option) => option.textContent
      );
    const spinner = () =>
      dom.window.document.querySelector(".mbu-overlay-status");
    const bodyText = () => dom.window.document.body.textContent;
    const listRequests = (
      requests: ReturnType<typeof testRuntime>["requests"]
    ) =>
      requests.mock.calls
        .map(([request]) => request)
        .filter((request) => request.action === "notionListDatabases");

    it("lets the user expand a partial preview to choose a destination beyond it", async () => {
      const { runtime, requests } = testRuntime({
        respond: (request) =>
          request.action === "notionListDatabases"
            ? Result.succeed(
                request.preview
                  ? { hasMore: true, incomplete: false, options: [reading] }
                  : { incomplete: false, options: [reading, archive] }
              )
            : Result.succeed(schema()),
      });
      await renderFormEditor(runtime, FORM);
      await click("保存先を変更");
      expect(optionLabels()).toEqual(["Reading Room"]);
      expect(listRequests(requests)).toHaveLength(1);
      await click("すべての保存先を表示");
      expect(optionLabels()).toEqual(["Reading Room", "Archive Notes"]);
      expect(listRequests(requests).at(-1)).not.toHaveProperty("preview");
    });

    it("draws the first candidates before the remaining ones are resolved and swaps in the settled list", async () => {
      const { resolvers, settle } = pendingSettles();
      const { requests, runtime } = resolvingRuntime([reading], settle);
      await renderFormEditor(runtime, FORM);
      await click("保存先を変更");

      expect(optionLabels()).toEqual(["Reading Room"]);
      expect(spinner()).toBeNull();
      expect(bodyText()).toContain(RESOLVING);
      expect(listRequests(requests)).toEqual([
        {
          action: "notionListDatabases",
          allowStale: true,
          preview: true,
          version: NOTION_PROTOCOL_VERSION,
        },
        {
          action: "notionListDatabases",
          allowStale: true,
          preview: true,
          settle: true,
          version: NOTION_PROTOCOL_VERSION,
        },
      ]);

      await act(async () => {
        resolvers[0]?.(searchResult([reading, archive]));
        await flush(dom.window);
      });
      expect(optionLabels()).toEqual(["Reading Room", "Archive Notes"]);
      expect(bodyText()).not.toContain(RESOLVING);
      expect(listRequests(requests)).toHaveLength(2);
    });

    it("lets the user choose a candidate while the rest is still resolving", async () => {
      const { settle } = pendingSettles();
      const { runtime } = resolvingRuntime([reading], settle);
      await renderFormEditor(runtime, FORM);
      await click("保存先を変更");
      await act(async () => {
        dom.window.document
          .querySelector<HTMLElement>('[role="option"]')
          ?.click();
        await flush(dom.window);
      });

      expect(
        dom.window.document.querySelectorAll('[role="option"]')
      ).toHaveLength(0);
      expect(bodyText()).toContain("Reading Room");
    });

    it("keeps the first candidates and reports an incomplete list when the settle request fails", async () => {
      const { runtime } = resolvingRuntime([reading], () =>
        Result.fail({ kind: "rate-limited" })
      );
      await renderFormEditor(runtime, FORM);
      await click("保存先を変更");

      expect(optionLabels()).toEqual(["Reading Room"]);
      expect(bodyText()).toContain(INCOMPLETE);
      expect(bodyText()).not.toContain(RESOLVING);
      expect(dom.window.document.querySelector('[role="alert"]')).toBeNull();
    });

    it("does not claim there are no destinations until the list is settled", async () => {
      const { resolvers, settle } = pendingSettles();
      const { runtime } = resolvingRuntime([], settle);
      await renderFormEditor(runtime, FORM);
      await click("保存先を変更");

      expect(bodyText()).toContain(RESOLVING);
      expect(bodyText()).not.toContain(NO_DESTINATIONS);

      await act(async () => {
        resolvers[0]?.(searchResult([]));
        await flush(dom.window);
      });
      expect(bodyText()).toContain(NO_DESTINATIONS);
      expect(bodyText()).not.toContain(RESOLVING);
    });

    it("does not let a settle response from before a refresh overwrite the refreshed list", async () => {
      const { resolvers, settle } = pendingSettles();
      const { runtime } = testRuntime({
        respond: (request) => {
          if (request.action === "notionGetDatabaseSchema") {
            return Result.succeed(schema(request.dataSourceId));
          }
          if (request.action !== "notionListDatabases") {
            return Result.succeed([FORM]);
          }
          if (request.settle) {
            return settle();
          }
          return Result.succeed({
            incomplete: false,
            options: request.refresh ? [archive] : [reading],
            resolving: true,
          });
        },
      });
      await renderFormEditor(runtime, FORM);
      await click("保存先を変更");
      expect(optionLabels()).toEqual(["Reading Room"]);

      await click("再取得");
      expect(optionLabels()).toEqual(["Archive Notes"]);
      expect(resolvers).toHaveLength(2);

      await act(async () => {
        resolvers[0]?.(searchResult([reading]));
        await flush(dom.window);
      });
      expect(optionLabels()).toEqual(["Archive Notes"]);
      expect(bodyText()).toContain(RESOLVING);

      await act(async () => {
        resolvers[1]?.(searchResult([archive, reading]));
        await flush(dom.window);
      });
      expect(optionLabels()).toEqual(["Archive Notes", "Reading Room"]);
      expect(bodyText()).not.toContain(RESOLVING);
    });

    it("sends no settle request when the first response is not marked as resolving", async () => {
      const { requests, runtime } = testRuntime({
        respond: (request) =>
          request.action === "notionListDatabases"
            ? searchResult([reading])
            : Result.succeed(schema()),
      });
      await renderFormEditor(runtime, FORM);
      await click("保存先を変更");

      expect(optionLabels()).toEqual(["Reading Room"]);
      expect(bodyText()).not.toContain(RESOLVING);
      expect(listRequests(requests)).toHaveLength(1);
    });
  });

  describe("while searching destinations by the typed text", () => {
    const reading: NotionDatabaseOption = {
      databaseId: DATABASE,
      dataSourceId: SOURCE_B,
      label: "Reading Room",
    };
    const brewery: NotionDatabaseOption = {
      databaseId: DATABASE,
      dataSourceId: SOURCE_C,
      label: "酒蔵の記録",
    };
    const SEARCHING = "保存先を検索しています…";
    const RESOLVING = "残りの保存先を確認しています…";
    const NO_MATCH = "検索に一致する保存先がありません。";
    const INCOMPLETE =
      "一部の保存先を取得できませんでした。再取得してください。";

    type Answer = (request: { query?: string; settle?: true }) => unknown;

    function searchRuntime(
      listed: NotionDatabaseOption[],
      answer: Answer,
      listResolving = false
    ) {
      return testRuntime({
        respond: (request) => {
          if (request.action === "notionGetDatabaseSchema") {
            return Result.succeed(schema(request.dataSourceId));
          }
          if (request.action !== "notionListDatabases") {
            return Result.succeed([FORM]);
          }
          if (request.query !== undefined) {
            return answer(request);
          }
          if (request.settle) {
            return new Promise<unknown>(() => undefined);
          }
          return Result.succeed({
            incomplete: false,
            options: listed,
            ...(listResolving && { resolving: true }),
          });
        },
      });
    }

    const never = () => new Promise<unknown>(() => undefined);
    const optionLabels = () =>
      [...dom.window.document.querySelectorAll('[role="option"]')].map(
        (option) => option.textContent
      );
    const bodyText = () => dom.window.document.body.textContent;
    const queryRequests = (
      requests: ReturnType<typeof testRuntime>["requests"]
    ) =>
      requests.mock.calls
        .map(([request]) => request)
        .filter(
          (request) =>
            request.action === "notionListDatabases" &&
            request.query !== undefined
        );

    async function actFlush(work: () => void) {
      await act(async () => {
        work();
        await flush(realSetTimeout);
      });
    }

    const typeSearch = (value: string) =>
      actFlush(() => inputValue(dom.window, getInput("保存先を検索"), value));

    async function elapse(milliseconds: number) {
      await act(async () => {
        await vi.advanceTimersByTimeAsync(milliseconds);
        await flush(realSetTimeout);
      });
    }

    async function openSearch(runtime: PopupRuntime) {
      await renderFormEditor(runtime, FORM);
      await click("保存先を変更");
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    }

    afterEach(() => {
      vi.useRealTimers();
    });

    it("asks Notion for a one-character search text that the first page of the list does not contain", async () => {
      const { requests, runtime } = searchRuntime(
        [reading],
        () => Result.succeed({ incomplete: false, options: [brewery] }),
        true
      );
      await openSearch(runtime);
      expect(optionLabels()).toEqual(["Reading Room"]);

      await typeSearch("酒");
      expect(optionLabels()).toEqual([]);
      expect(bodyText()).toContain(SEARCHING);
      expect(bodyText()).not.toContain(RESOLVING);
      expect(queryRequests(requests)).toEqual([]);

      await elapse(DESTINATION_QUERY_DEBOUNCE_MS);
      expect(queryRequests(requests)).toEqual([
        {
          action: "notionListDatabases",
          query: "酒",
          version: NOTION_PROTOCOL_VERSION,
        },
      ]);
      expect(optionLabels()).toEqual(["酒蔵の記録"]);
      expect(bodyText()).not.toContain(SEARCHING);
      expect(bodyText()).toContain(RESOLVING);
    });

    it("sends only the last search text when typing continues within the debounce time", async () => {
      const { requests, runtime } = searchRuntime([reading], () =>
        Result.succeed({ incomplete: false, options: [brewery] })
      );
      await openSearch(runtime);

      await typeSearch("酒");
      await elapse(DESTINATION_QUERY_DEBOUNCE_MS - 1);
      await typeSearch("酒蔵");
      await elapse(DESTINATION_QUERY_DEBOUNCE_MS - 1);
      expect(queryRequests(requests)).toEqual([]);

      await elapse(1);
      expect(queryRequests(requests)).toEqual([
        {
          action: "notionListDatabases",
          query: "酒蔵",
          version: NOTION_PROTOCOL_VERSION,
        },
      ]);
    });

    it("swaps in the settled search result after a resolving first answer", async () => {
      const second: NotionDatabaseOption = {
        ...brewery,
        dataSourceId: SOURCE_A,
        label: "酒の本棚",
      };
      const settled = Promise.withResolvers<unknown>();
      const { requests, runtime } = searchRuntime([reading], (request) =>
        request.settle
          ? settled.promise
          : Result.succeed({
              incomplete: false,
              options: [brewery],
              resolving: true,
            })
      );
      await openSearch(runtime);
      await typeSearch("酒");
      await elapse(DESTINATION_QUERY_DEBOUNCE_MS);

      expect(optionLabels()).toEqual(["酒蔵の記録"]);
      expect(bodyText()).toContain(SEARCHING);
      expect(queryRequests(requests)).toEqual([
        {
          action: "notionListDatabases",
          query: "酒",
          version: NOTION_PROTOCOL_VERSION,
        },
        {
          action: "notionListDatabases",
          query: "酒",
          settle: true,
          version: NOTION_PROTOCOL_VERSION,
        },
      ]);

      await act(async () => {
        settled.resolve(searchResult([brewery, second]));
        await flush(realSetTimeout);
      });
      expect(optionLabels()).toEqual(["酒蔵の記録", "酒の本棚"]);
      expect(bodyText()).not.toContain(SEARCHING);
    });

    it("keeps the first search page and reports an incomplete list when the settle request fails", async () => {
      const { runtime } = searchRuntime([reading], (request) =>
        request.settle
          ? Result.fail({ kind: "rate-limited" })
          : Result.succeed({
              incomplete: false,
              options: [brewery],
              resolving: true,
            })
      );
      await openSearch(runtime);
      await typeSearch("酒");
      await elapse(DESTINATION_QUERY_DEBOUNCE_MS);

      expect(optionLabels()).toEqual(["酒蔵の記録"]);
      expect(bodyText()).toContain(INCOMPLETE);
      expect(bodyText()).not.toContain(SEARCHING);
    });

    it("discards an older search answer that arrives after the answer for the newer text", async () => {
      const older = Promise.withResolvers<unknown>();
      const olderOnly: NotionDatabaseOption = {
        ...brewery,
        dataSourceId: SOURCE_A,
        label: "酒蔵だけの古い結果",
      };
      const { runtime } = searchRuntime([reading], ({ query }) =>
        query === "酒"
          ? older.promise
          : Result.succeed({ incomplete: false, options: [brewery] })
      );
      await openSearch(runtime);
      await typeSearch("酒");
      await elapse(DESTINATION_QUERY_DEBOUNCE_MS);
      await typeSearch("酒蔵");
      await elapse(DESTINATION_QUERY_DEBOUNCE_MS);
      expect(optionLabels()).toEqual(["酒蔵の記録"]);

      await act(async () => {
        older.resolve(searchResult([olderOnly]));
        await flush(realSetTimeout);
      });
      expect(optionLabels()).toEqual(["酒蔵の記録"]);
    });

    it("keeps the previous search candidates, narrowed by the new text, until the new answer arrives", async () => {
      const { runtime } = searchRuntime([reading], ({ query }) =>
        query === "酒"
          ? Result.succeed({
              incomplete: false,
              options: [
                brewery,
                { ...brewery, dataSourceId: SOURCE_A, label: "酒場" },
              ],
            })
          : never()
      );
      await openSearch(runtime);
      await typeSearch("酒");
      await elapse(DESTINATION_QUERY_DEBOUNCE_MS);
      expect(optionLabels()).toEqual(["酒蔵の記録", "酒場"]);

      await typeSearch("酒蔵");
      expect(optionLabels()).toEqual(["酒蔵の記録"]);
      expect(bodyText()).toContain(SEARCHING);
    });

    it("puts the listed destinations first and adds the ones only the search found, taking the searched content for shared ones", async () => {
      const listedFirst: NotionDatabaseOption = {
        ...reading,
        label: "B rec",
      };
      const listedSecond: NotionDatabaseOption = {
        ...brewery,
        label: "A rec",
      };
      const { runtime } = searchRuntime([listedFirst, listedSecond], () =>
        Result.succeed({
          incomplete: false,
          options: [
            { ...listedSecond, label: "A rec renamed" },
            { ...brewery, dataSourceId: SOURCE_A, label: "C rec" },
          ],
        })
      );
      await openSearch(runtime);
      await typeSearch("rec");
      await elapse(DESTINATION_QUERY_DEBOUNCE_MS);

      expect(optionLabels()).toEqual(["B rec", "A rec renamed", "C rec"]);
    });

    it("does not claim there is no match while searching, then does once the search finds nothing", async () => {
      const answer = Promise.withResolvers<unknown>();
      const { runtime } = searchRuntime([reading], () => answer.promise);
      await openSearch(runtime);
      await typeSearch("酒");
      expect(bodyText()).toContain(SEARCHING);
      expect(bodyText()).not.toContain(NO_MATCH);

      await elapse(DESTINATION_QUERY_DEBOUNCE_MS);
      expect(bodyText()).toContain(SEARCHING);
      expect(bodyText()).not.toContain(NO_MATCH);

      await act(async () => {
        answer.resolve(searchResult([]));
        await flush(realSetTimeout);
      });
      expect(bodyText()).toContain(NO_MATCH);
      expect(bodyText()).not.toContain(SEARCHING);
    });

    it("keeps the listed matches and reports an incomplete list when the search fails", async () => {
      const bar: NotionDatabaseOption = {
        ...brewery,
        dataSourceId: SOURCE_A,
        label: "酒場",
      };
      const { runtime } = searchRuntime([reading, bar], () =>
        Result.fail({ kind: "rate-limited" })
      );
      await openSearch(runtime);
      await typeSearch("酒");
      await elapse(DESTINATION_QUERY_DEBOUNCE_MS);

      expect(optionLabels()).toEqual(["酒場"]);
      expect(bodyText()).toContain(INCOMPLETE);
      expect(bodyText()).not.toContain(SEARCHING);
      expect(dom.window.document.querySelector('[role="alert"]')).toBeNull();
    });

    it("reports an incomplete list without claiming there is no match when the search fails and nothing listed matches", async () => {
      const { runtime } = searchRuntime([reading], () =>
        Result.fail({ kind: "rate-limited" })
      );
      await openSearch(runtime);
      await typeSearch("酒");
      await elapse(DESTINATION_QUERY_DEBOUNCE_MS);

      expect(optionLabels()).toEqual([]);
      expect(bodyText()).toContain(INCOMPLETE);
      expect(bodyText()).not.toContain(NO_MATCH);
    });

    it("sends no settle request for a search whose text has already changed", async () => {
      const older = Promise.withResolvers<unknown>();
      const { requests, runtime } = searchRuntime([reading], ({ query }) =>
        query === "酒"
          ? older.promise
          : Result.succeed({ incomplete: false, options: [brewery] })
      );
      await openSearch(runtime);
      await typeSearch("酒");
      await elapse(DESTINATION_QUERY_DEBOUNCE_MS);
      await typeSearch("酒蔵");
      await elapse(DESTINATION_QUERY_DEBOUNCE_MS);

      await act(async () => {
        older.resolve(
          Result.succeed({
            incomplete: false,
            options: [brewery],
            resolving: true,
          })
        );
        await flush(realSetTimeout);
      });
      expect(queryRequests(requests)).toEqual([
        {
          action: "notionListDatabases",
          query: "酒",
          version: NOTION_PROTOCOL_VERSION,
        },
        {
          action: "notionListDatabases",
          query: "酒蔵",
          version: NOTION_PROTOCOL_VERSION,
        },
      ]);
    });

    it("goes back to the plain list when the text is cleared and sends no search for blank or overlong text", async () => {
      const { requests, runtime } = searchRuntime([reading], () =>
        Result.succeed({ incomplete: false, options: [brewery] })
      );
      await openSearch(runtime);
      await typeSearch("酒");
      await elapse(DESTINATION_QUERY_DEBOUNCE_MS);
      expect(optionLabels()).toEqual(["酒蔵の記録"]);
      expect(queryRequests(requests)).toHaveLength(1);

      await typeSearch("");
      expect(optionLabels()).toEqual(["Reading Room"]);
      expect(bodyText()).not.toContain(SEARCHING);

      await typeSearch("  ");
      await elapse(DESTINATION_QUERY_DEBOUNCE_MS);
      await typeSearch("a".repeat(NOTION_DESTINATION_QUERY_MAX_LENGTH + 1));
      await elapse(DESTINATION_QUERY_DEBOUNCE_MS);
      expect(queryRequests(requests)).toHaveLength(1);
      expect(bodyText()).not.toContain(SEARCHING);
    });

    it("searches again for the current text when the list is refreshed", async () => {
      const { requests, runtime } = searchRuntime([reading], () =>
        Result.succeed({ incomplete: false, options: [brewery] })
      );
      await openSearch(runtime);
      await typeSearch("酒");
      await elapse(DESTINATION_QUERY_DEBOUNCE_MS);
      expect(queryRequests(requests)).toHaveLength(1);

      await actFlush(() => getButton("再取得").click());
      await elapse(DESTINATION_QUERY_DEBOUNCE_MS);
      expect(queryRequests(requests)).toHaveLength(2);
    });
  });

  it.each([
    { kind: "unauthorized", offersTokenSettings: true },
    { kind: "forbidden", offersTokenSettings: false },
  ] as const)(
    "offers the token settings from a failed destination search only for auth errors ($kind)",
    async ({ kind, offersTokenSettings }) => {
      const { runtime } = testRuntime({
        forms: [],
        respond: (request) =>
          request.action === "notionListDatabases"
            ? Result.fail({ kind })
            : Result.succeed(schema()),
      });
      await renderOptions(runtime);
      await click("最初のフォームを作成");
      await click("既存 DB を接続");
      const names = [...dom.window.document.querySelectorAll("button")].map(
        (button) => button.textContent
      );
      expect(names.includes(RETURN_TO_TOKEN_SETTINGS)).toBe(
        offersTokenSettings
      );
      if (!offersTokenSettings) {
        return;
      }
      await click(RETURN_TO_TOKEN_SETTINGS);
      expect(dom.window.document.activeElement).toBe(
        dom.window.document.querySelector('[data-testid="notion-token"]')
      );
      expect(dom.window.document.body.textContent).not.toContain(
        "新規フォーム"
      );
    }
  );

  it("calls out stale defaults in an existing form and preserves valid choices", async () => {
    const { form, properties } = STALE_DEFAULTS;
    const { requests, runtime } = editorRuntime(form, properties);
    await renderFormEditor(runtime, form);
    expect(dom.window.document.body.textContent).toContain(
      "保存先で変更された項目の初期値を見直してください。"
    );
    await openRow("Title");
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
      version: NOTION_PROTOCOL_VERSION,
    });
  });

  describe("field settings round trip", () => {
    const columns: NotionDatabaseSchema["properties"] = [
      { id: "column-A", name: "項目A", type: "url" },
      { id: "column-B", name: "項目B", type: "url" },
    ];
    const settingsForm: NotionForm = {
      ...FORM,
      defaults: [
        ...FORM.defaults,
        {
          propertyId: "column-B",
          type: "url",
          value: "https://example.test/b",
        },
      ],
      fieldSettings: [
        { hidden: true, propertyId: "column-B", required: true },
        { propertyId: "column-A" },
      ],
      fieldSources: [{ propertyId: "column-A", source: "none", type: "url" }],
    };
    const savedForm = (requests: ReturnType<typeof testRuntime>["requests"]) =>
      requests.mock.calls
        .map(([request]) => request)
        .flatMap((request) =>
          request.action === "notionMutateForm" &&
          request.mutation.operation === "update"
            ? [request.mutation.form]
            : []
        )[0];

    it("saves an untouched form with its settings and their order unchanged", async () => {
      const { requests, runtime } = editorRuntime(settingsForm, columns);
      await renderFormEditor(runtime, settingsForm);
      await click("フォームを保存");
      expect(savedForm(requests)?.fieldSettings).toEqual(
        settingsForm.fieldSettings
      );
    });

    it("keeps a column's settings when its source is changed", async () => {
      const { requests, runtime } = editorRuntime(settingsForm, columns);
      await renderFormEditor(runtime, settingsForm);
      await openRow("項目A");
      await act(async () => {
        await selectBaseUiOption(
          dom.window,
          getButton("「項目A」の値の取得元"),
          "ページ URL"
        );
      });
      await click("フォームを保存");
      const saved = savedForm(requests);
      expect(saved?.fieldSources).toEqual([
        { propertyId: "column-A", source: "url", type: "url" },
      ]);
      expect(saved?.fieldSettings).toEqual(settingsForm.fieldSettings);
    });

    it("drops only settings whose column assignment is gone", async () => {
      const withGone: NotionForm = {
        ...settingsForm,
        fieldSettings: [
          ...(settingsForm.fieldSettings ?? []),
          { propertyId: "column-gone", required: true },
        ],
        fieldSources: [
          ...(settingsForm.fieldSources ?? []),
          { propertyId: "column-gone", source: "none", type: "url" },
        ],
      };
      const { requests, runtime } = editorRuntime(withGone, columns);
      await renderFormEditor(runtime, withGone);
      await click("フォームを保存");
      expect(savedForm(requests)?.fieldSettings).toEqual(
        settingsForm.fieldSettings
      );
    });

    it("does not add a settings key to a form that had none", async () => {
      const { requests, runtime } = editorRuntime(FORM, columns);
      await renderFormEditor(runtime, FORM);
      await click("フォームを保存");
      expect(savedForm(requests)).toBeDefined();
      expect(savedForm(requests)).not.toHaveProperty("fieldSettings");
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
        .find((request) => request.action === "notionMutateForm")?.mutation ?? {
        operation: "missing" as const,
      };
      if (mutation.operation !== "update") {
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
        await click(CHOOSE_ARTICLES);
        await clickSave();
        expect(pageCreates(clip.requests)).toMatchObject([
          {
            title: tab?.title ?? "初期タイトル",
            url: tab?.url ?? preset,
            values: [{ propertyId: "pinned", type: "checkbox", value: false }],
          },
        ]);
        await click("クリップ画面に戻る");
        await click("保存先を切り替え");
      };
      await verifyClip(INITIAL_TAB);
      await verifyClip(null);
    }
  );

  it("offers only compatible date sources and excludes the assigned original URL column", async () => {
    const form: NotionForm = {
      ...FORM,
      defaultUrl: undefined,
      urlPropertyId: "article-url",
    };
    const { requests, runtime } = editorRuntime(form, [
      { id: "article-url", name: "記事 URL", type: "url" },
      { id: "reference-url", name: "参考 URL", type: "url" },
      { id: "date", name: "日付", type: "date" },
    ]);
    await renderFormEditor(runtime, form);
    await click("フィールドを追加");
    expect(menuItems().map((item) => item.textContent?.trim())).toEqual([
      "参考 URL",
      "日付",
    ]);
    await chooseMenuItem("日付");
    await click("「日付」の値の取得元");
    const labels = [
      ...dom.window.document.querySelectorAll('[role="option"]'),
    ].map((option) => option.textContent?.trim());
    expect(labels).toEqual(["公開日", "固定値を設定", "初期値なし✓"]);
    await act(async () => {
      const option =
        dom.window.document.querySelector<HTMLElement>('[role="option"]');
      option?.dispatchEvent(
        new dom.window.MouseEvent("mousemove", { bubbles: true })
      );
      await flush(dom.window);
      option?.click();
      await flush(dom.window);
    });
    await click("フォームを保存");
    expect(requests.mock.calls.map(([request]) => request)).toContainEqual(
      expect.objectContaining({
        action: "notionMutateForm",
        mutation: expect.objectContaining({
          form: expect.objectContaining({
            fieldSources: [
              { propertyId: "date", source: "publication-date", type: "date" },
            ],
            urlPropertyId: "article-url",
          }),
        }),
      })
    );
  });

  it("saves a fixed fallback for a rich-text column mapped to Page Title", async () => {
    const form: NotionForm = {
      ...FORM,
      fieldSources: [
        { propertyId: "headline", source: "page-title", type: "rich_text" },
      ],
    };
    const { requests, runtime } = editorRuntime(form, [
      { id: "headline", name: "見出し", type: "rich_text" },
    ]);
    await renderFormEditor(runtime, form);
    await openRow("見出し");
    const label = [...dom.window.document.querySelectorAll("label")].find(
      (item) => item.textContent === "「見出し」のタイトル取得失敗時の固定値"
    );
    const control = label?.control;
    if (!(control instanceof dom.window.HTMLTextAreaElement)) {
      throw new Error("Page Title fallback field missing");
    }
    await act(async () => {
      inputValue(dom.window, control, "予備の見出し");
      await flush(dom.window);
    });
    await click("フォームを保存");
    expect(requests.mock.calls.map(([request]) => request)).toContainEqual(
      expect.objectContaining({
        action: "notionMutateForm",
        mutation: expect.objectContaining({
          form: expect.objectContaining({
            defaults: expect.arrayContaining([
              {
                propertyId: "headline",
                type: "rich_text",
                value: "予備の見出し",
              },
            ]),
            fieldSources: form.fieldSources,
          }),
        }),
      })
    );
  });

  it("reopens an explicit off default and can remove it independently", async () => {
    const form: NotionForm = {
      ...FORM,
      defaults: [{ propertyId: "pinned", type: "checkbox", value: false }],
    };
    const { requests, runtime } = editorRuntime(form, [
      { id: "pinned", name: "Pinned", type: "checkbox" },
    ]);
    await renderFormEditor(runtime, form);
    await openRow("Pinned");
    expect(getInput("Pinned").checked).toBe(false);
    await chooseFieldFromMenu("「Pinned」の設定", "フィールドを外す");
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
      version: NOTION_PROTOCOL_VERSION,
    });
  });
});

describe("Notion form field rows", () => {
  const columns: NotionDatabaseSchema["properties"] = [
    { id: "col-a", name: "項目A", type: "rich_text" },
    { id: "col-b", name: "項目B", type: "rich_text" },
    { id: "col-c", name: "項目C", type: "rich_text" },
    { id: "day", name: "日付", type: "date" },
    { id: "memo", name: "備考", type: "rich_text" },
    { id: "pinned", name: "Pinned", type: "checkbox" },
    {
      id: "state",
      name: "状態",
      options: [{ id: "inbox", name: "Inbox" }],
      type: "status",
    },
    {
      id: "state2",
      name: "進行",
      options: [{ id: "doing", name: "Doing" }],
      type: "status",
    },
  ];
  const rowsForm: NotionForm = {
    ...FORM,
    fieldSources: [
      { propertyId: "col-a", source: "none", type: "rich_text" },
      { propertyId: "col-b", source: "none", type: "rich_text" },
      { propertyId: "col-c", source: "none", type: "rich_text" },
    ],
  };

  const updatedForm = (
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

  const closeMenu = async () => {
    await act(async () => {
      dom.window.document.querySelector('[role="menu"]')?.dispatchEvent(
        new dom.window.KeyboardEvent("keydown", {
          bubbles: true,
          key: "Escape",
        })
      );
      await flush(dom.window);
    });
  };

  const rowText = (name: string) =>
    dom.window.document
      .querySelector(`[aria-label="「${name}」の値の編集"]`)
      ?.closest(".notion-row")
      ?.querySelector(".notion-row-summary")?.textContent;

  const rowNames = () => {
    const mappings = [
      ...dom.window.document.querySelectorAll(".mbu-fieldset"),
    ].find((fieldset) =>
      fieldset.textContent?.startsWith("プロパティと値の割当")
    );
    return [...(mappings?.querySelectorAll(".notion-row-name") ?? [])].map(
      (element) => element.textContent
    );
  };

  it("saves required and hidden flags without moving the row order", async () => {
    const { requests, runtime } = editorRuntime(rowsForm, columns);
    await renderFormEditor(runtime, rowsForm);
    await chooseFieldFromMenu("「項目C」の設定", "必須");
    await closeMenu();
    await chooseFieldFromMenu("「項目B」の設定", "クリップ画面で非表示");
    await closeMenu();
    expect(rowNames().slice(-3)).toEqual(["項目A", "項目B", "項目C"]);
    expect(rowText("項目C")).toContain("必須");
    expect(rowText("項目B")).toContain("非表示");
    await click("フォームを保存");
    expect(updatedForm(requests).fieldSettings).toEqual([
      { propertyId: "col-a" },
      { hidden: true, propertyId: "col-b" },
      { propertyId: "col-c", required: true },
    ]);
  });

  it("removes the flag key when a flag is turned off again", async () => {
    const form: NotionForm = {
      ...rowsForm,
      fieldSettings: [{ propertyId: "col-a", required: true }],
    };
    const { requests, runtime } = editorRuntime(form, columns);
    await renderFormEditor(runtime, form);
    await chooseFieldFromMenu("「項目A」の設定", "必須");
    await click("フォームを保存");
    const saved = updatedForm(requests).fieldSettings;
    expect(saved?.[0]).toEqual({ propertyId: "col-a" });
    expect(JSON.stringify(saved)).not.toContain("false");
  });

  it("does not offer Required on a checkbox row", async () => {
    const form: NotionForm = {
      ...rowsForm,
      defaults: [
        ...FORM.defaults,
        { propertyId: "pinned", type: "checkbox", value: true },
      ],
    };
    const { runtime } = editorRuntime(form, columns);
    await renderFormEditor(runtime, form);
    await click("「Pinned」の設定");
    const names = menuItems().map((item) => item.textContent?.trim());
    expect(names).toContain("クリップ画面で非表示");
    expect(names).not.toContain("必須");
  });

  it("replaces a field in place and moves its fixed value, flags and source", async () => {
    const form: NotionForm = {
      ...rowsForm,
      defaults: [
        ...FORM.defaults,
        { propertyId: "col-b", type: "rich_text", value: "Notes" },
      ],
      fieldSettings: [
        { propertyId: "col-a" },
        { propertyId: "col-b", required: true },
        { propertyId: "col-c" },
      ],
      fieldSources: [
        { propertyId: "col-a", source: "none", type: "rich_text" },
        { propertyId: "col-b", source: "fixed", type: "rich_text" },
        { propertyId: "col-c", source: "none", type: "rich_text" },
      ],
    };
    const { requests, runtime } = editorRuntime(form, columns);
    await renderFormEditor(runtime, form);
    await click("「項目B」の設定");
    await chooseMenuItem("別のフィールドに差し替え");
    expect(menuItems().map((item) => item.textContent?.trim())).toEqual(
      expect.arrayContaining(["日付", "備考", "Pinned", "状態", "進行"])
    );
    await chooseMenuItem("備考");
    expect(rowNames().slice(-3)).toEqual(["項目A", "備考", "項目C"]);
    const memoLabel = [...dom.window.document.querySelectorAll("label")].find(
      (label) => label.textContent === "備考"
    );
    expect(memoLabel?.control).toHaveProperty("value", "Notes");
    await click("フォームを保存");
    const saved = updatedForm(requests);
    expect(saved.fieldSettings).toEqual([
      { propertyId: "col-a" },
      { propertyId: "memo", required: true },
      { propertyId: "col-c" },
    ]);
    expect(saved.fieldSources).toContainEqual({
      propertyId: "memo",
      source: "fixed",
      type: "rich_text",
    });
    expect(saved.defaults).toContainEqual({
      propertyId: "memo",
      type: "rich_text",
      value: "Notes",
    });
    expect(
      saved.fieldSources?.some(({ propertyId }) => propertyId === "col-b")
    ).toBe(false);
    expect(
      saved.defaults.some(({ propertyId }) => propertyId === "col-b")
    ).toBe(false);
    expect(dom.window.document.activeElement?.getAttribute("aria-label")).toBe(
      "「備考」の設定"
    );
  });

  it("drops a fixed status choice when it is replaced by another status column", async () => {
    const form: NotionForm = {
      ...FORM,
      defaults: [
        ...FORM.defaults,
        { propertyId: "state", type: "status", value: "inbox" },
      ],
      fieldSources: [{ propertyId: "state", source: "fixed", type: "status" }],
    };
    const { requests, runtime } = editorRuntime(form, columns);
    await renderFormEditor(runtime, form);
    expect(rowText("状態")).toContain("固定値: Inbox");
    await click("「状態」の設定");
    await chooseMenuItem("別のフィールドに差し替え");
    await chooseMenuItem("進行");
    expect(rowText("進行")).toContain("固定値（未設定）");
    await click("フォームを保存");
    const saved = updatedForm(requests);
    expect(saved.fieldSources).toEqual([
      { propertyId: "state2", source: "fixed", type: "status" },
    ]);
    expect(
      saved.defaults.some(({ propertyId }) => propertyId === "state")
    ).toBe(false);
  });

  it("drops Required and starts a checkbox off when a text field is replaced by a checkbox", async () => {
    const form: NotionForm = {
      ...rowsForm,
      defaults: [
        ...FORM.defaults,
        { propertyId: "col-a", type: "rich_text", value: "text" },
      ],
      fieldSettings: [{ propertyId: "col-a", required: true }],
      fieldSources: [
        { propertyId: "col-a", source: "fixed", type: "rich_text" },
      ],
    };
    const { requests, runtime } = editorRuntime(form, columns);
    await renderFormEditor(runtime, form);
    await click("「項目A」の設定");
    await chooseMenuItem("別のフィールドに差し替え");
    await chooseMenuItem("Pinned");
    await click("フォームを保存");
    const saved = updatedForm(requests);
    expect(saved.fieldSettings?.[0]).toEqual({ propertyId: "pinned" });
    expect(saved.defaults).toContainEqual({
      propertyId: "pinned",
      type: "checkbox",
      value: false,
    });
  });

  it("removes a field together with its value and setting", async () => {
    const form: NotionForm = {
      ...rowsForm,
      defaults: [
        ...FORM.defaults,
        { propertyId: "pinned", type: "checkbox", value: true },
      ],
      fieldSettings: [
        { propertyId: "col-a" },
        { hidden: true, propertyId: "pinned" },
        { propertyId: "col-b" },
        { propertyId: "col-c" },
      ],
    };
    const { requests, runtime } = editorRuntime(form, columns);
    await renderFormEditor(runtime, form);
    await chooseFieldFromMenu("「Pinned」の設定", "フィールドを外す");
    expect(rowNames()).not.toContain("Pinned");
    expect(dom.window.document.activeElement?.getAttribute("aria-label")).toBe(
      "「項目B」の設定"
    );
    await click("フォームを保存");
    const saved = updatedForm(requests);
    expect(saved.fieldSettings).toEqual([
      { propertyId: "col-a" },
      { propertyId: "col-b" },
      { propertyId: "col-c" },
    ]);
    expect(
      saved.defaults.some(({ propertyId }) => propertyId === "pinned")
    ).toBe(false);
  });

  it("adds a field last, opens its panel and focuses the source select", async () => {
    const form: NotionForm = {
      ...rowsForm,
      fieldSettings: [{ propertyId: "col-c" }, { propertyId: "col-a" }],
    };
    const { requests, runtime } = editorRuntime(form, columns);
    await renderFormEditor(runtime, form);
    expect(rowNames().slice(-3)).toEqual(["項目C", "項目A", "項目B"]);
    await chooseFieldFromMenu("フィールドを追加", "日付");
    expect(rowNames().slice(-4)).toEqual(["項目C", "項目A", "項目B", "日付"]);
    expect(dom.window.document.activeElement?.getAttribute("aria-label")).toBe(
      "「日付」の値の取得元"
    );
    await click("フォームを保存");
    const saved = updatedForm(requests);
    expect(saved.fieldSettings).toEqual([
      { propertyId: "col-c" },
      { propertyId: "col-a" },
      { propertyId: "col-b" },
      { propertyId: "day" },
    ]);
    expect(saved.fieldSources).toContainEqual({
      propertyId: "day",
      source: "none",
      type: "date",
    });
  });

  it("hides the add button when every column is assigned", async () => {
    const only: NotionDatabaseSchema["properties"] = [
      { id: "col-a", name: "項目A", type: "rich_text" },
    ];
    const { runtime } = editorRuntime(
      {
        ...FORM,
        fieldSources: [
          { propertyId: "col-a", source: "none", type: "rich_text" },
        ],
      },
      only
    );
    await renderFormEditor(runtime, {
      ...FORM,
      fieldSources: [
        { propertyId: "col-a", source: "none", type: "rich_text" },
      ],
    });
    expect(() => getButton("フィールドを追加")).toThrow();
    expect(getButton("「項目A」の設定")).toBeDefined();
  });

  it("explains each row in a summary without exposing internal ids", async () => {
    const form: NotionForm = {
      ...FORM,
      defaults: [
        ...FORM.defaults,
        { propertyId: "state", type: "status", value: "inbox" },
        { propertyId: "pinned", type: "checkbox", value: true },
        { propertyId: "col-b", type: "rich_text", value: "予備" },
      ],
      fieldSources: [
        { propertyId: "col-a", source: "none", type: "rich_text" },
        { propertyId: "col-b", source: "page-title", type: "rich_text" },
        { propertyId: "day", source: "publication-date", type: "date" },
      ],
    };
    const { runtime } = editorRuntime(form, columns);
    await renderFormEditor(runtime, form);
    expect(rowText("項目A")).toContain("初期値なし（クリップ時に入力）");
    expect(rowText("項目B")).toContain("ページタイトル（取得失敗時: 予備）");
    expect(rowText("日付")).toContain("公開日");
    expect(rowText("状態")).toContain("固定値: Inbox");
    expect(rowText("状態")).not.toContain("inbox");
    expect(rowText("Pinned")).toContain("固定値: オン");
    expect(rowText("Title")).toContain("必須");
  });

  it("opens only the rows that have a validation error when saving", async () => {
    const form: NotionForm = {
      ...FORM,
      defaults: [
        ...FORM.defaults,
        { propertyId: "day", type: "date", value: "not-a-date" },
      ],
      fieldSources: [
        { propertyId: "day", source: "fixed", type: "date" },
        { propertyId: "col-a", source: "none", type: "rich_text" },
      ],
    };
    const { requests, runtime } = editorRuntime(form, columns);
    await renderFormEditor(runtime, form);
    expect(
      dom.window.document.querySelector('[aria-expanded="true"]')
    ).toBeNull();
    await click("フォームを保存");
    expect(
      requests.mock.calls.some(
        ([request]) => request.action === "notionMutateForm"
      )
    ).toBe(false);
    const open = [
      ...dom.window.document.querySelectorAll('[aria-expanded="true"]'),
    ].map((button) => button.getAttribute("aria-label"));
    expect(open).toEqual(["「日付」の値の編集"]);
    expect(dom.window.document.body.textContent).toContain(
      "有効な日付を入力してください。"
    );
  });

  it("keeps the URL row open while a URL column must be chosen", async () => {
    const form: NotionForm = { ...FORM, urlPropertyId: "lost-column" };
    const { runtime } = editorRuntime(form, [
      { id: "new-url", name: "代替URL", type: "url" },
    ]);
    await renderFormEditor(runtime, form);
    const toggle = getButton("「元ページの URL」の値の編集");
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(toggle.disabled).toBe(true);
    expect(rowText("元ページの URL")).toContain("URL 列を選択");
  });

  it("focuses the first control of the panel when Edit value is chosen", async () => {
    const { runtime } = editorRuntime(rowsForm, columns);
    await renderFormEditor(runtime, rowsForm);
    await chooseFieldFromMenu("「項目A」の設定", "値を編集");
    expect(getButton("「項目A」の値の編集").getAttribute("aria-expanded")).toBe(
      "true"
    );
    expect(dom.window.document.activeElement?.getAttribute("aria-label")).toBe(
      "「項目A」の値の取得元"
    );
  });

  it("is not dirty after only turning a flag on and off again", async () => {
    const onDirtyChange = vi.fn();
    const { runtime } = editorRuntime(rowsForm, columns);
    await act(async () => {
      root.render(
        <NotionFormEditor
          confirmDestinationChange={acceptDestinationChange}
          form={rowsForm}
          onCancel={noop}
          onDirtyChange={onDirtyChange}
          onOpenTokenSettings={noop}
          onReload={noop}
          onSaved={noop}
          runtime={runtime}
          savedToken="ntn_example_for_test"
          stale={false}
        />
      );
      await flush(dom.window);
    });
    expect(onDirtyChange).toHaveBeenLastCalledWith(false);
    await chooseFieldFromMenu("「項目B」の設定", "必須");
    expect(onDirtyChange).toHaveBeenLastCalledWith(true);
    await chooseMenuItem("必須");
    expect(onDirtyChange).toHaveBeenLastCalledWith(false);
  });
});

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
      const { runtime } = testRuntime({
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
              const forms = [FORM, { ...request.mutation.form, revision: 1 }];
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
      await click("既存 DB を接続");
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
    expect(
      [...dom.window.document.querySelectorAll("button")].map(
        (button) => button.textContent
      )
    ).not.toContain("テンプレートを複製");
    expect(dom.window.document.body.textContent).toContain(
      "複製した DB を連携に共有してください"
    );
    expect(requests).not.toHaveBeenCalled();
    await click("既存 DB を接続");
    const option =
      dom.window.document.querySelector<HTMLElement>('[role="option"]');
    expect(option?.textContent).toBe("記事一覧");
    await act(async () => {
      option?.click();
      await flush(dom.window);
    });
    expect(dom.window.document.body.textContent).toContain(
      "検出には URL 列の割当が必要です。"
    );
    await click("フォームを保存");
    expect(pageCreates(requests)).toHaveLength(0);
    expect(dom.window.document.body.textContent).toContain(
      "ポップアップ、右クリックメニュー、ショートカット（既定は Alt+Shift+N）からクリップ画面を開けます。"
    );
    await click("このフォームでクリップ");
    expect(heading()).toBe("記事一覧");
    expect(dom.window.document.body.textContent).toContain(
      "タイトルと URL は手入力できます。"
    );
    expect(pageCreates(requests)).toHaveLength(0);

    await edit("タイトル", "手入力の記事");
    await edit("元ページの URL", "https://example.test/manual");
    await click("一覧に戻る");
    await click("編集に戻る");
    expect(getInput("タイトル").value).toBe("手入力の記事");
    await clickSave();
    expect(pageCreates(requests)).toMatchObject([
      { title: "手入力の記事", url: "https://example.test/manual" },
    ]);
    expect(navigate).not.toHaveBeenCalled();
  });
});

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
    await edit("タイトル", "維持するタイトル");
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
    expect(getInput("タイトル").value).toBe("維持するタイトル");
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
    expect(runtime.getActiveTab).toHaveBeenCalledWith({
      fallbackToWebTab: false,
    });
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
    expect(getInput("タイトル").value).toBe(INITIAL_TAB.title);
    expect(getInput("元ページの URL").value).toBe(INITIAL_TAB.url);
    await edit("タイトル", "編集したタイトル");
    await edit("元ページの URL", "https://example.test/edited");

    await act(async () => {
      const button = saveButton();
      button.focus();
      button.click();
      button.click();
      await flush(dom.window);
    });
    expect(saveButton().textContent).toBe("保存中");
    expect(saveButton().getAttribute("aria-disabled")).toBe("true");
    expect(getInput("タイトル").value).toBe("編集したタイトル");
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
    expect(getInput("タイトル").value).toBe(INITIAL_TAB.title);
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
      [
        ...dom.window.document.querySelectorAll(".notion-editor-inputs label"),
      ].map((label) => label.textContent?.trim());
    expect(fieldLabels()).toEqual([
      "タイトル",
      "元ページの URL",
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
      [...dom.window.document.querySelectorAll(".notion-editor-inputs label")]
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
    expect(getInput("タイトル").value).toBe("2番目のタブ");
    await edit("タイトル", "編集中");
    await act(async () => {
      oldSchema.complete(Result.succeed(schema()));
      oldTab.complete(Result.succeed(INITIAL_TAB));
      await flush(dom.window);
    });
    expect(heading()).toBe("別の保存先");
    expect(getInput("タイトル").value).toBe("編集中");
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
    expect(getInput("表紙").value).toBe(coverUrl);
    await edit("元ページの URL", "https://example.test/revised");
    await edit("表紙", "https://cdn.example.com/revised.jpg");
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
    await edit("表紙", invalidCover);
    await clickSave();
    expect(pageCreates(requests)).toHaveLength(0);
    expect(getInput("表紙").value).toBe(invalidCover);
    expect(dom.window.document.body.textContent).toContain(
      "公開 HTTPS の画像 URL を入力してください。"
    );
    await edit("表紙", "");
    await clickSave();
    expect(pageCreates(requests)).toMatchObject([{ coverUrl: "" }]);
  });

  it("prompts for a missing required value and can omit absent metadata and cover", async () => {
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
    expect(getInput("タイトル").value).toBe("");
    const { body } = dom.window.document;
    expect(body.textContent).toContain("タイトルを入力してください");
    expect(body.textContent).toContain("ページに値が見つかりませんでした");
    expect(body.textContent).toContain("表紙を省きます");
    await clickSave();
    expect(pageCreates(requests)).toHaveLength(0);
    await edit("タイトル", "手入力した記事");
    await clickSave();
    const [saved] = pageCreates(requests);
    expect(saved).toMatchObject({ title: "手入力した記事", values: [] });
    expect(saved).not.toHaveProperty("coverUrl");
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
      watchTab: () => ({ changed: () => changed, reloads: () => 0, stop }),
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
    expect(getInput("表紙").value).toBe("https://cdn.example.com/new.jpg");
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
    expect(getInput("タイトル").value).toBe("新タイトル");
    expect(getInput("表紙").value).toBe("https://cdn.example.com/new.jpg");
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
    expect(getInput("タイトル").value).toBe("新タイトル");
    expect(getInput("表紙").value).toBe("https://cdn.example.com/new.jpg");
  });

  it("reads only the tab again when the tab reloads and no article is needed", async () => {
    const { runtime } = testRuntime({
      getActive: reloadedTabs("旧タイトル", "新タイトル"),
      watchTab: () => reloadWatch(() => 1),
    });
    await render(runtime);
    await click(CHOOSE_ARTICLES);
    expect(getInput("タイトル").value).toBe("新タイトル");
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
    expect(getInput("タイトル").value).toBe("旧タイトル");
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
        reloads: () => reloads,
        stop: vi.fn(),
      }),
    });
    await render(runtime);
    await click(CHOOSE_ARTICLES);
    expect(readArticle).toHaveBeenCalledTimes(2);
    expect(getInput("表紙").value).toBe("https://cdn.example.com/retried.jpg");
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
        reloads: () => reloads,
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
    expect(getInput("元ページの URL").value).toBe(INITIAL_TAB.url);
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
    await click(CHOOSE_ARTICLES);
    expect(runtime.getRecentWebTab).toHaveBeenCalledWith();
    expect(runtime.getActiveTab).not.toHaveBeenCalled();
    expect(getInput("元ページの URL").value).toBe(INITIAL_TAB.url);
    expect(dom.window.document.body.textContent).toContain(
      "同じウィンドウの直近の Web タブから入力"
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
    expect(getInput("タイトル").value).toBe("");
    expect(getInput("元ページの URL").value).toBe("");
    await edit("タイトル", "手入力の記事");
    await edit("元ページの URL", "https://news.example.com/article");
    await edit("表紙", coverUrl);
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
    await edit("タイトル", "トークン変更前の入力");
    await runtime.storageLocalRemove("notionApiToken");
    await clickSave();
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
        title: INITIAL_TAB.title,
        titlePropertyId: "title",
        url: INITIAL_TAB.url,
        values: [{ propertyId: "tags", type: "multi_select", value: ["keep"] }],
        version: NOTION_PROTOCOL_VERSION,
      },
    ]);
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
      expect(getInput("表紙").value).toBe(ICON);
      expect(getInput("アイコン").value).toBe(ICON);
      expect(getInput("著者画像").value).toBe(AVATAR);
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
      await edit("アイコン", "http://cdn.example.com/insecure.ico");
      await clickSave();
      expect(pageCreates(requests)).toHaveLength(0);
      expect(dom.window.document.body.textContent).toContain(
        "公開 HTTPS の URL を2,000文字以内で入力してください。"
      );
      await edit("アイコン", "https://cdn.example.com/other.ico");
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
      expect(getInput("アイコン").value).toBe("");
      expect(dom.window.document.body.textContent).toContain(
        "ページに値が見つかりませんでした"
      );
      await clickSave();
      const [saved] = pageCreates(requests);
      expect(saved).toMatchObject({ values: [] });
      expect(saved).not.toHaveProperty("coverUrl");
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
    await edit("タイトル", "");
    await edit("元ページの URL", "javascript:bad()");
    await clickSave();
    expect(getInput("タイトル").getAttribute("aria-invalid")).toBe("true");
    expect(getInput("元ページの URL").getAttribute("aria-invalid")).toBe(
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
    await edit("タイトル", "消えない入力");
    await clickSave();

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
    await edit("タイトル", "送信した記事のタイトル");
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
      await click(CHOOSE_ARTICLES);
      await edit("タイトル", "送信した記事");
      await clickSave();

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
        await replaceToken(runtime, "ntn_recovered_for_test");
        expect(pageCreates(requests)).toHaveLength(1);
        expect(body.querySelector("form")).toBeNull();
      }
      await click(decision);
      if (decision === "保存済み") {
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
    await edit("タイトル", "維持するタイトル");
    await clickSave();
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
    await click(CHOOSE_ARTICLES);
    await edit("タイトル", "自分の入力");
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
    expect(getInput("タイトル").value).toBe("自分の入力");
    expect(saveButton().getAttribute("aria-disabled")).toBe("true");
    await click("フォームを再読み込み");
    expect(heading()).toBe("別の保存先");
    expect(getInput("タイトル").value).toBe("自分の入力");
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

  it("opens the last used form with the title focused and resolves only what judging it needs", async () => {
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
    expect(getInput("タイトル").value).toBe(INITIAL_TAB.title);
    expect(dom.window.document.activeElement).toBe(getInput("タイトル"));
    expect(saveButton().getAttribute("aria-label")).toBe("別の保存先 に保存");
    expect(saveButton().textContent).toBe("別の保存先に保存");
    expect(resolveDestinations.mock.calls).toEqual([
      [
        [
          { databaseId: DATABASE, dataSourceId: SOURCE_A },
          { databaseId: DATABASE, dataSourceId: SOURCE_B },
        ],
      ],
    ]);
    expect(notify.error).not.toHaveBeenCalled();

    await click("保存先を切り替え");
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
    expect(getInput("元ページの URL").value).toBe(INITIAL_TAB.url);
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
    expect(dom.window.document.activeElement?.tagName).toBe("H2");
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
    expect(getInput("タイトル").value).toBe(INITIAL_TAB.title);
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
    await edit("タイトル", "維持するタイトル");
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
    expect(saveButton().getAttribute("aria-label")).toBe("記事一覧 に保存");
    expect(destinationBlock()).toContain("状態 = 資料");
    expect(
      dom.window.document.querySelector(".notion-editor-footer")?.textContent
    ).not.toContain("状態 = 資料");
  });

  it("focuses the title field for a clip-intent launch that opens the clip", async () => {
    const { runtime } = testRuntime({ forms: [FORM] });
    const search = focusSearchStandIn();
    await renderDirect(runtime, { target: "notion-clip" });
    expect(dom.window.document.activeElement).toBe(getInput("タイトル"));
    search.remove();
  });

  it("leaves focus alone when a clip-intent launch shows the list, then focuses the heading after a choice", async () => {
    const { runtime } = testRuntime({ forms: [FORM, SECOND_FORM] });
    const search = focusSearchStandIn();
    await renderDirect(runtime, { target: "notion-clip" });
    expect(heading()).toBe("保存先を選択");
    expect(dom.window.document.activeElement).toBe(search);
    await click(CHOOSE_ARTICLES);
    expect(dom.window.document.activeElement?.tagName).toBe("H2");
    expect(dom.window.document.activeElement?.textContent).toBe("記事一覧");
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
    expect(getInput("元ページの URL").value).toBe(launched.url);
    expect(getInput("タイトル").value).toBe(launched.title);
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

  it("puts the caption, the destination with its switch button and the details at the top", async () => {
    const { runtime } = testRuntime({ forms: [FORM] });
    await renderDirect(runtime);
    const top = dom.window.document.querySelector(".notion-clip-destination");
    expect(top?.firstElementChild?.textContent).toBe("保存先");
    const title = dom.window.document.querySelector("h2");
    expect(title?.textContent).toBe("記事一覧");
    const switchButton = getButton("保存先を切り替え");
    expect(switchButton.textContent).toBe("切り替え");
    expect(title?.nextElementSibling).toBe(switchButton);
    expect(top?.contains(clipActionTrigger())).toBe(false);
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

  it("describes the chosen save method under the select and in each option", async () => {
    const { runtime } = testRuntime({ forms: [FORM] });
    await renderDirect(runtime);
    const trigger = clipActionTrigger();
    expect(trigger.textContent).toBe("リンクのみ▾");
    expect(clipActionDescriptionText()).toBe(
      "プロパティだけを保存します。本文は保存しません。"
    );
    await act(async () => {
      trigger.click();
      await flush(dom.window);
    });
    expect(
      [
        ...dom.window.document.querySelectorAll(
          ".mbu-select-popup .mbu-select-item-body"
        ),
      ].map((item) => item.textContent)
    ).toEqual([
      "リンクのみプロパティだけを保存します。本文は保存しません。",
      "Web ページプロパティに加えて、ページの本文も保存します。",
    ]);
  });

  it("warns about closing only while the input differs from where it started", async () => {
    const { runtime } = testRuntime({ forms: [FORM] });
    await renderDirect(runtime);
    expect(closeNote()).not.toBeNull();
    expect(closeNote()?.textContent).toBe("");
    await edit("タイトル", "変更したタイトル");
    expect(closeNote()?.textContent).toBe(CLOSE_WARNING);
    await edit("タイトル", INITIAL_TAB.title);
    expect(closeNote()?.textContent).toBe("");
  });

  it("does not warn about closing when only the save method changes", async () => {
    const { runtime } = testRuntime({ forms: [FORM] });
    await renderDirect(runtime);
    await act(async () => {
      await selectBaseUiOption(dom.window, clipActionTrigger(), "Web ページ");
    });
    expect(clipActionTrigger().textContent).toContain("Web ページ");
    expect(closeNote()?.textContent).toBe("");
  });

  it("has no close warning on the options surface", async () => {
    const { runtime } = testRuntime({ forms: [FORM] });
    await renderOptionsClip(runtime);
    await edit("タイトル", "変更したタイトル");
    expect(closeNote()).toBeNull();
    expect(dom.window.document.body.textContent).not.toContain(CLOSE_WARNING);
  });

  it("saves when Enter is pressed in the focused title field", async () => {
    const { requests, runtime } = testRuntime({ forms: [FORM] });
    await renderDirect(runtime);
    const title = getInput("タイトル");
    expect(dom.window.document.activeElement).toBe(title);
    await pressEnterWithImplicitSubmission(title);
    expect(pageCreates(requests)).toHaveLength(1);
  });

  it("puts the caret at the end of the title when the title takes focus", async () => {
    const { runtime } = testRuntime({ forms: [FORM] });
    await renderDirect(runtime);
    const title = getInput("タイトル");
    expect(title.selectionStart).toBe(title.value.length);
    expect(title.selectionEnd).toBe(title.value.length);
  });

  it("focuses the title only once and not again when the save method changes", async () => {
    const { runtime } = testRuntime({ forms: [FORM] });
    await renderDirect(runtime);
    await act(async () => {
      await selectBaseUiOption(dom.window, clipActionTrigger(), "Web ページ");
    });
    const search = focusSearchStandIn();
    await edit("タイトル", "変更したタイトル");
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
    expect(getInput("タイトル")).toBeDefined();
    expect(dom.window.document.activeElement).toBe(search);
    await renderWith(true);
    expect(dom.window.document.activeElement).toBe(getInput("タイトル"));
    search.remove();
  });
});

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
    form: NotionForm = optionsForm
  ) {
    return testRuntime({
      forms: [form],
      respond: (request) => {
        switch (request.action) {
          case "notionGetDatabaseSchema":
            return Result.succeed({
              databaseId: DATABASE,
              dataSourceId: request.dataSourceId,
              properties: baseColumns,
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
    await edit("タイトル", "待機中に編集したタイトル");
    await act(async () => {
      pending.complete(
        Result.succeed({
          optionId: NEW_OPTION_ID,
          properties: withNewOption("tags", NEW_TAG),
        })
      );
      await flush(dom.window);
    });
    expect(getInput("タイトル").value).toBe("待機中に編集したタイトル");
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
        expect(getButton("「タグ」の値の編集")).toBeDefined();
        expect(getInput("タグ").disabled).toBe(false);
        await typeInto("タグ", "残");
        await pressEnter("タグ");
        expect(getButton("「残すタグ」を解除")).toBeDefined();
        await click("「残すタグ」を解除");
        await requestCreation("タグ", NEW_TAG);
        await click("追加する");
        expect(getButton(`「${NEW_TAG}」を解除`)).toBeDefined();
        await click(`「${NEW_TAG}」を解除`);
        expect(getButton("「タグ」の値の編集")).toBeDefined();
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
        await chooseSource("カテゴリ", "初期値なし");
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
        await chooseSource("カテゴリ", "初期値なし");
        await completeCreation(pending);
        await chooseSource("カテゴリ", "固定値を設定");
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

describe("Notion Save Webpage clip", () => {
  const WEBPAGE_FORM: NotionForm = {
    ...FORM,
    clipAction: "webpage-content",
    content: { imageSource: "main-image", pageContent: true },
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

  async function chooseClipAction(name: string) {
    await act(async () => {
      await selectBaseUiOption(dom.window, clipActionTrigger(), name);
    });
  }

  const clipAction = () => clipActionTrigger().textContent;
  const bodyText = () => dom.window.document.body.textContent ?? "";
  const savedBlocks = (requests: ReturnType<typeof testRuntime>["requests"]) =>
    pageCreates(requests).map((request) => request.blocks);

  describe("added blocks", () => {
    const divider = { divider: {}, type: "divider" };
    const withBlocks = (
      blocks: NonNullable<NonNullable<NotionForm["content"]>["blocks"]>
    ): NotionForm => ({
      ...WEBPAGE_FORM,
      content: { blocks, imageSource: "main-image", pageContent: true },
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
      expect(bodyText()).toContain("ページに 6 件のブロックを保存します。");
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
          pageContent: true,
        },
      });
      await render(runtime);
      await click(CHOOSE_ARTICLES);
      await edit("元ページの URL", "chrome://extensions");
      expect(bodyText()).toContain(
        "追加したブロックのうち 1 件は、画像や URL を取得できないため省きます。"
      );
      await clickSave();
      expect(pageCreates(requests)).toEqual([]);
      await edit("元ページの URL", "https://example.test/edited");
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
        "追加したブロックのうち 1 件は、画像や URL を取得できないため省きます。"
      );
      await clickSave();
      expect(savedBlocks(requests)).toEqual([
        [imageBlock, ...BODY.blocks, divider],
      ]);
    });

    it("sends them without the body when the page content is off, and none on Bookmark", async () => {
      const { requests, runtime } = clipRuntime({
        ...WEBPAGE_FORM,
        content: {
          blocks: [{ position: "after", type: "divider" }],
          pageContent: false,
        },
      });
      await render(runtime);
      await click(CHOOSE_ARTICLES);
      expect(bodyText()).toContain("ページに 1 件のブロックを保存します。");
      await clickSave();
      expect(runtime.readNotionArticleContent).not.toHaveBeenCalled();
      expect(savedBlocks(requests)).toEqual([[divider]]);
      await click("クリップ画面に戻る");
      await chooseClipAction("リンクのみ");
      await clickSave();
      expect(pageCreates(requests)[1]).not.toHaveProperty("blocks");
    });
  });

  it("never reads the page body for a Bookmark clip and sends no blocks", async () => {
    const { requests, runtime } = clipRuntime(FORM);
    await render(runtime);
    await click(CHOOSE_ARTICLES);
    expect(clipAction()).toContain("リンクのみ");
    expect(clipActionDescriptionText()).toBe(
      "プロパティだけを保存します。本文は保存しません。"
    );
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
    expect(bodyText()).toContain("ページに 2 件のブロックを保存します。");
    expect(clipActionDescriptionText()).toBe(
      "プロパティに加えて、ページの本文も保存します。"
    );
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
    expect(bodyText()).toContain("ページに 4 件のブロックを保存します。");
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

  it("keeps the body off a form that disabled page content and sends only its image", async () => {
    const { requests, runtime } = clipRuntime({
      ...WEBPAGE_FORM,
      content: { imageSource: "main-image", pageContent: false },
    });
    await render(runtime);
    await click(CHOOSE_ARTICLES);
    expect(clipActionDescriptionText()).toBe(
      "プロパティと、フォームで設定した画像・ブロックを保存します。本文は保存しません。"
    );
    await clickSave();
    expect(runtime.readNotionArticleContent).not.toHaveBeenCalled();
    expect(savedBlocks(requests)).toEqual([[imageBlock]]);
  });

  it("sends no blocks when page content is off and no image can be placed", async () => {
    const { requests, runtime } = clipRuntime({
      ...WEBPAGE_FORM,
      content: { pageContent: false },
    });
    await render(runtime);
    await click(CHOOSE_ARTICLES);
    expect(bodyText()).toContain(
      "保存する画像や本文がないため、「リンクのみ」と同じ内容で保存します。"
    );
    await clickSave();
    expect(pageCreates(requests)[0]).not.toHaveProperty("blocks");
  });

  it("omits an unavailable content image with a notice and still saves the body", async () => {
    const { requests, runtime } = testRuntime({
      forms: [WEBPAGE_FORM],
      readArticle: async () => Result.succeed({}),
      readContent: async () => Result.succeed(BODY),
    });
    await render(runtime);
    await click(CHOOSE_ARTICLES);
    expect(bodyText()).toContain("画像を省きます");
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
    await clickSave();
    expect(pageCreates(requests)).toHaveLength(1);
    expect(pageCreates(requests)[0]).not.toHaveProperty("blocks");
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
    await clickSave();
    expect(savedBlocks(requests)).toEqual([[imageBlock, ...BODY.blocks]]);
  });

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
    const latest = { ...FORM, revision: 2 };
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
    await clickSave();
    expect(savedBlocks(requests)).toEqual([BODY.blocks]);
    expect(pageCreates(requests)[0]).toMatchObject({ revision: 2 });
    expect(runtime.readNotionArticleContent).toHaveBeenCalledTimes(1);
  });

  it("does not make the clip dirty or change anything while saving", async () => {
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
    expect(onDirtyChange).not.toHaveBeenLastCalledWith(true);
    await clickSave();
    expect(clipActionTrigger().disabled).toBe(true);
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
      expect(
        dom.window.document.querySelector('[role="alert"]')?.textContent
      ).toContain("本文の続きが保存できたか確認できません");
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
    content: { imageSource: "site-icon", pageContent: false },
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

  async function toggleBody() {
    await act(async () => {
      bodySwitch().click();
      await flush(dom.window);
    });
  }

  const bodySwitch = () => {
    const control = controlByLabel("本文を保存")
      .closest("label")
      ?.querySelector<HTMLElement>('[role="switch"]');
    if (!control) {
      throw new Error("Switch not found");
    }
    return control;
  };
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

  it("starts a new form on Bookmark with the content settings paused, and saves it without content", async () => {
    const requests = await openNewForm();
    expect(controlByLabel("保存方法").textContent).toContain("リンクのみ");
    expect(bodySwitch().getAttribute("aria-checked")).toBe("true");
    expect(isDisabled(bodySwitch())).toBe(true);
    expect(isDisabled(imageSelect())).toBe(true);
    expect(bodyText()).toContain(BOOKMARK_ONLY);
    await click("フォームを保存");
    const [form] = savedForms(requests);
    expect(form).toMatchObject({ clipAction: "bookmark" });
    expect(form).not.toHaveProperty("content");
  });

  it("saves Save Webpage with the chosen image as content", async () => {
    const requests = await openNewForm();
    await choose("保存方法", "Web ページ");
    expect(isDisabled(bodySwitch())).toBe(false);
    expect(bodyText()).not.toContain(BOOKMARK_ONLY);
    await choose("本文の先頭に置く画像", "メイン画像");
    await click("フォームを保存");
    expect(savedForms(requests)[0]).toMatchObject({
      clipAction: "webpage-content",
      content: { imageSource: "main-image", pageContent: true },
    });
  });

  it("omits content when Save Webpage keeps the default settings", async () => {
    const requests = await openNewForm();
    await choose("保存方法", "Web ページ");
    await click("フォームを保存");
    const [form] = savedForms(requests);
    expect(form).toMatchObject({ clipAction: "webpage-content" });
    expect(form).not.toHaveProperty("content");
  });

  it("saves a form without the body and says it matches Bookmark when no image is placed either", async () => {
    const requests = await openNewForm();
    await choose("保存方法", "Web ページ");
    await toggleBody();
    expect(statuses()).toContain("「リンクのみ」と同じ結果になります");
    await choose("本文の先頭に置く画像", "サイトアイコン");
    expect(bodyText()).not.toContain("「リンクのみ」と同じ結果になります");
    await choose("本文の先頭に置く画像", "なし");
    await click("フォームを保存");
    expect(savedForms(requests)[0]).toMatchObject({
      clipAction: "webpage-content",
      content: { pageContent: false },
    });
  });

  it("shows saved content settings and keeps them when Bookmark is chosen", async () => {
    const requests = await renderSaved(SAVED_CONTENT);
    expect(controlByLabel("保存方法").textContent).toContain("Web ページ");
    expect(bodySwitch().getAttribute("aria-checked")).toBe("false");
    expect(imageSelect().textContent).toContain("サイトアイコン");
    await choose("保存方法", "リンクのみ");
    expect(isDisabled(bodySwitch())).toBe(true);
    expect(bodySwitch().getAttribute("aria-checked")).toBe("false");
    expect(imageSelect().textContent).toContain("サイトアイコン");
    await click("フォームを保存");
    expect(savedForms(requests)[0]).toMatchObject({
      clipAction: "bookmark",
      content: { imageSource: "site-icon", pageContent: false },
    });
  });

  it("keeps the saved clip action and content when only another field changes", async () => {
    const requests = await renderSaved(SAVED_CONTENT);
    await openRow("Title");
    await edit("取得できない場合のタイトル", "別のタイトル");
    await click("フォームを保存");
    expect(savedForms(requests)[0]).toMatchObject({
      clipAction: "webpage-content",
      content: { imageSource: "site-icon", pageContent: false },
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
      content: { imageSource: "site-icon", pageContent: false },
      dataSourceId: SOURCE_B,
    });
  });

  it("is not dirty for an untouched Bookmark form and saves it without content", async () => {
    const dirty = vi.fn<(value: boolean) => void>();
    const requests = await renderSaved(FORM, dirty);
    expect(dirty).toHaveBeenLastCalledWith(false);
    await choose("保存方法", "Web ページ");
    expect(dirty).toHaveBeenLastCalledWith(true);
    await choose("保存方法", "リンクのみ");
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
        content: { pageContent: true },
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
      content: { blocks: [NOTE_AFTER, DIVIDER_BEFORE], pageContent: true },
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
      await choose("保存方法", "Web ページ");
      expect(blockRowNames()).toEqual([]);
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
        "記事の本文をこの位置に保存",
        "出典メモ",
        "",
        "ページ URL",
        "固定値: https://images.example.com/banner.png",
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
          pageContent: true,
        },
      });
    });

    it("switches a link between the page URL and a fixed URL", async () => {
      const requests = await openNewForm();
      await choose("保存方法", "Web ページ");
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
      await choose("保存方法", "Web ページ");
      await addBlock("テキスト");
      await addBlock("画像");
      await chooseBlockSource("ブロック 2（画像）", "固定値を設定");
      await edit("URL", "http://images.example.com/a.png");
      await click("「ブロック 1（テキスト）」の値の編集");
      await click("「ブロック 2（画像）」の値の編集");
      expect(
        getButton("「ブロック 1（テキスト）」の値の編集").getAttribute(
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
      expect(blockRowNames()).toEqual([]);
      expect(dom.window.document.activeElement).toBe(
        getButton("ブロックを追加")
      );
      await click("フォームを保存");
      const [form] = savedForms(requests);
      expect(form).toMatchObject({ clipAction: "webpage-content" });
      expect(form).not.toHaveProperty("content");
    });

    it("offers no value editing for a divider", async () => {
      await renderSaved(WITH_BLOCKS);
      await click("「ブロック 1（区切り線）」の設定");
      expect(menuItems().map((item) => item.textContent?.trim())).toEqual([
        "ブロックを外す",
      ]);
      expect(() => getButton("「ブロック 1（区切り線）」の値の編集")).toThrow();
    });

    it("pauses the list on Bookmark and keeps the blocks in the saved form", async () => {
      const requests = await renderSaved(WITH_BLOCKS);
      await choose("保存方法", "リンクのみ");
      expect(getButton("ブロックを追加").disabled).toBe(true);
      expect(getButton("「ブロック 2（テキスト）」の設定").disabled).toBe(true);
      await click("フォームを保存");
      expect(savedForms(requests)[0]).toMatchObject({
        clipAction: "bookmark",
        content: { blocks: [NOTE_AFTER, DIVIDER_BEFORE], pageContent: true },
      });
    });

    it("does not call a form without body and image the same as Bookmark once it adds a block", async () => {
      await openNewForm();
      await choose("保存方法", "Web ページ");
      await toggleBody();
      expect(statuses()).toContain("「リンクのみ」と同じ結果になります");
      await addBlock("区切り線");
      expect(blockSummaries()).toEqual(["保存しない", ""]);
      expect(bodyText()).not.toContain("「リンクのみ」と同じ結果になります");
    });

    it("stops adding at the limit and says so", async () => {
      await renderSaved({
        ...WITH_BLOCKS,
        content: {
          blocks: Array.from({ length: 20 }, () => DIVIDER_BEFORE),
          pageContent: true,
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
          content: { imageSource: "main-image", pageContent: false },
        },
      ]);
      expect(labels[0]).not.toContain("先頭画像");
      expect(labels[1]).toContain("本文を保存しない");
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
            pageContent: true,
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
          pageContent: true,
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
          content: { imageSource: "main-image", pageContent: false },
        },
      ]);
      for (const label of labels) {
        expect(label).not.toContain("本文を保存しない");
        expect(label).not.toContain("先頭画像");
        expect(label).toContain("同じ設定のフォームと保存結果は同じです");
      }
    });
  });
});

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
  const LOOKUP_FAILED = "既存ページを確認できなかったため、保存していません。";

  type CreateRequest = Extract<NotionRequest, { action: "notionCreatePage" }>;

  async function openDetectingClip(
    create: (request: CreateRequest) => unknown
  ) {
    const context = testRuntime({
      forms: [DETECTING_FORM],
      respond: (request) => {
        if (request.action === "notionGetDatabaseSchema") {
          return Result.succeed(schema(SOURCE_A, URL_COLUMN));
        }
        return request.action === "notionCreatePage"
          ? create(request)
          : Result.fail({ kind: "invalid-request" });
      },
    });
    await render(context.runtime);
    await click(CHOOSE_ARTICLES);
    return context;
  }

  function pageText() {
    return dom.window.document.body.textContent ?? "";
  }

  it("stops the save, shows the existing page and opens it as the main action", async () => {
    const { requests, runtime } = await openDetectingClip(() =>
      Result.succeed(FOUND)
    );

    await clickSave();

    expect(heading()).toBe("記事一覧");
    expect(pageText()).toContain(EXISTING_PAGE.title);
    expect(pageText()).toContain(EXISTING_PAGE.url);
    expect(pageText()).toContain(INITIAL_TAB.url);
    expect(pageText()).toContain("まだ保存していません。");
    expect(getButton("既存ページを開く").className).toContain("btn-primary");
    expect(getButton("新規に保存").className).not.toContain("btn-primary");
    expect(runtime.openUrl).not.toHaveBeenCalled();

    await click("既存ページを開く");

    expect(runtime.openUrl).toHaveBeenCalledWith(EXISTING_PAGE.url);
    expect(pageCreates(requests)).toHaveLength(1);
    expect(pageCreates(requests)[0]).not.toHaveProperty("allowDuplicate");
  });

  it("creates a new page only after the user chooses to save one", async () => {
    const { requests } = await openDetectingClip((request) =>
      Result.succeed(request.allowDuplicate ? PAGE : FOUND)
    );
    await edit("タイトル", "別件として残す記事");

    await clickSave();
    expect(heading()).not.toBe("Notion に保存しました");
    await click("新規に保存");

    expect(heading()).toBe("Notion に保存しました");
    expect(pageCreates(requests)).toHaveLength(2);
    expect(pageCreates(requests)[1]).toMatchObject({
      allowDuplicate: true,
      title: "別件として残す記事",
      url: INITIAL_TAB.url,
    });
  });

  it("returns to the kept input and checks again when saving with another URL", async () => {
    const { requests } = await openDetectingClip((request) =>
      Result.succeed(request.url === INITIAL_TAB.url ? FOUND : PAGE)
    );
    await edit("タイトル", "残す入力");
    await clickSave();

    await click("入力に戻る");

    expect(dom.window.document.activeElement?.tagName).toBe("H2");
    expect(getInput("タイトル").value).toBe("残す入力");
    expect(pageText()).not.toContain(EXISTING_PAGE.title);

    await edit("元ページの URL", "https://example.test/another");
    await clickSave();

    expect(heading()).toBe("Notion に保存しました");
    expect(pageCreates(requests)).toHaveLength(2);
    expect(pageCreates(requests)[1]).toMatchObject({
      url: "https://example.test/another",
    });
    expect(pageCreates(requests)[1]).not.toHaveProperty("allowDuplicate");
  });

  it("lists every returned match, names untitled pages and tells when more exist", async () => {
    const second = {
      pageId: "9b6d3a52-0b1d-4f6e-8d7c-2a1e5c4b7f22",
      title: " ",
      url: "https://www.notion.so/existing-second",
    };
    const { runtime } = await openDetectingClip(() =>
      Result.succeed({ existing: [EXISTING_PAGE, second], more: true })
    );

    await clickSave();

    expect(pageText()).toContain("ほかにも一致するページがあります。");
    await click("「無題」を開く");
    expect(runtime.openUrl).toHaveBeenCalledWith(second.url);
  });

  it("keeps the input and says nothing was saved when the lookup fails, then checks again on the next save", async () => {
    let attempts = 0;
    const { requests } = await openDetectingClip(() => {
      attempts += 1;
      return attempts === 1
        ? Result.fail({ kind: "network", step: "existing-pages" })
        : Result.succeed(PAGE);
    });
    await edit("タイトル", "残す入力");

    await clickSave();

    expect(pageText()).toContain("Notion に接続できませんでした。");
    expect(pageText()).toContain(LOOKUP_FAILED);
    expect(getInput("タイトル").value).toBe("残す入力");
    expect(heading()).toBe("記事一覧");

    await clickSave();

    expect(heading()).toBe("Notion に保存しました");
    expect(pageCreates(requests)).toHaveLength(2);
    expect(pageCreates(requests)[1]).not.toHaveProperty("allowDuplicate");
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
    expect(pageText()).not.toContain("保存が完了した可能性があります。");
    expect(pageCreates(context.requests)).toHaveLength(2);
    expect(pageCreates(context.requests)[1]).not.toHaveProperty(
      "allowDuplicate"
    );
  });

  it("does not add the lookup explanation to a failure of the save itself", async () => {
    await openDetectingClip(() => Result.fail({ kind: "network" }));

    await clickSave();

    expect(pageText()).toContain("Notion に接続できませんでした。");
    expect(pageText()).not.toContain(LOOKUP_FAILED);
  });
});
