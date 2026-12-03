import { Result } from "@praha/byethrow";
import { act } from "react";
import { describe, expect, it } from "vitest";
import type { NotionDatabaseOption, NotionForm } from "@/schemas/notion";
import { flush } from "../helpers/async";
import {
  click,
  clickSave,
  DATABASE,
  deferred,
  dom,
  edit,
  FORM,
  FORM_A,
  FORM_B,
  FORM_C,
  getButton,
  getInput,
  heading,
  INITIAL_TAB,
  PAGE,
  pageCreates,
  registerNotionPaneFixture,
  renderDirect,
  SECOND_FORM,
  SOURCE_A,
  SOURCE_B,
  SOURCE_C,
  saveButton,
  testRuntime,
} from "./notion_pane_fixture";

registerNotionPaneFixture();

const FORM_D = "3b1f0c52-6f0a-4a77-8d2b-0f4f1d3e9a11";
const SOURCE_D = "9d6e1b0e-4b1f-4f0c-9d9b-7a9d8a1c2e33";
const FORM_GONE = "aa1f0c52-6f0a-4a77-8d2b-0f4f1d3e9a99";
const THIS_HOST = new URL(INITIAL_TAB.url).hostname;

const NAMES: Record<string, string> = {
  [SOURCE_A]: "記事一覧",
  [SOURCE_B]: "別の保存先",
  [SOURCE_C]: "メモ",
  [SOURCE_D]: "読書ログ",
};
const THIRD_FORM: NotionForm = { ...FORM, dataSourceId: SOURCE_C, id: FORM_C };
const FOURTH_FORM: NotionForm = { ...FORM, dataSourceId: SOURCE_D, id: FORM_D };
const FORMS = [FORM, SECOND_FORM, THIRD_FORM, FOURTH_FORM];

function resolveNames(
  pairs: { databaseId: string; dataSourceId: string }[]
): NotionDatabaseOption[] {
  return pairs.map((pair) => ({ ...pair, label: NAMES[pair.dataSourceId] }));
}

function visit(formId: string, host = THIS_HOST) {
  return [{ formId, host, usedAt: 1 }];
}

function chipGroup(): HTMLElement | null {
  return dom.window.document.querySelector<HTMLElement>(
    '[role="group"][aria-label="保存先の切り替え"]'
  );
}

function chipNames(): string[] {
  return [...(chipGroup()?.querySelectorAll("button") ?? [])].map(
    (button) => button.textContent?.trim() ?? ""
  );
}

function rowNames(): string[] {
  return [
    ...(dom.window.document.querySelectorAll(
      ".notion-destination-chips button"
    ) ?? []),
  ].map((button) => button.textContent?.trim() ?? "");
}

function pressedChip(): string[] {
  return [
    ...(chipGroup()?.querySelectorAll('button[aria-pressed="true"]') ?? []),
  ].map((button) => button.textContent?.trim() ?? "");
}

function otherButton(): HTMLButtonElement {
  return getButton("その他");
}

async function chooseChip(name: string) {
  const chip = [...(chipGroup()?.querySelectorAll("button") ?? [])].find(
    (button) => button.textContent?.trim() === name
  );
  if (!chip) {
    throw new Error(`Chip not found: ${name}`);
  }
  await act(async () => {
    chip.click();
    await flush(dom.window);
  });
}

describe("Notion destination chips", () => {
  it("puts the form last used on this site first, then the last used form, then the saved order, and opens the first one", async () => {
    const { runtime } = testRuntime({
      forms: FORMS,
      lastFormId: FORM_C,
      resolveDestinations: resolveNames,
      siteForms: visit(FORM_D),
    });
    await renderDirect(runtime);

    expect(heading()).toBe("読書ログ");
    expect(rowNames()).toEqual(["読書ログ", "メモ", "記事一覧", "その他"]);
    expect(pressedChip()).toEqual(["読書ログ"]);
  });

  it("opens the last used form when this site has no memory, even if another site has one", async () => {
    const { runtime } = testRuntime({
      forms: FORMS,
      lastFormId: FORM_B,
      resolveDestinations: resolveNames,
      siteForms: visit(FORM_D, "other.example.test"),
    });
    await renderDirect(runtime);

    expect(heading()).toBe("別の保存先");
    expect(chipNames().slice(0, 3)).toEqual(["別の保存先", "記事一覧", "メモ"]);
  });

  it("opens the site form ahead of the last used form", async () => {
    const { runtime } = testRuntime({
      forms: FORMS,
      lastFormId: FORM_B,
      resolveDestinations: resolveNames,
      siteForms: visit(FORM_C),
    });
    await renderDirect(runtime);

    expect(heading()).toBe("メモ");
    expect(pressedChip()).toEqual(["メモ"]);
  });

  it("ignores a remembered form that was deleted", async () => {
    const { runtime } = testRuntime({
      forms: FORMS,
      lastFormId: FORM_B,
      resolveDestinations: resolveNames,
      siteForms: visit(FORM_GONE),
    });
    await renderDirect(runtime);

    expect(heading()).toBe("別の保存先");
    expect(pressedChip()).toEqual(["別の保存先"]);
  });

  it("does not use a site memory on a page that is not http or https", async () => {
    const { runtime } = testRuntime({
      forms: FORMS,
      getActive: async () =>
        Result.succeed({
          id: 1,
          title: "拡張機能",
          url: "chrome://extensions",
        }),
      lastFormId: FORM_B,
      resolveDestinations: resolveNames,
      siteForms: visit(FORM_C, "extensions"),
    });
    await renderDirect(runtime);

    expect(heading()).toBe("別の保存先");
  });

  it("falls back to the last used form when the remembered form's destination cannot be selected, and leaves it out of the chips", async () => {
    const { runtime } = testRuntime({
      forms: FORMS,
      lastFormId: FORM_B,
      resolveDestinations: (pairs) =>
        resolveNames(
          pairs.filter(({ dataSourceId }) => dataSourceId !== SOURCE_C)
        ),
      siteForms: visit(FORM_C),
    });
    await renderDirect(runtime);

    expect(heading()).toBe("別の保存先");
    expect(rowNames()).not.toContain("メモ");
    expect(rowNames().at(-1)).toBe("その他");
  });

  it("shows no chips when there is only one form, and still opens it", async () => {
    const { runtime } = testRuntime({
      forms: [FORM],
      resolveDestinations: resolveNames,
      siteForms: visit(FORM_A),
    });
    await renderDirect(runtime);

    expect(heading()).toBe("記事一覧");
    expect(chipGroup()).toBeNull();
    expect(dom.window.document.body.textContent).not.toContain("その他");
  });

  it("keeps 'その他' at the end even when every form already has a chip, and it opens the form list", async () => {
    const { runtime } = testRuntime({
      forms: [FORM, SECOND_FORM],
      lastFormId: FORM_A,
      resolveDestinations: resolveNames,
    });
    await renderDirect(runtime);
    expect(rowNames()).toEqual(["記事一覧", "別の保存先", "その他"]);

    await click(otherButton().textContent?.trim() ?? "その他");
    expect(heading()).toBe("保存先を選択");
    expect(
      dom.window.document.querySelectorAll(".notion-form-row")
    ).toHaveLength(2);
  });

  it("switches forms with one click, remembers the choice, and keeps the destination resolved", async () => {
    const resolution: { stalled: boolean } = { stalled: false };
    const never = new Promise<NotionDatabaseOption[]>(() => undefined);
    const { requests, runtime } = testRuntime({
      forms: FORMS,
      lastFormId: FORM_A,
      resolveDestinations: (pairs) =>
        resolution.stalled ? never : resolveNames(pairs),
    });
    await renderDirect(runtime);
    expect(heading()).toBe("記事一覧");
    resolution.stalled = true;

    await chooseChip("別の保存先");

    expect(heading()).toBe("別の保存先");
    expect(pressedChip()).toEqual(["別の保存先"]);
    expect(saveButton().getAttribute("aria-label")).toBe("別の保存先 に保存");
    expect(await runtime.storageLocalGet(["notionLastFormId"])).toEqual(
      Result.succeed({ notionLastFormId: FORM_B })
    );

    await clickSave();
    expect(pageCreates(requests)).toMatchObject([{ formId: FORM_B }]);
  });

  it("keeps the input and asks nothing when the selected chip is pressed again", async () => {
    const { runtime } = testRuntime({
      forms: FORMS,
      lastFormId: FORM_A,
      resolveDestinations: resolveNames,
    });
    await renderDirect(runtime);
    await edit("タイトルのリンク", "https://example.test/typed");

    await chooseChip("記事一覧");

    expect(pressedChip()).toEqual(["記事一覧"]);
    expect(dom.window.document.body.textContent).not.toContain(
      "未保存の入力を破棄しますか？"
    );
    expect(getInput("タイトルのリンク").value).toBe(
      "https://example.test/typed"
    );
  });

  it("asks before dropping unsaved input, and switches only when confirmed", async () => {
    const { runtime } = testRuntime({
      forms: FORMS,
      lastFormId: FORM_A,
      resolveDestinations: resolveNames,
    });
    await renderDirect(runtime);
    await edit("タイトルのリンク", "https://example.test/typed");

    await chooseChip("別の保存先");
    expect(heading()).toBe("記事一覧");
    expect(dom.window.document.body.textContent).toContain(
      "未保存の入力を破棄しますか？"
    );

    await click("編集に戻る");
    expect(heading()).toBe("記事一覧");
    expect(getInput("タイトルのリンク").value).toBe(
      "https://example.test/typed"
    );

    await chooseChip("別の保存先");
    await click("破棄して移動");
    expect(heading()).toBe("別の保存先");
    expect(getInput("タイトルのリンク").value).toBe(INITIAL_TAB.url);
  });

  it("disables the chips while a save is in progress", async () => {
    const saving = deferred<Result.Result<typeof PAGE, never>>();
    const { runtime } = testRuntime({
      forms: FORMS,
      lastFormId: FORM_A,
      resolveDestinations: resolveNames,
      respond: (request) =>
        request.action === "notionGetDatabaseSchema"
          ? Result.succeed({
              databaseId: DATABASE,
              dataSourceId: request.dataSourceId,
              properties: [{ id: "title", name: "Title", type: "title" }],
            })
          : saving.promise,
    });
    await renderDirect(runtime);

    await clickSave();
    expect(otherButton().disabled).toBe(true);
    expect(
      [...(chipGroup()?.querySelectorAll("button") ?? [])].every(
        (button) => button.disabled || button.hasAttribute("data-disabled")
      )
    ).toBe(true);

    await act(async () => {
      saving.complete(Result.succeed(PAGE));
      await flush(dom.window);
    });
  });

  it("tells forms that share a destination apart in the chip text and keeps the full name for assistive technology", async () => {
    const sharing: NotionForm = {
      ...FORM,
      clipAction: "webpage-content",
      id: FORM_D,
    };
    const { runtime } = testRuntime({
      forms: [FORM, sharing],
      lastFormId: FORM_A,
      resolveDestinations: resolveNames,
    });
    await renderDirect(runtime);

    const [first, second] = chipNames();
    expect(first).toContain("記事一覧");
    expect(second).toContain("記事一覧");
    expect(first).not.toBe(second);
    const titles = [...(chipGroup()?.querySelectorAll("button") ?? [])].map(
      (button) => button.getAttribute("aria-label")
    );
    expect(titles.every((title) => title?.startsWith("記事一覧"))).toBe(true);
    expect(new Set(titles).size).toBe(2);
  });

  it("reads only the clip tab itself, not a second time for a site memory, when no site has been remembered", async () => {
    const { runtime } = testRuntime({
      forms: FORMS,
      lastFormId: FORM_A,
      resolveDestinations: resolveNames,
    });
    await renderDirect(runtime);
    expect(runtime.getActiveTab).toHaveBeenCalledTimes(1);
  });
});
