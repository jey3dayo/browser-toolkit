import { Result } from "@praha/byethrow";
import { act } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { NotionClipDestinationBlock } from "@/popup/panes/notion/NotionClipHeading";
import type { PopupRuntime } from "@/popup/runtime";
import type {
  NotionDatabaseOption,
  NotionForm,
  NotionSiteForm,
} from "@/schemas/notion";
import { flush } from "../helpers/async";
import {
  CHOOSE_ARTICLES,
  chooseClipAction,
  click,
  clickSave,
  clipActionGroup,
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
  render,
  renderDirect,
  replaceToken,
  root,
  SECOND_FORM,
  SOURCE_A,
  SOURCE_B,
  SOURCE_C,
  STATUS_COLUMNS,
  STATUS_FORMS,
  saveButton,
  schema,
  selectedClipAction,
  storageChangeListeners,
  testRuntime,
} from "./notion_pane_fixture";

registerNotionPaneFixture();

const FORM_D = "3b1f0c52-6f0a-4a77-8d2b-0f4f1d3e9a11";
const SOURCE_D = "9d6e1b0e-4b1f-4f0c-9d9b-7a9d8a1c2e33";
const FORM_GONE = "aa1f0c52-6f0a-4a77-8d2b-0f4f1d3e9a99";
const READING_LOG_ROW = /^「読書ログ · .*」を選択$/u;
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

function ignore(): void {}

function resolveNames(
  pairs: { databaseId: string; dataSourceId: string }[]
): NotionDatabaseOption[] {
  return pairs.map((pair) => ({ ...pair, label: NAMES[pair.dataSourceId] }));
}

describe("Notion destination icons", () => {
  const ICON_URL = "https://cdn.example.com/destination.png";
  const ICON = ".notion-destination-icon";

  function mockImages(outcome?: "error" | "load") {
    const images: HTMLImageElement[] = [];
    vi.stubGlobal(
      "Image",
      function DestinationImage(width: number, height: number) {
        const image = new dom.window.Image(width, height);
        images.push(image);
        if (outcome) {
          queueMicrotask(() =>
            image.dispatchEvent(new dom.window.Event(outcome))
          );
        }
        return image;
      }
    );
    return images;
  }

  it.each([false, true])(
    "decorates the destination name with an emoji (chip row: %s)",
    async (chips) => {
      const { runtime } = testRuntime({
        forms: chips ? [FORM, SECOND_FORM] : [FORM],
        lastFormId: FORM_A,
        resolveDestinations: (pairs) =>
          resolveNames(pairs).map((option) => ({
            ...option,
            ...(option.dataSourceId === SOURCE_A && {
              icon: { emoji: "📌", type: "emoji" },
            }),
          })),
      });
      await renderDirect(runtime);

      const { document } = dom.window;
      const headingElement = document.querySelector("h2");
      const label = chips
        ? chipGroup()?.querySelector("button")
        : headingElement;
      const icon = label?.querySelector(ICON);
      expect(icon?.textContent).toBe("📌");
      expect(icon?.getAttribute("aria-hidden")).toBe("true");
      expect(icon).toBe(label?.firstChild);
      if (chips) {
        expect(label?.getAttribute("aria-label")).toContain("記事一覧");
        expect(label?.getAttribute("aria-label")).not.toContain("📌");
        expect(headingElement?.querySelector(ICON)).toBeNull();
      }
      expect(document.querySelectorAll(ICON)).toHaveLength(1);

      await click(chips ? "その他" : "保存先を切り替え");
      expect(document.querySelector(ICON)).toBeNull();
    }
  );

  it.each([false, true])(
    "keeps a failed image out of the visible layout (chip row: %s)",
    async (chips) => {
      const images = mockImages("error");
      const { runtime } = testRuntime({
        forms: chips ? [FORM, SECOND_FORM] : [FORM],
        lastFormId: FORM_A,
        resolveDestinations: (pairs) =>
          resolveNames(pairs).map((option) => ({
            ...option,
            ...(option.dataSourceId === SOURCE_A && {
              icon: { external: { url: ICON_URL }, type: "external" },
            }),
          })),
      });
      await renderDirect(runtime);

      expect(images).toHaveLength(1);
      expect(dom.window.document.querySelector(ICON)).toBeNull();
      expect(heading()).toBe("記事一覧");
      expect(Boolean(chipGroup())).toBe(chips);
    }
  );

  it("displays a verified image with no referrer and keeps its space if the rendered image fails", async () => {
    const images = mockImages();
    const { runtime } = testRuntime({
      lastFormId: FORM_A,
      resolveDestinations: (pairs) =>
        resolveNames(pairs).map((option) => ({
          ...option,
          icon: { external: { url: ICON_URL }, type: "external" },
        })),
    });
    await renderDirect(runtime);

    expect(images).toHaveLength(1);
    expect(dom.window.document.querySelector("form")).toBeNull();
    expect(dom.window.document.querySelector(ICON)).toBeNull();
    await act(async () => {
      images[0].dispatchEvent(new dom.window.Event("load"));
      await flush(dom.window);
    });
    expect(dom.window.document.activeElement).toBe(getInput("Title"));
    const image = dom.window.document.querySelector(`img${ICON}`);
    expect(images[0].getAttribute("referrerpolicy")).toBe("no-referrer");
    expect(image?.getAttribute("src")).toBe(ICON_URL);
    expect(image?.getAttribute("referrerpolicy")).toBe("no-referrer");
    expect(image?.getAttribute("alt")).toBe("");
    expect(image?.getAttribute("aria-hidden")).toBe("true");
    image?.dispatchEvent(new dom.window.Event("error"));
    expect(dom.window.document.querySelector(`img${ICON}[data-failed]`)).toBe(
      image
    );
  });

  it.each(["http://cdn.example.com/icon.png", "https://10.0.0.1/icon.png"])(
    "does not request an unsupported image URL (%s)",
    async (url) => {
      const { runtime } = testRuntime({
        lastFormId: FORM_A,
        resolveDestinations: (pairs) =>
          resolveNames(pairs).map((option) => ({
            ...option,
            icon: { external: { url }, type: "external" },
          })),
      });
      await renderDirect(runtime);

      expect(
        dom.window.document.querySelector(".notion-clip-heading img")
      ).toBeNull();
      expect(heading()).toBe("記事一覧");
    }
  );

  it("retries a failed URL on a later lookup and cancels a preload when leaving the clip", async () => {
    const images = mockImages();
    const { runtime } = testRuntime({
      lastFormId: FORM_A,
      resolveDestinations: (pairs) =>
        resolveNames(pairs).map((option) => ({
          ...option,
          icon: { external: { url: ICON_URL }, type: "external" },
        })),
    });
    await renderDirect(runtime);
    expect(images[0]?.onload).toBeTypeOf("function");
    await act(async () => {
      images[0].dispatchEvent(new dom.window.Event("error"));
      await flush(dom.window);
    });

    await click("保存先を切り替え");
    await click(CHOOSE_ARTICLES);
    expect(images).toHaveLength(2);
    expect(images[1].onload).toBeTypeOf("function");
    expect(dom.window.document.querySelector(ICON)).toBeNull();

    act(() => root.render(null));
    expect(images[1].onload).toBeNull();
    expect(images[1].onerror).toBeNull();
    expect(images[1].getAttribute("src")).toBeNull();
  });

  it("keeps the original image request running when another destination resolves", async () => {
    const images = mockImages();
    const later = deferred<NotionDatabaseOption[]>();
    const { lookups, runtime } = testRuntime({
      forms: [FORM, { ...SECOND_FORM, clipAction: "webpage-content" }],
      lastFormId: FORM_A,
      resolveDestinations: (pairs) =>
        pairs.some(({ dataSourceId }) => dataSourceId === SOURCE_B)
          ? later.promise
          : resolveNames(pairs).map((option) => ({
              ...option,
              icon: { external: { url: ICON_URL }, type: "external" },
            })),
    });
    await renderDirect(runtime);
    expect(images).toHaveLength(1);
    expect(lookups).toHaveBeenCalledWith(true, [SOURCE_B]);
    const [first] = images;

    await act(async () => {
      later.complete([
        {
          databaseId: DATABASE,
          dataSourceId: SOURCE_B,
          icon: {
            external: { url: "https://cdn.example.com/another.png" },
            type: "external",
          },
          label: "別の保存先",
        },
      ]);
      await flush(dom.window);
    });
    expect(images).toHaveLength(2);
    expect(first.onload).toBeTypeOf("function");
    expect(first.getAttribute("src")).toBe(ICON_URL);
    expect(dom.window.document.querySelector("form")).toBeNull();

    await act(async () => {
      first.dispatchEvent(new dom.window.Event("load"));
      images[1].dispatchEvent(new dom.window.Event("error"));
      await flush(dom.window);
    });
    expect(chipNames()).toEqual(["記事一覧", "別の保存先"]);
    expect(chipGroup()?.querySelectorAll(ICON)).toHaveLength(1);
    expect(dom.window.document.activeElement).toBe(getInput("Title"));
  });
});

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
      ".notion-destination-chips .notion-destination-chip"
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
  it("puts the form last used on this site first in the chips, then the last used form, then the saved order, but opens the last used form", async () => {
    const { runtime } = testRuntime({
      forms: FORMS,
      lastFormId: FORM_C,
      resolveDestinations: resolveNames,
      siteForms: visit(FORM_D),
    });
    await renderDirect(runtime);
    expect(getInput("Title").value).toBe(INITIAL_TAB.title);

    expect(heading()).toBe("メモ");
    expect(rowNames()).toEqual(["読書ログ", "メモ", "記事一覧", "その他"]);
    expect(pressedChip()).toEqual(["メモ"]);
  });

  it("opens the last used form when this site has no memory, even if another site has one", async () => {
    const { runtime } = testRuntime({
      forms: FORMS,
      lastFormId: FORM_B,
      resolveDestinations: resolveNames,
      siteForms: visit(FORM_D, "other.example.test"),
    });
    await renderDirect(runtime);
    expect(getInput("Title").value).toBe(INITIAL_TAB.title);

    expect(heading()).toBe("別の保存先");
    expect(chipNames().slice(0, 3)).toEqual(["別の保存先", "記事一覧", "メモ"]);
  });

  it("opens the last used form even when this site remembers another one, and still puts the site's form first in the chips", async () => {
    const { runtime } = testRuntime({
      forms: FORMS,
      lastFormId: FORM_B,
      resolveDestinations: resolveNames,
      siteForms: visit(FORM_C),
    });
    await renderDirect(runtime);

    expect(heading()).toBe("別の保存先");
    expect(rowNames()).toEqual(["メモ", "別の保存先", "記事一覧", "その他"]);
    expect(pressedChip()).toEqual(["別の保存先"]);
  });

  it("ignores a remembered form that was deleted", async () => {
    const { runtime } = testRuntime({
      forms: FORMS,
      lastFormId: FORM_B,
      resolveDestinations: resolveNames,
      siteForms: visit(FORM_GONE),
    });
    await renderDirect(runtime);
    expect(getInput("Title").value).toBe(INITIAL_TAB.title);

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
    expect(getInput("Title").isConnected).toBe(true);

    expect(heading()).toBe("別の保存先");
  });

  it("opens the last used form, and leaves the site's remembered form out of the chips when its destination cannot be selected", async () => {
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
    expect(getInput("Title").value).toBe(INITIAL_TAB.title);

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
    expect(getInput("Title").value).toBe(INITIAL_TAB.title);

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

  it("switches forms with one click and remembers the choice", async () => {
    const { requests, runtime } = testRuntime({
      forms: FORMS,
      lastFormId: FORM_A,
      resolveDestinations: resolveNames,
    });
    await renderDirect(runtime);
    expect(heading()).toBe("記事一覧");

    await chooseChip("別の保存先");

    expect(heading()).toBe("別の保存先");
    expect(pressedChip()).toEqual(["別の保存先"]);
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

  it("moves focus to the title input, not the selected chip, after reloading from the duplicate screen", async () => {
    const detecting: NotionForm = {
      ...FORM,
      detectExistingPages: true,
      urlPropertyId: "source",
    };
    const { runtime } = testRuntime({
      forms: [detecting, SECOND_FORM, THIRD_FORM],
      lastFormId: FORM_A,
      resolveDestinations: resolveNames,
      respond: (request) => {
        switch (request.action) {
          case "notionGetDatabaseSchema":
            return Result.succeed({
              databaseId: DATABASE,
              dataSourceId: request.dataSourceId,
              properties: [
                { id: "title", name: "Title", type: "title" },
                { id: "source", name: "出典", type: "url" },
              ],
            });
          case "notionCreatePage":
            return Result.succeed({
              existing: [
                {
                  pageId: "5d2c8f0e-4f4b-4c0f-9a53-1c0f6f1f3a11",
                  title: "保存済みの記事",
                  url: "https://www.notion.so/existing",
                },
              ],
              more: false,
            });
          default:
            return Result.fail({ kind: "conflict", status: 409 });
        }
      },
    });
    await renderDirect(runtime);
    await clickSave();
    await click("上書きする");
    const reload = getButton("フォームを再読み込み");
    reload.focus();

    await act(async () => {
      reload.click();
      await flush(dom.window);
    });

    expect(dom.window.document.body.textContent).not.toContain(
      "重複しています。上書きしますか？"
    );
    expect(dom.window.document.activeElement).toBe(getInput("Title"));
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
    for (const title of titles) {
      const parts = title?.split(" · ") ?? [];
      expect(new Set(parts).size).toBe(parts.length);
    }
  });

  it("tells forms apart by the accessible name and title when only one of them chooses a column at save", async () => {
    const rank = { propertyId: "rank", type: "select" } as const;
    const { runtime } = testRuntime({
      forms: [
        { ...FORM, defaults: [], fieldSources: [{ ...rank, source: "none" }] },
        {
          ...FORM,
          defaults: [],
          fieldSources: [{ ...rank, source: "at-save" }],
          id: FORM_D,
        },
      ],
      lastFormId: FORM_A,
      resolveDestinations: resolveNames,
    });
    await renderDirect(runtime);

    const chips = [...(chipGroup()?.querySelectorAll("button") ?? [])];
    const labels = chips.map((chip) => chip.getAttribute("aria-label") ?? "");
    expect(new Set(labels).size).toBe(2);
    expect(labels[0]).not.toContain("保存時に選択");
    expect(labels[1]).toContain("保存時に選択 1 件");
    chips.forEach((chip, index) => {
      expect(labels[index]?.startsWith(chip.textContent?.trim() ?? "")).toBe(
        true
      );
      expect(chip.getAttribute("title")).toBe(labels[index]);
    });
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

describe("Notion destination chips: what is shown", () => {
  it("orders the chips by the page that was clipped, reading the tab once even when a site is remembered", async () => {
    const getActive = vi
      .fn<PopupRuntime["getActiveTab"]>()
      .mockResolvedValueOnce(Result.succeed(INITIAL_TAB))
      .mockResolvedValue(
        Result.succeed({
          ...INITIAL_TAB,
          url: "https://redirected.example.test/after",
        })
      );
    const { runtime } = testRuntime({
      forms: FORMS,
      getActive,
      lastFormId: FORM_A,
      resolveDestinations: resolveNames,
      siteForms: [
        { formId: FORM_D, host: THIS_HOST, usedAt: 1 },
        { formId: FORM_C, host: "redirected.example.test", usedAt: 2 },
      ],
    });
    await renderDirect(runtime);

    expect(getActive).toHaveBeenCalledTimes(1);
    expect(rowNames()).toEqual([
      "読書ログ",
      "記事一覧",
      "別の保存先",
      "その他",
    ]);
  });

  it("leaves forms that cannot be told apart out of the chips", async () => {
    const { runtime } = testRuntime({
      forms: [FORM, SECOND_FORM, THIRD_FORM],
      lastFormId: FORM_A,
      resolveDestinations: (pairs) =>
        pairs.map((pair) => ({
          ...pair,
          label: pair.dataSourceId === SOURCE_A ? "記事一覧" : "メモ",
        })),
    });
    await renderDirect(runtime);

    expect(rowNames()).toEqual(["記事一覧", "その他"]);
  });

  it("keeps the visible text of a chip at the start of its accessible name", async () => {
    const sharing: NotionForm = {
      ...FORM,
      clipAction: "webpage-content",
      id: FORM_D,
    };
    const { runtime } = testRuntime({
      forms: [FORM, sharing, THIRD_FORM],
      lastFormId: FORM_A,
      resolveDestinations: resolveNames,
    });
    await renderDirect(runtime);

    const chips = [
      ...(chipGroup()?.querySelectorAll<HTMLElement>("button") ?? []),
    ];
    expect(chips.length).toBeGreaterThan(1);
    for (const chip of chips) {
      const visible = chip.textContent?.trim() ?? "";
      expect(chip.getAttribute("aria-label")?.startsWith(visible)).toBe(true);
    }
  });

  it("replaces the destination block with the chips, keeping the heading for assistive technology and the edit button", async () => {
    const { runtime } = testRuntime({
      forms: FORMS,
      lastFormId: FORM_A,
      resolveDestinations: resolveNames,
    });
    await renderDirect(runtime);

    const title = dom.window.document.querySelector("h2");
    expect(title?.textContent).toBe("記事一覧");
    expect(title?.classList.contains("mbu-visually-hidden")).toBe(true);
    expect(
      dom.window.document.querySelector(".notion-clip-destination .hint")
    ).toBeNull();
    expect(() => getButton("保存先を切り替え")).toThrow();
    expect(getButton("このフォームを編集")).toBeTruthy();
  });

  it("hides the destination details along with the name when the chips are shown, and keeps them without chips", async () => {
    const withParent = (
      pairs: { databaseId: string; dataSourceId: string }[]
    ) => resolveNames(pairs).map((pair) => ({ ...pair, parentLabel: "Home" }));
    const detailHints = () =>
      [
        ...dom.window.document.querySelectorAll(
          ".notion-clip-destination .hint"
        ),
      ].filter((hint) => hint.textContent?.includes("Home"));

    const chips = testRuntime({
      forms: FORMS,
      lastFormId: FORM_A,
      resolveDestinations: withParent,
    });
    await renderDirect(chips.runtime);
    expect(detailHints()).toHaveLength(1);
    expect(
      detailHints().every((hint) =>
        hint.classList.contains("mbu-visually-hidden")
      )
    ).toBe(true);
  });

  it("shows the destination details when there are no chips", async () => {
    const { runtime } = testRuntime({
      forms: [FORM],
      resolveDestinations: (pairs) =>
        resolveNames(pairs).map((pair) => ({ ...pair, parentLabel: "Home" })),
    });
    await renderDirect(runtime);
    const hint = [
      ...dom.window.document.querySelectorAll(".notion-clip-destination .hint"),
    ].find((element) => element.textContent?.includes("Home"));
    expect(hint?.classList.contains("mbu-visually-hidden")).toBe(false);
  });

  it("keeps the destination block as it was when there are no chips", async () => {
    const { runtime } = testRuntime({
      forms: [FORM],
      resolveDestinations: resolveNames,
    });
    await renderDirect(runtime);

    const title = dom.window.document.querySelector("h2");
    expect(title?.classList.contains("mbu-visually-hidden")).toBe(false);
    expect(getButton("保存先を切り替え")).toBeTruthy();
    expect(getButton("このフォームを編集")).toBeTruthy();
  });
});

describe("Notion destination chips: telling chips apart", () => {
  function chipButtons(): HTMLButtonElement[] {
    return [...(chipGroup()?.querySelectorAll("button") ?? [])];
  }

  it("tells forms that share a destination and differ only in a fixed value apart in the visible text", async () => {
    const { runtime } = testRuntime({
      forms: STATUS_FORMS,
      lastFormId: FORM_A,
      resolveDestinations: resolveNames,
      respond: (request) =>
        request.action === "notionGetDatabaseSchema"
          ? Result.succeed(schema(SOURCE_A, STATUS_COLUMNS))
          : Result.succeed(PAGE),
    });
    await renderDirect(runtime);

    const [first, second] = chipNames();
    expect(first).not.toBe(second);
    expect(first).toContain("未読");
    expect(second).toContain("資料");
  });

  it("tells destinations that share every name apart by the clip action in the visible text", async () => {
    const webpage: NotionForm = {
      ...FORM,
      clipAction: "webpage-content",
      dataSourceId: SOURCE_B,
      id: FORM_B,
    };
    const { runtime } = testRuntime({
      forms: [FORM, webpage],
      lastFormId: FORM_A,
      resolveDestinations: (pairs) =>
        pairs.map((pair) => ({
          ...pair,
          label: "Inbox",
          parentLabel: "Home",
          sourceName: "記事",
        })),
    });
    await renderDirect(runtime);

    const [first, second] = chipNames();
    expect(first).not.toBe(second);
    expect(
      new Set(chipButtons().map((chip) => chip.getAttribute("aria-label"))).size
    ).toBe(2);
  });

  it("keeps the end of two long names that only differ there, outside the part that is cut off", async () => {
    const longName =
      "記事を読んだあとに書き残しておく感想とメモをためておく保存先";
    const { runtime } = testRuntime({
      forms: [FORM, SECOND_FORM],
      lastFormId: FORM_A,
      resolveDestinations: (pairs) =>
        pairs.map((pair) => ({
          ...pair,
          label:
            pair.dataSourceId === SOURCE_B ? `${longName}（予備）` : longName,
        })),
    });
    await renderDirect(runtime);

    const kept = chipButtons().map(
      (chip) =>
        chip.querySelector(".notion-destination-chip-keep")?.textContent ?? ""
    );
    expect(new Set(kept).size).toBe(2);
    expect(kept[1]).toContain("（予備）");
    expect(chipNames()).toEqual([longName, `${longName}（予備）`]);
  });

  it("leaves out summaries with nothing in them and repeats no part of the accessible name", async () => {
    const webpage: NotionForm = {
      ...FORM,
      clipAction: "webpage-content",
      id: FORM_D,
    };
    const { runtime } = testRuntime({
      forms: [FORM, webpage],
      lastFormId: FORM_A,
      resolveDestinations: resolveNames,
    });
    await renderDirect(runtime);

    for (const chip of chipButtons()) {
      const label = chip.getAttribute("aria-label") ?? "";
      expect(label).not.toContain("0 件");
      const parts = label.split(" · ");
      expect(new Set(parts).size).toBe(parts.length);
    }
  });

  it("adds no title to chips whose visible text is the whole name", async () => {
    const { runtime } = testRuntime({
      forms: [FORM, SECOND_FORM, THIRD_FORM],
      lastFormId: FORM_A,
      resolveDestinations: resolveNames,
    });
    await renderDirect(runtime);

    expect(chipButtons().map((chip) => chip.hasAttribute("title"))).toEqual([
      false,
      false,
      false,
    ]);
  });

  it("adds a title to chips that had to be told apart", async () => {
    const { runtime } = testRuntime({
      forms: STATUS_FORMS,
      lastFormId: FORM_A,
      resolveDestinations: resolveNames,
      respond: (request) =>
        request.action === "notionGetDatabaseSchema"
          ? Result.succeed(schema(SOURCE_A, STATUS_COLUMNS))
          : Result.succeed(PAGE),
    });
    await renderDirect(runtime);

    expect(chipButtons().every((chip) => chip.hasAttribute("title"))).toBe(
      true
    );
  });
});

describe("Notion destination chips: resolving the form to open", () => {
  const NETWORK = "Notion に接続できませんでした。";

  it("keeps the connection error with a retry when every form fails and there is nothing to open directly", async () => {
    const { runtime } = testRuntime({
      forms: [FORM, SECOND_FORM],
      resolveDestinations: () => Result.fail({ kind: "network" }),
    });
    await renderDirect(runtime);

    expect(dom.window.document.body.textContent).toContain(NETWORK);
    expect(getButton("再試行")).toBeDefined();
  });

  it("asks for the connection again from the start of the decision when retrying", async () => {
    const mode: { failing: boolean } = { failing: true };
    const { runtime } = testRuntime({
      forms: [FORM, SECOND_FORM],
      lastFormId: FORM_A,
      resolveDestinations: (pairs) =>
        mode.failing ? Result.fail({ kind: "network" }) : resolveNames(pairs),
    });
    await renderDirect(runtime);
    expect(dom.window.document.body.textContent).toContain(NETWORK);

    mode.failing = false;
    await click("再試行");

    expect(heading()).toBe("記事一覧");
    expect(getInput("Title").isConnected).toBe(true);
  });
});

describe("Notion destination chips: memory that appears while open", () => {
  it("keeps the chips on screen when the first site memory is saved while the screen is open", async () => {
    const { runtime } = testRuntime({
      forms: FORMS,
      lastFormId: FORM_A,
      resolveDestinations: resolveNames,
    });
    await renderDirect(runtime);
    const names = rowNames();
    const counts: number[] = [];
    const observer = new dom.window.MutationObserver(() => {
      counts.push(rowNames().length);
    });
    observer.observe(dom.window.document.body, {
      childList: true,
      subtree: true,
    });

    await act(async () => {
      await runtime.storageLocalSet({ notionSiteForms: visit(FORM_A) });
      for (const listener of storageChangeListeners) {
        listener({ notionForms: { newValue: FORMS } }, "local");
      }
      await flush(dom.window);
    });
    observer.disconnect();

    expect(counts).not.toContain(0);
    expect(rowNames()).toEqual(names);
  });
});

describe("Notion destination chips: page and form changes", () => {
  const SITE_A = "a.example.test";
  const SITE_B = "b.example.test";
  const sites: NotionSiteForm[] = [
    { formId: FORM_A, host: SITE_A, usedAt: 2 },
    { formId: FORM_B, host: SITE_B, usedAt: 1 },
  ];
  const tabOn = (host: string) => ({
    id: 1,
    title: host,
    url: `https://${host}/page`,
  });

  it("opens the last used form, not the form the page's site remembers, and orders the chips by the page that was clipped", async () => {
    const getActive = vi
      .fn<PopupRuntime["getActiveTab"]>()
      .mockResolvedValueOnce(Result.succeed(tabOn(SITE_A)))
      .mockResolvedValue(Result.succeed(tabOn("c.example.test")));
    const { runtime } = testRuntime({
      forms: [FORM, SECOND_FORM, THIRD_FORM],
      getActive,
      getTab: async () => Result.succeed(tabOn("c.example.test")),
      lastFormId: FORM_C,
      resolveDestinations: resolveNames,
      siteForms: sites,
    });
    await renderDirect(runtime);

    expect(heading()).toBe("メモ");
    expect(rowNames()).toEqual(["記事一覧", "メモ", "別の保存先", "その他"]);
  });

  it("drops the previous site from the chip order when the next clip has no page address", async () => {
    const getActive = vi
      .fn<PopupRuntime["getActiveTab"]>()
      .mockResolvedValueOnce(Result.succeed(tabOn(SITE_B)))
      .mockResolvedValue(Result.succeed({ id: 1, title: "拡張機能" }));
    const { runtime } = testRuntime({
      forms: [FORM, SECOND_FORM, THIRD_FORM],
      getActive,
      lastFormId: FORM_A,
      resolveDestinations: resolveNames,
      siteForms: sites,
    });
    await renderDirect(runtime);
    expect(rowNames()).toEqual(["別の保存先", "記事一覧", "メモ", "その他"]);

    await chooseChip("メモ");

    expect(heading()).toBe("メモ");
    expect(rowNames()).toEqual(["記事一覧", "別の保存先", "メモ", "その他"]);
  });

  it("opens the fallback form that resolves without waiting for a chip-only destination", async () => {
    const slow = deferred<NotionDatabaseOption[]>();
    const chipOnly: NotionForm = { ...FORM, clipAction: "webpage-content" };
    const { runtime } = testRuntime({
      forms: [chipOnly, SECOND_FORM, THIRD_FORM],
      lastFormId: FORM_B,
      resolveDestinations: (pairs) => {
        if (pairs.some(({ dataSourceId }) => dataSourceId === SOURCE_A)) {
          return slow.promise;
        }
        return resolveNames(
          pairs.filter(({ dataSourceId }) => dataSourceId !== SOURCE_C)
        );
      },
      siteForms: visit(FORM_C),
    });
    await renderDirect(runtime);

    expect(heading()).toBe("別の保存先");
    expect(saveButton().disabled).toBe(false);
    expect(rowNames()).not.toContain("記事一覧");

    await act(async () => {
      slow.complete(
        resolveNames([{ databaseId: DATABASE, dataSourceId: SOURCE_A }])
      );
      await flush(dom.window);
    });
    expect(rowNames()).toContain("記事一覧");
  });

  it("tells destinations that look the same apart in the visible chip text", async () => {
    const archive: NotionForm = {
      ...FORM,
      dataSourceId: SOURCE_B,
      id: FORM_B,
    };
    const { runtime } = testRuntime({
      forms: [FORM, archive],
      lastFormId: FORM_A,
      resolveDestinations: (pairs) =>
        pairs.map((pair) => ({
          ...pair,
          label: "Inbox",
          parentLabel: pair.dataSourceId === SOURCE_B ? "Archive" : "Projects",
        })),
    });
    await renderDirect(runtime);

    const [first, second] = chipNames();
    expect(first).not.toBe(second);
    expect(first).toContain("Projects");
    expect(second).toContain("Archive");
  });

  it("still opens the form that resolves when another chip's destination cannot be read", async () => {
    const unreadable: NotionForm = {
      ...SECOND_FORM,
      clipAction: "webpage-content",
    };
    const { runtime } = testRuntime({
      forms: [FORM, unreadable, THIRD_FORM],
      lastFormId: FORM_A,
      resolveDestinations: (pairs) =>
        pairs.some(({ dataSourceId }) => dataSourceId === SOURCE_B)
          ? Result.fail({ kind: "network" })
          : resolveNames(pairs),
    });
    await renderDirect(runtime);

    expect(heading()).toBe("記事一覧");
    expect(saveButton().disabled).toBe(false);
    expect(rowNames()).toContain("記事一覧");
    expect(rowNames()).toContain("メモ");
    expect(rowNames()).not.toContain("別の保存先");
    expect(rowNames().at(-1)).toBe("その他");
  });

  it("never shows more chips than the limit after choosing a form from 'その他'", async () => {
    const { runtime } = testRuntime({
      forms: FORMS,
      lastFormId: FORM_A,
      resolveDestinations: resolveNames,
    });
    await renderDirect(runtime);
    expect(rowNames()).toHaveLength(4);

    await click("その他");
    await click(READING_LOG_ROW);

    expect(heading()).toBe("読書ログ");
    expect(pressedChip()).toEqual(["読書ログ"]);
    expect(chipNames()).toHaveLength(3);
    expect(rowNames().at(-1)).toBe("その他");
  });

  it("moves focus to the pressed chip, not the hidden heading, after a form was chosen from the list", async () => {
    const { runtime } = testRuntime({
      forms: FORMS,
      lastFormId: FORM_A,
      resolveDestinations: resolveNames,
    });
    await renderDirect(runtime);

    await click("その他");
    await click(READING_LOG_ROW);

    const active = dom.window.document.activeElement;
    expect(active?.getAttribute("aria-pressed")).toBe("true");
    expect(active?.textContent?.trim()).toBe("読書ログ");
  });

  it("puts the pressed chip in the tab order at the start and after choosing a form from the list", async () => {
    const { runtime } = testRuntime({
      forms: FORMS,
      lastFormId: FORM_B,
      resolveDestinations: resolveNames,
    });
    await renderDirect(runtime);
    const tabStops = () =>
      [...(chipGroup()?.querySelectorAll("button") ?? [])]
        .filter((button) => button.tabIndex === 0)
        .map((button) => button.textContent?.trim());
    expect(tabStops()).toEqual(["別の保存先"]);

    await click("その他");
    await click(READING_LOG_ROW);

    expect(pressedChip()).toEqual(["読書ログ"]);
    expect(tabStops()).toEqual(["読書ログ"]);
  });

  it("goes back to the pressed chip, not the last focused one, when tabbing back from outside the chips", async () => {
    const { runtime } = testRuntime({
      forms: FORMS,
      lastFormId: FORM_B,
      resolveDestinations: resolveNames,
    });
    await renderDirect(runtime);
    const buttons = [...(chipGroup()?.querySelectorAll("button") ?? [])];
    const [pressed, next] = buttons;
    const tabStops = () => buttons.filter((button) => button.tabIndex === 0);

    await act(async () => {
      pressed?.focus();
      await flush(dom.window);
    });
    await act(async () => {
      next?.focus();
      await flush(dom.window);
    });
    expect(tabStops()).toEqual([next]);

    await act(async () => {
      otherButton().focus();
      await flush(dom.window);
    });

    expect(tabStops()).toEqual([pressed]);
    expect(pressedChip()).toEqual(["別の保存先"]);
  });

  it("does not show a chip for the open form once it was deleted", async () => {
    const sibling: NotionForm = {
      ...FORM,
      clipAction: "webpage-content",
      id: FORM_D,
    };
    const { runtime } = testRuntime({
      forms: [FORM, sibling, THIRD_FORM],
      lastFormId: FORM_A,
      resolveDestinations: resolveNames,
    });
    await renderDirect(runtime);
    expect(pressedChip()).toHaveLength(1);

    await act(async () => {
      await runtime.storageLocalSet({ notionForms: [sibling, THIRD_FORM] });
      for (const listener of storageChangeListeners) {
        listener({ notionForms: { newValue: [sibling, THIRD_FORM] } }, "local");
      }
      await flush(dom.window);
    });

    expect(chipNames()).toEqual(["記事一覧", "メモ"]);
    expect(pressedChip()).toEqual([]);
  });
});

describe("Notion destination chips: looking up chip-only destinations", () => {
  const NOTED_FORM: NotionForm = {
    ...FORM,
    dataSourceId: SOURCE_C,
    defaults: [
      ...FORM.defaults,
      { propertyId: "note", type: "rich_text", value: "メモ" },
    ],
    id: FORM_C,
  };
  const forms = [FORM, SECOND_FORM, NOTED_FORM];
  const onlyNoted = (pairs: { dataSourceId: string }[]) =>
    pairs.length === 1 && pairs[0]?.dataSourceId === SOURCE_C;

  it("opens the last used form and the list when the lookup for a chip-only destination fails", async () => {
    const { runtime } = testRuntime({
      forms,
      lastFormId: FORM_A,
      resolveDestinations: (pairs) =>
        onlyNoted(pairs)
          ? Result.fail({ kind: "network" })
          : resolveNames(pairs),
    });
    await renderDirect(runtime);

    expect(heading()).toBe("記事一覧");
    expect(getInput("Title").isConnected).toBe(true);
    expect(rowNames()).toEqual(["記事一覧", "別の保存先", "その他"]);

    await click("その他");
    expect(heading()).toBe("保存先を選択");
  });

  it("opens the last used form and the list when the lookup for a chip-only destination never answers", async () => {
    const never = new Promise<NotionDatabaseOption[]>(ignore);
    const { runtime } = testRuntime({
      forms,
      lastFormId: FORM_A,
      resolveDestinations: (pairs) =>
        onlyNoted(pairs) ? never : resolveNames(pairs),
    });
    await renderDirect(runtime);

    expect(heading()).toBe("記事一覧");
    expect(rowNames()).toEqual(["記事一覧", "別の保存先", "その他"]);

    await click("その他");
    expect(heading()).toBe("保存先を選択");
    expect(dom.window.document.body.textContent).toContain("別の保存先");
  });

  it("does not bring a destination back into the chips after the list left it out", async () => {
    const { runtime } = testRuntime({
      forms,
      lastFormId: FORM_A,
      resolveDestinations: (pairs) =>
        resolveNames(
          pairs.length > 1
            ? pairs.filter(({ dataSourceId }) => dataSourceId !== SOURCE_C)
            : pairs
        ),
    });
    await renderDirect(runtime);
    expect(rowNames()).toEqual(["記事一覧", "別の保存先", "メモ", "その他"]);

    await click("その他");
    await click(CHOOSE_ARTICLES);

    expect(heading()).toBe("記事一覧");
    expect(rowNames()).toEqual(["記事一覧", "別の保存先", "その他"]);
  });

  it("looks up chip-only destinations in one request, after the form to open has loaded", async () => {
    const resolveDestinations = vi.fn(resolveNames);
    const { requests, runtime } = testRuntime({
      forms: [...forms, { ...FOURTH_FORM, defaults: NOTED_FORM.defaults }],
      lastFormId: FORM_A,
      resolveDestinations,
    });
    await renderDirect(runtime);

    const chipLookups = resolveDestinations.mock.calls.filter(
      ([pairs]) => !pairs.some(({ dataSourceId }) => dataSourceId === SOURCE_A)
    );
    expect(chipLookups).toHaveLength(1);
    expect(chipLookups[0]?.[0]).toHaveLength(2);
    const schemaOrder = requests.mock.invocationCallOrder[0] ?? 0;
    const lookupOrder =
      resolveDestinations.mock.invocationCallOrder.at(-1) ?? 0;
    expect(schemaOrder).toBeLessThan(lookupOrder);
  });

  it("does not show a chip-only destination answered for the previous token", async () => {
    const first = deferred<NotionDatabaseOption[]>();
    let lookups = 0;
    const { runtime } = testRuntime({
      forms,
      lastFormId: FORM_A,
      resolveDestinations: (pairs) => {
        if (onlyNoted(pairs)) {
          lookups += 1;
          if (lookups === 1) {
            return first.promise;
          }
        }
        return resolveNames(
          pairs.filter(({ dataSourceId }) => dataSourceId !== SOURCE_C)
        );
      },
    });
    await renderDirect(runtime);
    await replaceToken(runtime, "ntn_replaced_for_test");

    await act(async () => {
      first.complete(
        resolveNames([{ databaseId: DATABASE, dataSourceId: SOURCE_C }])
      );
      await flush(dom.window);
    });

    expect(rowNames()).not.toContain("メモ");
  });
});

describe("Notion destination chips: while switching", () => {
  it("keeps the previous form whole until the next one has loaded, and announces the loading outside the inert part", async () => {
    const gate = deferred<Result.Result<unknown, never>>();
    const stalled: { on: boolean } = { on: false };
    const { runtime } = testRuntime({
      forms: [FORM, SECOND_FORM, THIRD_FORM],
      lastFormId: FORM_A,
      resolveDestinations: resolveNames,
      respond: (request) => {
        if (request.action !== "notionGetDatabaseSchema") {
          return Result.succeed(PAGE);
        }
        return stalled.on
          ? gate.promise
          : Result.succeed(schema(request.dataSourceId));
      },
    });
    await renderDirect(runtime);
    expect(heading()).toBe("記事一覧");
    stalled.on = true;

    await chooseChip("別の保存先");

    const held = dom.window.document.querySelector(
      ".notion-clip-body[data-held]"
    );
    expect(held?.hasAttribute("inert")).toBe(true);
    expect(getInput("Title").value).toBe(INITIAL_TAB.title);
    expect(heading()).toBe("記事一覧");
    const status = dom.window.document.querySelector('[role="status"]');
    expect(status?.textContent).toBe("読み込み中");
    expect(held?.contains(status ?? null)).toBe(false);

    await act(async () => {
      gate.complete(Result.succeed(schema(SOURCE_B)));
      await flush(dom.window);
    });
    expect(
      dom.window.document.querySelector(".notion-clip-body[data-held]")
    ).toBeNull();
    expect(heading()).toBe("別の保存先");
    expect(getInput("Title").value).toBe(INITIAL_TAB.title);
  });
});

describe("Notion destination chips: surfaces without chips", () => {
  it("asks for the mapping schema of a shared destination once in the popup list, as without the chips", async () => {
    const { requests, runtime } = testRuntime({
      forms: STATUS_FORMS,
      respond: (request) =>
        request.action === "notionGetDatabaseSchema"
          ? Result.succeed(schema(request.dataSourceId, STATUS_COLUMNS))
          : Result.succeed(PAGE),
    });
    await render(runtime);

    expect(
      requests.mock.calls.filter(
        ([request]) => request.action === "notionGetDatabaseSchema"
      )
    ).toHaveLength(1);
  });
});

describe("Notion destination chips: final review fixes", () => {
  const NOTED_FORM: NotionForm = {
    ...THIRD_FORM,
    defaults: [
      ...FORM.defaults,
      { propertyId: "note", type: "rich_text", value: "メモ" },
    ],
  };
  const forms = [FORM, SECOND_FORM, NOTED_FORM];

  it("puts the save method inside the held part, and does not carry a choice made during the switch into the next form", async () => {
    const gate = deferred<Result.Result<unknown, never>>();
    const stalled: { on: boolean } = { on: false };
    const { requests, runtime } = testRuntime({
      forms: [FORM, SECOND_FORM],
      lastFormId: FORM_A,
      resolveDestinations: resolveNames,
      respond: (request) => {
        if (request.action !== "notionGetDatabaseSchema") {
          return Result.succeed(PAGE);
        }
        return stalled.on
          ? gate.promise
          : Result.succeed(schema(request.dataSourceId));
      },
    });
    await renderDirect(runtime);
    expect(selectedClipAction()).toBe("リンクのみ");
    stalled.on = true;

    await chooseChip("別の保存先");

    const body = clipActionGroup().closest(".notion-clip-body");
    expect(body?.hasAttribute("data-held")).toBe(true);
    expect(body?.hasAttribute("inert")).toBe(true);
    await chooseClipAction("Web ページ");
    expect(selectedClipAction()).toBe("リンクのみ");

    await act(async () => {
      gate.complete(Result.succeed(schema(SOURCE_B)));
      await flush(dom.window);
    });
    expect(heading()).toBe("別の保存先");
    expect(selectedClipAction()).toBe("リンクのみ");

    await clickSave();
    expect(pageCreates(requests)).toHaveLength(1);
    expect(pageCreates(requests)[0]).not.toHaveProperty("blocks");
  });

  it("asks for chip-only destinations in the background, and for the form to open in the foreground", async () => {
    const { lookups, runtime } = testRuntime({
      forms,
      lastFormId: FORM_A,
      resolveDestinations: resolveNames,
    });
    await renderDirect(runtime);

    expect(lookups).toHaveBeenCalledWith(true, [SOURCE_C]);
    const foreground = lookups.mock.calls
      .filter(([background]) => !background)
      .flatMap(([, sources]) => sources);
    expect(foreground).not.toContain(SOURCE_C);
  });

  it("reads the schema that tells chip-only forms of one destination apart in the background", async () => {
    const twin: NotionForm = {
      ...NOTED_FORM,
      defaults: [
        ...FORM.defaults,
        { propertyId: "note", type: "rich_text", value: "別の固定値" },
      ],
      id: FORM_D,
    };
    const { requests, runtime } = testRuntime({
      forms: [FORM, SECOND_FORM, NOTED_FORM, twin],
      lastFormId: FORM_A,
      resolveDestinations: resolveNames,
    });
    await renderDirect(runtime);

    const chipOnlySchemas = requests.mock.calls.flatMap(([request]) =>
      request.action === "notionGetDatabaseSchema" &&
      request.dataSourceId === SOURCE_C
        ? [request]
        : []
    );
    expect(chipOnlySchemas.length).toBeGreaterThan(0);
    expect(chipOnlySchemas.every(({ background }) => background === true)).toBe(
      true
    );
  });

  it("keeps the held form when another chip is pressed during a switch", async () => {
    const gate = deferred<Result.Result<unknown, never>>();
    const stalled: { on: boolean } = { on: false };
    const { runtime } = testRuntime({
      forms,
      lastFormId: FORM_A,
      resolveDestinations: resolveNames,
      respond: (request) => {
        if (request.action !== "notionGetDatabaseSchema") {
          return Result.succeed(PAGE);
        }
        return stalled.on
          ? gate.promise
          : Result.succeed(schema(request.dataSourceId));
      },
    });
    await renderDirect(runtime);
    stalled.on = true;

    await chooseChip("別の保存先");
    await chooseChip("メモ");

    expect(
      dom.window.document.querySelector(".notion-clip-body[data-held]")
    ).not.toBeNull();
    expect(getInput("Title").value).toBe(INITIAL_TAB.title);
    expect(heading()).toBe("記事一覧");

    await act(async () => {
      gate.complete(Result.succeed(schema(SOURCE_C)));
      await flush(dom.window);
    });
  });

  it("fills the chips with selectable forms before the limit, not with remembered ones that cannot be selected", async () => {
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

    expect(rowNames()).toEqual([
      "別の保存先",
      "記事一覧",
      "読書ログ",
      "その他",
    ]);
  });

  it("shows the heading instead of the chips when the open form's destination has no name", () => {
    const markup = renderToStaticMarkup(
      <NotionClipDestinationBlock
        chips={[SECOND_FORM]}
        comparisons={new Map()}
        destinationName="名称不明の保存先"
        details=""
        editDisabled={false}
        forms={[FORM, SECOND_FORM]}
        headingId="heading"
        headingRef={null}
        onEdit={ignore}
        onOther={ignore}
        onSelect={ignore}
        options={
          new Map([
            [
              `${DATABASE}/${SOURCE_B}`,
              ...resolveNames([
                { databaseId: DATABASE, dataSourceId: SOURCE_B },
              ]),
            ],
          ])
        }
        selectedId={FORM_A}
        toOptionsList={false}
        view={{ screen: "list" }}
      />
    );
    const document = new dom.window.DOMParser().parseFromString(
      markup,
      "text/html"
    );

    expect(document.querySelector(".notion-destination-chips")).toBeNull();
    const title = document.querySelector("#heading");
    expect(title?.textContent).toBe("名称不明の保存先");
    expect(title?.classList.contains("mbu-visually-hidden")).toBe(false);
  });
});
