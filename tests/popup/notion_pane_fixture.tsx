import { Result } from "@praha/byethrow";
import type { JSDOM } from "jsdom";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { safeParse } from "valibot";
import { afterEach, beforeEach, expect, vi } from "vite-plus/test";
import type { HomeFocusRequest, PaneSurface } from "@/popup/panes";
import { NotionPane } from "@/popup/panes/NotionPane";
import { NotionFormEditor } from "@/popup/panes/notion/NotionFormEditor";
import { NotionOptionsPane } from "@/popup/panes/notion/NotionOptionsPane";
import type { PopupRuntime } from "@/popup/runtime";
import { createStoryPopupRuntime } from "@/popup/storybook/createStoryPopupRuntime";
import {
  type NotionDatabaseOption,
  type NotionDatabaseSchema,
  type NotionError,
  type NotionForm,
  type NotionRequest,
  NotionRequestSchema,
  type NotionSiteForm,
} from "@/schemas/notion";
import { flush } from "../helpers/async";
import { inputValue } from "../helpers/forms";
import { createPopupDom } from "../helpers/popupDom";

export const FORM_A = "b7c65d60-0c76-4482-b715-2a42e98070fe";
export const FORM_B = "eccd903e-f9c8-4398-92d4-6953a22f27a2";
export const FORM_C = "0d4b7a55-7a1e-4f0c-9d0b-3f1f5f6f7a10";
export const DATABASE = "295ea6a4-eaa8-4aac-836e-70f58b27a4a4";
export const SOURCE_A = "7a0f31ae-5cca-42d9-9ef5-0235c21b9508";
export const SOURCE_B = "5ca3991f-d32d-44db-ac13-ab9d06cebe75";
export const SOURCE_C = "c1a0a4f2-52b7-4d0e-8a44-0f6a1f9f6b21";
export const PAGE = {
  pageId: "74b37ecf-37f5-4ac2-8d7e-6a7ab89efe31",
  url: "https://www.notion.so/saved",
};

export const FORM: NotionForm = {
  clipAction: "bookmark",
  databaseId: DATABASE,
  dataSourceId: SOURCE_A,
  defaults: [{ propertyId: "title", type: "title", value: "初期タイトル" }],
  defaultUrl: "https://example.test/default",
  detectExistingPages: false,
  id: FORM_A,
  revision: 1,
  schemaVersion: 2,
};
export const SECOND_FORM = {
  ...FORM,
  dataSourceId: SOURCE_B,
  id: FORM_B,
};

export const CONNECTION_ID = "a".repeat(64);
export const EDIT_ARTICLES = /^「記事一覧 · .*」を編集$/u;
export const CHOOSE_ARTICLES = /^「記事一覧 · .*」を選択$/u;
export const CHOOSE_OTHER = /^「別の保存先 · .*」を選択$/u;

export function searchResult(
  options: NotionDatabaseOption[],
  incomplete = false
) {
  return Result.succeed({ incomplete, options });
}

export const fixedStatus = { propertyId: "state", type: "status" } as const;
export const STATUS_FORMS = [
  { ...FORM, defaults: [{ ...fixedStatus, value: "unread-id" }] },
  {
    ...FORM,
    defaults: [{ ...fixedStatus, value: "reference-id" }],
    id: FORM_B,
  },
] satisfies NotionForm[];
export const STATUS_COLUMNS = [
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
export const MORE_FIELDS = /^さらに\d+件/u;
export const CHOOSE_UNREAD = /状態 = 未読.*を選択/u;
export const CHOOSE_REFERENCE = /状態 = 資料.*を選択/u;
export const DELETE_REFERENCE = /状態 = 資料.*を削除/u;

export const DELETE_ARTICLES = /^「記事一覧 · .*」を削除$/u;

export const INITIAL_TAB = {
  id: 1,
  title: "現在のタブ",
  url: "https://example.test/current",
};

export function schema(
  dataSourceId = SOURCE_A,
  extra: NotionDatabaseSchema["properties"] = []
): NotionDatabaseSchema {
  return {
    databaseId: DATABASE,
    dataSourceId,
    properties: [{ id: "title", name: "Title", type: "title" }, ...extra],
  };
}

export const STALE_DEFAULTS = {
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

export function deferred<T>() {
  let complete: (value: T) => void = () => undefined;
  const promise = new Promise<T>((resolve) => {
    complete = resolve;
  });
  return { complete, promise };
}

export let dom: JSDOM;
export let root: Root;
export let storageChangeListeners: Set<StorageChangeListener>;
export const navigate = vi.fn();
export const notify = { error: vi.fn(), info: vi.fn(), success: vi.fn() };

export function registerNotionPaneFixture() {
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
}

export function testRuntime({
  forms = [FORM],
  lastFormId,
  siteForms,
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
  siteForms?: NotionSiteForm[];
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
      notionSiteForms: siteForms,
    },
  });
  const requests = vi.fn(respond);
  const lookups = vi.fn<(background: boolean, sources: string[]) => void>();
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
      lookups(
        parsed.output.background === true,
        parsed.output.destinations.map(({ dataSourceId }) => dataSourceId)
      );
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
    getTab: vi.fn(getTab ?? (() => getActive())),
    isExtensionPage: true,
    openUrl: vi.fn<(url: string) => void>(),
    readNotionArticle: vi.fn(readArticle ?? base.readNotionArticle),
    readNotionArticleContent: vi.fn(
      readContent ?? base.readNotionArticleContent
    ),
    sendMessageToBackground: send,
    watchNotionTab: watchTab ?? base.watchNotionTab,
  } satisfies PopupRuntime;
  return { lookups, requests, runtime };
}

export async function render(
  runtime: PopupRuntime,
  surface: PaneSurface = "popup"
) {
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

export async function renderDirect(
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

export function focusSearchStandIn(): HTMLInputElement {
  const input = dom.window.document.createElement("input");
  dom.window.document.body.append(input);
  input.focus();
  return input;
}

export function destinationBlock() {
  return dom.window.document.querySelector(".notion-clip-destination")
    ?.textContent;
}

export async function renderOptions(runtime: PopupRuntime, newForm = false) {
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

export async function replaceToken(runtime: PopupRuntime, token: string) {
  await act(async () => {
    await runtime.storageLocalSet({ notionApiToken: token });
    for (const listener of storageChangeListeners) {
      listener({ notionApiToken: { newValue: token } }, "local");
    }
    await flush(dom.window);
  });
}

export function getButton(label: string | RegExp): HTMLButtonElement {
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

export function getInput(label: string): HTMLInputElement {
  const labelElement = [...dom.window.document.querySelectorAll("label")].find(
    (item) => item.textContent?.trim() === label
  );
  const control = labelElement?.control;
  if (!(control instanceof dom.window.HTMLInputElement)) {
    throw new Error(`Input not found: ${label}`);
  }
  return control;
}

function textOfLabelledBy(element: Element): string {
  return (element.getAttribute("aria-labelledby") ?? "")
    .split(" ")
    .map((id) => dom.window.document.getElementById(id)?.textContent ?? "")
    .join(" ")
    .trim();
}

export function clipActionGroup(): HTMLElement {
  const group = [
    ...dom.window.document.querySelectorAll<HTMLElement>('[role="radiogroup"]'),
  ].find((candidate) => textOfLabelledBy(candidate) === "内容");
  if (!group) {
    throw new Error("Clip action radio group not found");
  }
  return group;
}

export function clipActionRadio(name: string): HTMLElement {
  const radio = [
    ...clipActionGroup().querySelectorAll<HTMLElement>('[role="radio"]'),
  ].find((candidate) => textOfLabelledBy(candidate) === name);
  if (!radio) {
    throw new Error(`Clip action radio not found: ${name}`);
  }
  return radio;
}

export function selectedClipAction(): string {
  const checked = clipActionGroup().querySelector<HTMLElement>(
    '[role="radio"][aria-checked="true"]'
  );
  if (!checked) {
    throw new Error("No clip action is selected");
  }
  return textOfLabelledBy(checked);
}

export function clipActionDescriptionText(
  name: string = selectedClipAction()
): string | undefined {
  const id = clipActionRadio(name).getAttribute("aria-describedby");
  return id
    ? (dom.window.document.getElementById(id)?.textContent ?? undefined)
    : undefined;
}

export function clipActionStatus(): HTMLElement | null {
  return (
    clipActionGroup()
      .closest(".notion-clip-action-row")
      ?.querySelector<HTMLElement>(".notion-clip-status") ?? null
  );
}

export async function chooseClipAction(name: string) {
  await act(() => {
    clipActionRadio(name).click();
  });
}

export function saveButton(): HTMLButtonElement {
  const match = dom.window.document.querySelector<HTMLButtonElement>(
    "button.notion-save-button"
  );
  if (!match) {
    throw new Error("Save button not found");
  }
  return match;
}

export async function clickSave() {
  await act(async () => {
    saveButton().click();
    await flush(dom.window);
  });
}

export async function click(label: string | RegExp) {
  await act(async () => {
    getButton(label).click();
    await flush(dom.window);
  });
}

export async function openRow(name: string) {
  await click(`「${name}」の値の編集`);
}

export function menuItems(): HTMLElement[] {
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

export async function chooseMenuItem(name: string) {
  await act(async () => {
    menuItem(name).click();
    await flush(dom.window);
  });
}

export async function chooseFieldFromMenu(trigger: string, name: string) {
  await click(trigger);
  await chooseMenuItem(name);
}

export async function edit(label: string, value: string) {
  await act(async () => {
    inputValue(dom.window, getInput(label), value);
    await flush(dom.window);
  });
}

async function openCover() {
  if (!dom.window.document.querySelector(".notion-image-url-edit")) {
    await click("表紙を変更");
  }
}

export async function coverValue(): Promise<string> {
  await openCover();
  return getInput("表紙").value;
}

export async function editCover(value: string) {
  await openCover();
  await edit("表紙", value);
}

export function changeButton(): HTMLElement {
  const button = dom.window.document.querySelector<HTMLElement>(
    ".notion-image-url button:not(.notion-image-url-thumb)"
  );
  if (!button) {
    throw new Error("Cover change button not found");
  }
  return button;
}

export function coverThumb(): HTMLElement {
  const thumb = dom.window.document.querySelector<HTMLElement>(
    ".notion-image-url-thumb"
  );
  if (!thumb) {
    throw new Error("Cover thumbnail not found");
  }
  return thumb;
}

export function heading() {
  return dom.window.document.querySelector("h2")?.textContent;
}

export function pageCreates(
  requests: ReturnType<typeof testRuntime>["requests"]
) {
  return requests.mock.calls.flatMap(([request]) =>
    request.action === "notionCreatePage" ? [request] : []
  );
}

export function pageOverwrites(
  requests: ReturnType<typeof testRuntime>["requests"]
) {
  return requests.mock.calls.flatMap(([request]) =>
    request.action === "notionOverwritePage" ? [request] : []
  );
}

export function reloadedTabs(firstTitle: string, laterTitle: string) {
  return vi
    .fn<PopupRuntime["getActiveTab"]>()
    .mockResolvedValueOnce(
      Result.succeed({ ...INITIAL_TAB, title: firstTitle })
    )
    .mockResolvedValue(Result.succeed({ ...INITIAL_TAB, title: laterTitle }));
}

export function reloadWatch(
  reloads: () => number,
  settled: () => Promise<void> = () => Promise.resolve(),
  expired: () => Promise<void> = () => new Promise<void>(() => undefined)
) {
  return { changed: () => false, expired, reloads, settled, stop: vi.fn() };
}

export const realSetTimeout = globalThis.setTimeout;
export const noop = () => undefined;
export const MISSING_DESTINATION_HINT =
  "保存先が一覧に出ないときは、Notion でそのデータベースに連携を追加して「再取得」を押してください。";
export const RETURN_TO_TOKEN_SETTINGS = "連携トークンの設定に戻る";
export const acceptDestinationChange = (proceed: () => void) => proceed();

export async function renderFormEditor(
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

export function editorRuntime(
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
