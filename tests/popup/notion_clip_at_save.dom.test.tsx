import { Result } from "@praha/byethrow";
import { act } from "react";
import { describe, expect, it } from "vitest";
import type { NotionDatabaseSchema, NotionForm } from "@/schemas/notion";
import { flush } from "../helpers/async";
import {
  CHOOSE_ARTICLES,
  click,
  clickSave,
  dom,
  FORM,
  FORM_B,
  getButton,
  getInput,
  PAGE,
  pageCreates,
  registerNotionPaneFixture,
  render,
  renderDirect,
  SOURCE_A,
  schema,
  storageChangeListeners,
  testRuntime,
} from "./notion_pane_fixture";

registerNotionPaneFixture();

const CHOOSE_RANK_FORM = /rank ← 保存時に選択する.*を選択/u;
const CHOOSE_REQUIRED_RANK_FORM = /rank は必須.*を選択/u;
const CHOOSE_CATEGORY_FORM = /カテゴリ ← 保存時に選択する.*を選択/u;

const SAKE_COLUMNS = [
  {
    id: "rank",
    name: "rank",
    options: ["S", "A", "A-", "B", "B+", "B-", "C", "F", "unknown"].map(
      (name) => ({ id: `rank-${name}`, name })
    ),
    type: "select",
  },
  {
    id: "category",
    name: "カテゴリ",
    options: ["日本酒", "ウィスキー", "ビール"].map((name) => ({
      id: `category-${name}`,
      name,
    })),
    type: "select",
  },
  {
    id: "tags",
    name: "タグ",
    options: ["吟醸", "大吟醸", "純米吟醸", "シングルモルト"].map((name) => ({
      id: `tag-${name}`,
      name,
    })),
    type: "multi_select",
  },
  {
    groups: [
      { id: "todo", name: "To-do", option_ids: ["inbox", "later"] },
      { id: "done", name: "Complete", option_ids: ["archive"] },
    ],
    id: "state",
    name: "ステータス",
    options: [
      { id: "inbox", name: "Inbox" },
      { id: "later", name: "Later" },
      { id: "archive", name: "Archive" },
    ],
    type: "status",
  },
] satisfies NotionDatabaseSchema["properties"];

const atSave = (propertyId: string, type: NotionForm["defaults"][0]["type"]) =>
  ({ propertyId, source: "at-save", type }) as const;

const SAKE_FORM: NotionForm = {
  ...FORM,
  defaults: [],
  fieldSources: [
    atSave("rank", "select"),
    atSave("category", "select"),
    atSave("tags", "multi_select"),
    atSave("state", "status"),
  ],
};

function sakeRuntime(form: NotionForm = SAKE_FORM) {
  return testRuntime({
    forms: [form],
    respond: (request) =>
      request.action === "notionGetDatabaseSchema"
        ? Result.succeed(schema(SOURCE_A, SAKE_COLUMNS))
        : Result.succeed(PAGE),
  });
}

async function openClip(runtime: ReturnType<typeof sakeRuntime>["runtime"]) {
  await render(runtime);
  await click(CHOOSE_ARTICLES);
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

async function choose(label: string, text: string) {
  await typeInto(label, text);
  await pressEnter(label);
}

async function showOptions(label: string) {
  await act(async () => {
    getInput(label).focus();
    getInput(label).dispatchEvent(
      new dom.window.KeyboardEvent("keydown", {
        bubbles: true,
        cancelable: true,
        key: "ArrowDown",
      })
    );
    await flush(dom.window);
  });
}

const optionTexts = () =>
  [...dom.window.document.querySelectorAll('[role="option"]')].map((option) =>
    option.textContent?.trim()
  );

describe("choose-at-save columns on the clip screen", () => {
  it.each([
    ["rank", ["S", "A", "A-", "B", "B+", "B-", "C", "F", "unknown"]],
    ["カテゴリ", ["日本酒", "ウィスキー", "ビール"]],
    ["タグ", ["吟醸", "大吟醸", "純米吟醸", "シングルモルト"]],
    ["ステータス", ["Inbox", "Later", "Archive"]],
  ])(
    "lists the database's real options of the %s column",
    async (label, expected) => {
      const { runtime } = sakeRuntime();
      await openClip(runtime);
      await showOptions(label);
      expect(optionTexts()).toEqual(expected);
    }
  );

  it("sends the chosen options with the page and leaves unchosen columns out", async () => {
    const { requests, runtime } = sakeRuntime();
    await openClip(runtime);
    await choose("rank", "A-");
    await choose("タグ", "大吟醸");
    await choose("ステータス", "Later");
    await clickSave();
    const [created] = pageCreates(requests);
    expect(created?.values).toEqual(
      expect.arrayContaining([
        { propertyId: "rank", type: "select", value: "rank-A-" },
        { propertyId: "tags", type: "multi_select", value: ["tag-大吟醸"] },
        { propertyId: "state", type: "status", value: "later" },
      ])
    );
    expect(created?.values.map(({ propertyId }) => propertyId).sort()).toEqual([
      "rank",
      "state",
      "tags",
    ]);
  });

  it("saves with nothing sent for the columns when none is chosen", async () => {
    const { requests, runtime } = sakeRuntime();
    await openClip(runtime);
    await clickSave();
    expect(pageCreates(requests)).toHaveLength(1);
    expect(pageCreates(requests)[0]?.values).toEqual([]);
  });

  it("does not report a choose-at-save column as a value that could not be read", async () => {
    const { runtime } = sakeRuntime();
    await openClip(runtime);
    const body = dom.window.document.body.textContent ?? "";
    expect(body).not.toContain("ページから値を取得できませんでした");
    expect(body).not.toContain("ページに値が見つかりませんでした");
    expect(body).not.toContain("初期値が設定されていません");
  });

  it("shows no hint for a column with no initial value assigned", async () => {
    const { runtime } = sakeRuntime({
      ...SAKE_FORM,
      fieldSources: [{ propertyId: "rank", source: "none", type: "select" }],
    });
    await openClip(runtime);
    const body = dom.window.document.body.textContent ?? "";
    expect(body).not.toContain("初期値が設定されていません");
    expect(body).not.toContain("未指定のまま保存できます");
  });

  it.each([
    [
      "absent",
      async () => Result.succeed({}),
      "ページに値が見つかりませんでした",
    ],
    [
      "unavailable",
      async () => Result.fail("unavailable" as const),
      "ページから値を取得できませんでした",
    ],
  ])(
    "keeps the hint for a page-sourced column that is %s",
    async (_reason, readArticle, hint) => {
      const { runtime } = testRuntime({
        forms: [
          {
            ...FORM,
            fieldSources: [
              { propertyId: "memo", source: "author", type: "rich_text" },
            ],
          },
        ],
        readArticle,
        respond: (request) =>
          request.action === "notionGetDatabaseSchema"
            ? Result.succeed(
                schema(SOURCE_A, [
                  { id: "memo", name: "メモ", type: "rich_text" },
                ])
              )
            : Result.succeed(PAGE),
      });
      await openClip(runtime);
      expect(dom.window.document.body.textContent).toContain(hint);
    }
  );

  it("blocks saving a required choose-at-save column until one is chosen", async () => {
    const { requests, runtime } = sakeRuntime({
      ...SAKE_FORM,
      fieldSettings: [{ propertyId: "category", required: true }],
    });
    await openClip(runtime);
    await clickSave();
    expect(pageCreates(requests)).toHaveLength(0);
    expect(dom.window.document.body.textContent).toContain(
      "必須のフィールドです。選択してください。"
    );
    await choose("カテゴリ *", "日本");
    await clickSave();
    expect(pageCreates(requests)[0]?.values).toEqual([
      { propertyId: "category", type: "select", value: "category-日本酒" },
    ]);
  });
  it("tells apart forms of one destination that choose different columns at save", async () => {
    const { runtime } = testRuntime({
      forms: [
        { ...SAKE_FORM, fieldSources: [atSave("rank", "select")] },
        {
          ...SAKE_FORM,
          fieldSources: [atSave("category", "select")],
          id: FORM_B,
        },
      ],
      respond: (request) =>
        request.action === "notionGetDatabaseSchema"
          ? Result.succeed(schema(SOURCE_A, SAKE_COLUMNS))
          : Result.succeed(PAGE),
    });
    await render(runtime);
    expect(getButton(CHOOSE_RANK_FORM)).toBeDefined();
    expect(getButton(CHOOSE_CATEGORY_FORM)).toBeDefined();
  });

  it("sends nothing for a column whose choice was cleared", async () => {
    const { requests, runtime } = sakeRuntime();
    await openClip(runtime);
    await choose("rank", "A-");
    await click("rank の選択を解除");
    await clickSave();
    expect(pageCreates(requests)).toHaveLength(1);
    expect(pageCreates(requests)[0]?.values).toEqual([]);
  });

  it("sends nothing for a multi-select column whose last choice was removed", async () => {
    const { requests, runtime } = sakeRuntime();
    await openClip(runtime);
    await choose("タグ", "大吟醸");
    await click("「大吟醸」を解除");
    await clickSave();
    expect(pageCreates(requests)[0]?.values).toEqual([]);
  });
});

const FIXED_RANK_FORM: NotionForm = {
  ...SAKE_FORM,
  defaults: [{ propertyId: "rank", type: "select", value: "rank-S" }],
  fieldSources: [{ propertyId: "rank", source: "fixed", type: "select" }],
};

async function publishForm(form: NotionForm) {
  await act(async () => {
    for (const listener of storageChangeListeners) {
      listener({ notionForms: { newValue: [form] } }, "local");
    }
    await flush(dom.window);
  });
}

describe("reloading a form whose column became choose-at-save", () => {
  const chosenAtSave: NotionForm = {
    ...SAKE_FORM,
    fieldSources: [atSave("rank", "select")],
    revision: 2,
  };

  it("drops the fixed value of the previous revision when the column is optional", async () => {
    const { requests, runtime } = sakeRuntime(FIXED_RANK_FORM);
    await openClip(runtime);
    expect(getInput("rank").value).toBe("S");
    await runtime.storageLocalSet({ notionForms: [chosenAtSave] });
    await publishForm(chosenAtSave);
    await click("フォームを再読み込み");
    expect(getInput("rank").value).toBe("");
    await clickSave();
    expect(pageCreates(requests)).toHaveLength(1);
    expect(pageCreates(requests)[0]?.values).toEqual([]);
  });

  it("blocks saving a required column until one is chosen after the reload", async () => {
    const required: NotionForm = {
      ...chosenAtSave,
      fieldSettings: [{ propertyId: "rank", required: true }],
    };
    const { requests, runtime } = sakeRuntime(FIXED_RANK_FORM);
    await openClip(runtime);
    await runtime.storageLocalSet({ notionForms: [required] });
    await publishForm(required);
    await click("フォームを再読み込み");
    await clickSave();
    expect(pageCreates(requests)).toHaveLength(0);
    expect(dom.window.document.body.textContent).toContain(
      "必須のフィールドです。選択してください。"
    );
  });

  it("keeps a value the user chose before the reload", async () => {
    const { requests, runtime } = sakeRuntime(FIXED_RANK_FORM);
    await openClip(runtime);
    await choose("rank", "A-");
    await runtime.storageLocalSet({ notionForms: [chosenAtSave] });
    await publishForm(chosenAtSave);
    await click("フォームを再読み込み");
    await clickSave();
    expect(pageCreates(requests)[0]?.values).toEqual([
      { propertyId: "rank", type: "select", value: "rank-A-" },
    ]);
  });
});

describe("choose-at-save columns when the clip screen opens directly", () => {
  it("creates nothing on opening and blocks saving a required column left unselected", async () => {
    const { requests, runtime } = testRuntime({
      forms: [
        {
          ...SAKE_FORM,
          fieldSettings: [{ propertyId: "category", required: true }],
        },
      ],
      respond: (request) =>
        request.action === "notionGetDatabaseSchema"
          ? Result.succeed(schema(SOURCE_A, SAKE_COLUMNS))
          : Result.succeed(PAGE),
    });
    await renderDirect(runtime);
    expect(getInput("カテゴリ *").value).toBe("");
    expect(pageCreates(requests)).toHaveLength(0);
    await clickSave();
    expect(pageCreates(requests)).toHaveLength(0);
    expect(dom.window.document.body.textContent).toContain(
      "必須のフィールドです。選択してください。"
    );
  });
});

describe("forms of one destination that differ only by a required choose-at-save column", () => {
  it("does not call them the same result and names which one is required", async () => {
    const optional: NotionForm = {
      ...SAKE_FORM,
      fieldSources: [atSave("rank", "select")],
    };
    const { runtime } = testRuntime({
      forms: [
        optional,
        {
          ...optional,
          fieldSettings: [{ propertyId: "rank", required: true }],
          id: FORM_B,
        },
      ],
      respond: (request) =>
        request.action === "notionGetDatabaseSchema"
          ? Result.succeed(schema(SOURCE_A, SAKE_COLUMNS))
          : Result.succeed(PAGE),
    });
    await render(runtime);
    const labels = [...dom.window.document.querySelectorAll("button")]
      .map((button) => button.getAttribute("aria-label") ?? "")
      .filter((label) => label.endsWith("を選択"));
    expect(labels).toHaveLength(2);
    for (const label of labels) {
      expect(label).not.toContain("同じ設定のフォームと保存結果は同じです");
    }
    expect(
      labels.filter((label) => label.includes("rank は必須"))
    ).toHaveLength(1);
    expect(getButton(CHOOSE_REQUIRED_RANK_FORM).disabled).toBe(false);
  });
});
