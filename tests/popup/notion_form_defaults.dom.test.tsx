import { Result } from "@praha/byethrow";
import { act } from "react";
import { describe, expect, it, vi } from "vitest";
import { NotionFormEditor } from "@/popup/panes/notion/NotionFormEditor";
import type {
  NotionDatabaseSchema,
  NotionForm,
  NotionRequest,
} from "@/schemas/notion";
import { flush } from "../helpers/async";
import {
  acceptDestinationChange,
  click,
  DATABASE,
  dom,
  editorRuntime,
  FORM,
  noop,
  PAGE,
  registerNotionPaneFixture,
  renderFormEditor,
  renderOptions,
  root,
  SOURCE_A,
  SOURCE_B,
  schema,
  searchResult,
  selectedClipAction,
  testRuntime,
} from "./notion_pane_fixture";

registerNotionPaneFixture();

type Properties = NotionDatabaseSchema["properties"];

const sourceUrl = { id: "src", name: "元記事", type: "url" } as const;
const status = {
  id: "status",
  name: "状態",
  options: [{ id: "inbox", name: "Inbox" }],
  type: "status",
} as const;
const tags = {
  id: "tags",
  name: "タグ",
  options: [{ id: "tech", name: "技術" }],
  type: "multi_select",
} as const;
const pinned = { id: "pin", name: "ピン留め", type: "checkbox" } as const;

const labeledControl = (label: string): HTMLElement => {
  const control = [...dom.window.document.querySelectorAll("label")].find(
    (item) => item.textContent?.trim() === label
  )?.control;
  if (!(control instanceof dom.window.HTMLElement)) {
    throw new Error(`Control not found: ${label}`);
  }
  return control;
};
const switchOf = (label: string): HTMLElement => {
  const control = labeledControl(label);
  const found =
    control.getAttribute("role") === "switch"
      ? control
      : (
          control.closest("label") ?? control.parentElement
        )?.querySelector<HTMLElement>('[role="switch"]');
  if (!found) {
    throw new Error(`Switch not found: ${label}`);
  }
  return found;
};
const DESTINATION_WARNING = /保存先を変更すると[^\n]*/u;
const bodyText = () => dom.window.document.body.textContent ?? "";
const rowNames = () =>
  [...dom.window.document.querySelectorAll(".notion-row-name")].map(
    (element) => element.textContent
  );
const rowSummary = (name: string) =>
  [...dom.window.document.querySelectorAll(".notion-row")]
    .find((row) => row.querySelector(".notion-row-name")?.textContent === name)
    ?.querySelector(".notion-row-summary")?.textContent;

function savedForms(requests: ReturnType<typeof testRuntime>["requests"]) {
  return requests.mock.calls.flatMap(([request]) =>
    request.action === "notionMutateForm" &&
    request.mutation.operation !== "delete"
      ? [request.mutation.form]
      : []
  );
}

async function openNewForm(properties: Properties = []) {
  const { requests, runtime } = testRuntime({
    forms: [],
    respond: async (request: NotionRequest) => {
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
              label: "研究資料",
            },
          ]);
        case "notionGetDatabaseSchema":
          return Result.succeed(schema(SOURCE_A, properties));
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
    dom.window.document.querySelector<HTMLElement>('[role="option"]')?.click();
    await flush(dom.window);
  });
  return requests;
}

async function renderSaved(
  form: NotionForm,
  properties: Properties,
  onDirtyChange: (dirty: boolean) => void = noop
) {
  const { requests, runtime } = editorRuntime(form, properties);
  await renderFormEditor(runtime, form, onDirtyChange);
  return requests;
}

const LEGACY_FORM: NotionForm = {
  ...FORM,
  clipAction: "bookmark",
  defaults: [],
  defaultUrl: undefined,
  detectExistingPages: false,
  urlPropertyId: sourceUrl.id,
};

describe("new Notion form defaults", () => {
  it("starts on Save Webpage with the body, the main image and detection on", async () => {
    const requests = await openNewForm([sourceUrl]);
    expect(selectedClipAction()).toBe("Web ページ");
    expect(switchOf("本文を保存").getAttribute("aria-checked")).toBe("true");
    expect(labeledControl("本文の先頭に置く画像").textContent).toContain(
      "メイン画像"
    );
    expect(switchOf("既存ページを検出").getAttribute("aria-checked")).toBe(
      "true"
    );
    await click("フォームを保存");
    expect(savedForms(requests)[0]).toMatchObject({
      clipAction: "webpage-content",
      content: { imageSource: "main-image", pageContent: true },
      detectExistingPages: true,
      urlPropertyId: sourceUrl.id,
    });
  });

  it("keeps detection off when the database has no URL column", async () => {
    const requests = await openNewForm([status]);
    expect(switchOf("既存ページを検出").getAttribute("aria-checked")).toBe(
      "false"
    );
    await click("フォームを保存");
    expect(savedForms(requests)[0]).toMatchObject({
      detectExistingPages: false,
    });
  });

  it("lists the status and tag columns as unselected and leaves a checkbox out", async () => {
    const requests = await openNewForm([sourceUrl, status, pinned, tags]);
    expect(rowNames()).toContain("状態");
    expect(rowNames()).toContain("タグ");
    expect(rowNames()).not.toContain("ピン留め");
    expect(rowSummary("状態")).toContain("未選択");
    expect(rowSummary("タグ")).toContain("未選択");
    await click("フォームを保存");
    const [form] = savedForms(requests);
    expect(form.fieldSources).toEqual([
      { propertyId: "status", source: "none", type: "status" },
      { propertyId: "tags", source: "none", type: "multi_select" },
    ]);
    expect(form.defaults).toEqual([]);
  });

  it("keeps the recommended rows out of the discard warning when the destination is switched untouched", async () => {
    await openNewForm([sourceUrl, status, tags]);
    await click("保存先を変更");
    await act(async () => {
      [...dom.window.document.querySelectorAll<HTMLElement>('[role="option"]')]
        .find((option) => option.textContent?.includes("研究資料"))
        ?.click();
      await flush(dom.window);
    });
    const warning = bodyText().match(DESTINATION_WARNING)?.[0] ?? "";
    expect(warning).toContain("保存先を変更すると");
    expect(warning).not.toContain("状態");
    expect(warning).not.toContain("タグ");
    expect(rowNames()).toContain("状態");
    expect(rowNames()).toContain("タグ");
  });

  it("is not dirty until a destination is chosen", async () => {
    const onDirtyChange = vi.fn();
    const { runtime } = editorRuntime(FORM, []);
    await act(async () => {
      root.render(
        <NotionFormEditor
          confirmDestinationChange={acceptDestinationChange}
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
    expect(onDirtyChange).toHaveBeenCalled();
    expect(onDirtyChange).not.toHaveBeenCalledWith(true);
  });
});

describe("saved Notion forms keep their settings", () => {
  it("shows a saved Bookmark form as it was stored and saves it unchanged", async () => {
    const onDirtyChange = vi.fn();
    const requests = await renderSaved(
      LEGACY_FORM,
      [sourceUrl, status, pinned, tags],
      onDirtyChange
    );
    expect(selectedClipAction()).toBe("リンクのみ");
    expect(switchOf("本文を保存").getAttribute("aria-checked")).toBe("true");
    expect(labeledControl("本文の先頭に置く画像").textContent).toContain(
      "なし"
    );
    expect(switchOf("既存ページを検出").getAttribute("aria-checked")).toBe(
      "false"
    );
    expect(rowNames()).not.toContain("状態");
    expect(rowNames()).not.toContain("タグ");
    expect(onDirtyChange).not.toHaveBeenCalledWith(true);
    await click("フォームを保存");
    const [form] = savedForms(requests);
    expect(form).toMatchObject({
      clipAction: "bookmark",
      detectExistingPages: false,
    });
    expect(form).not.toHaveProperty("content");
    expect(form).not.toHaveProperty("fieldSources");
  });

  it("keeps a saved Save Webpage form without content settings on no leading image", async () => {
    const onDirtyChange = vi.fn();
    await renderSaved(
      { ...LEGACY_FORM, clipAction: "webpage-content" },
      [sourceUrl],
      onDirtyChange
    );
    expect(selectedClipAction()).toBe("Web ページ");
    expect(switchOf("本文を保存").getAttribute("aria-checked")).toBe("true");
    expect(labeledControl("本文の先頭に置く画像").textContent).toContain(
      "なし"
    );
    expect(bodyText()).not.toContain("メイン画像");
    expect(onDirtyChange).not.toHaveBeenCalledWith(true);
  });
});
