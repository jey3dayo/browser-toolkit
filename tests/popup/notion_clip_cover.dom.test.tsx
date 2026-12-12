import { Result } from "@praha/byethrow";
import { act } from "react";
import { describe, expect, it } from "vitest";
import type { NotionArticleMetadata } from "@/popup/notion_article";
import type { NotionForm } from "@/schemas/notion";
import { flush } from "../helpers/async";
import {
  CHOOSE_ARTICLES,
  changeButton,
  click,
  clickSave,
  coverThumb,
  deferred,
  dom,
  editCover,
  FORM,
  getInput,
  PAGE,
  pageCreates,
  registerNotionPaneFixture,
  render,
  SOURCE_A,
  schema,
  testRuntime,
} from "./notion_pane_fixture";

registerNotionPaneFixture();

const COVER = "https://cdn.example.com/cover.jpg";
const CLIP_FORM: NotionForm = { ...FORM, coverSource: "main-image" };

async function openClip(
  images: NotionArticleMetadata["images"] | "unavailable"
) {
  const clip = testRuntime({
    forms: [CLIP_FORM],
    readArticle: async () =>
      images === "unavailable"
        ? Result.fail({ kind: "unavailable" })
        : Result.succeed({ images }),
    respond: (request) =>
      request.action === "notionGetDatabaseSchema"
        ? Result.succeed(schema(SOURCE_A, []))
        : Result.succeed(PAGE),
  });
  await render(clip.runtime);
  await click(CHOOSE_ARTICLES);
  return clip;
}

function thumbImage(): HTMLImageElement | null {
  return coverThumb().querySelector("img");
}

function coverEditor() {
  return dom.window.document.querySelector(".notion-image-url-edit");
}

async function failImage() {
  const image = thumbImage();
  await act(async () => {
    image?.dispatchEvent(new dom.window.Event("error"));
    await flush(dom.window);
  });
}

async function loadImage() {
  const image = thumbImage();
  await act(async () => {
    image?.dispatchEvent(new dom.window.Event("load"));
    await flush(dom.window);
  });
}

function describedBy(element: HTMLElement): string {
  return (element.getAttribute("aria-describedby") ?? "")
    .split(" ")
    .map((id) => dom.window.document.getElementById(id)?.textContent ?? "")
    .join(" ")
    .trim();
}

function exposedChangeButtons(): HTMLElement[] {
  return [
    ...dom.window.document.querySelectorAll<HTMLElement>("button"),
  ].filter(
    (button) =>
      button.closest('[aria-hidden="true"]') === null &&
      (button.getAttribute("aria-label") ?? button.textContent?.trim()) ===
        "表紙を変更"
  );
}

describe("Notion clip cover field", () => {
  it("shows the page image as a thumbnail that sends no referrer", async () => {
    await openClip({ "main-image": COVER });
    const image = thumbImage();
    expect(image?.getAttribute("src")).toBe(COVER);
    expect(image?.getAttribute("referrerpolicy")).toBe("no-referrer");
    expect(image?.getAttribute("alt")).toBe("");
    expect(coverThumb().dataset.state).toBe("image");
    expect(coverEditor()).toBeNull();
    expect(changeButton().textContent).toBe("変更");
  });

  it("explains an empty cover in the title of a frame that says 表紙なし", async () => {
    await openClip({});
    expect(thumbImage()).toBeNull();
    expect(coverThumb().textContent).toBe("表紙なし");
    expect(coverThumb().title).toBe(
      "表紙なしで保存します。このページには表紙にできる画像がありません。"
    );
    expect(
      dom.window.document.querySelector(".hint")?.textContent ?? ""
    ).not.toContain("表紙なしで保存します");
    expect(changeButton().getAttribute("aria-describedby")).toBe(
      dom.window.document.querySelector(".mbu-visually-hidden[id$='-reason']")
        ?.id
    );
  });

  it("explains a page that could not be read in the title", async () => {
    await openClip("unavailable");
    expect(coverThumb().textContent).toBe("取得不可");
    expect(coverThumb().title).toBe(
      "表紙なしで保存します。元ページの情報を取得できませんでした。"
    );
  });

  it("shows 表示不可 instead of a broken image and keeps the URL", async () => {
    const clip = await openClip({ "main-image": COVER });
    await failImage();
    expect(thumbImage()).toBeNull();
    expect(coverThumb().textContent).toBe("表示不可");
    expect(coverThumb().title).toContain("読み込めませんでした");
    await clickSave();
    expect(pageCreates(clip.requests)).toMatchObject([{ coverUrl: COVER }]);
  });

  it.each([
    "http://cdn.example.com/cover.jpg",
    "https://192.0.2.1/cover.jpg",
    "https://localhost/cover.jpg",
    "javascript:alert(1)",
    "data:image/png;base64,AAAA",
  ])("does not request an image from %s", async (url) => {
    await openClip({ "main-image": COVER });
    await editCover(url);
    await click("完了（表紙）");
    expect(dom.window.document.querySelector("img")).toBeNull();
    expect(coverThumb().textContent).toBe("表示不可");
    expect(coverThumb().title).toContain("公開された https");
    await click("表紙を変更");
    await editCover("https://cdn.example.com/public.jpg");
    await click("完了（表紙）");
    expect(thumbImage()?.getAttribute("src")).toBe(
      "https://cdn.example.com/public.jpg"
    );
  });

  it("tries the same URL again after reopening the field", async () => {
    await openClip({ "main-image": COVER });
    await failImage();
    expect(thumbImage()).toBeNull();
    await click("表紙を変更");
    await click("完了（表紙）");
    expect(thumbImage()?.getAttribute("src")).toBe(COVER);
  });

  function stubFinishedImage(naturalWidth: number) {
    const { prototype } = dom.window.HTMLImageElement;
    Object.defineProperty(prototype, "complete", {
      configurable: true,
      get: () => true,
    });
    Object.defineProperty(prototype, "naturalWidth", {
      configurable: true,
      get: () => naturalWidth,
    });
  }

  it("treats an image that already finished loading without data as failed", async () => {
    stubFinishedImage(0);
    await openClip({ "main-image": COVER });
    expect(thumbImage()).toBeNull();
    expect(coverThumb().textContent).toBe("表示不可");
    expect(coverThumb().title).toContain("読み込めませんでした");
    expect(describedBy(changeButton())).toContain("読み込めませんでした");
  });

  it("treats an image that already finished loading with data as loaded without waiting for a load event", async () => {
    stubFinishedImage(640);
    await openClip({ "main-image": COVER });
    expect(thumbImage()?.hasAttribute("data-loaded")).toBe(true);
    expect(coverThumb().dataset.state).toBe("image");
    expect(describedBy(changeButton())).toBe("表紙の画像を表示しています。");
  });

  it("keeps the frame and the change button disabled while saving", async () => {
    const saving = deferred<unknown>();
    const clip = testRuntime({
      forms: [CLIP_FORM],
      readArticle: async () =>
        Result.succeed({ images: { "main-image": COVER } }),
      respond: (request) =>
        request.action === "notionGetDatabaseSchema"
          ? Result.succeed(schema(SOURCE_A, []))
          : saving.promise,
    });
    await render(clip.runtime);
    await click(CHOOSE_ARTICLES);
    await clickSave();
    expect(changeButton().hasAttribute("disabled")).toBe(true);
    expect(coverThumb().hasAttribute("disabled")).toBe(true);
    await act(async () => {
      coverThumb().click();
      await flush(dom.window);
    });
    expect(coverEditor()).toBeNull();
  });

  it.each([
    [
      "an image is shown",
      { "main-image": COVER },
      "表紙の画像を表示しています。",
    ],
    [
      "the page has no cover image",
      {},
      "表紙なしで保存します。このページには表紙にできる画像がありません。",
    ],
    [
      "the page could not be read",
      "unavailable" as const,
      "表紙なしで保存します。元ページの情報を取得できませんでした。",
    ],
  ])("announces the state once when %s", async (_state, images, expected) => {
    await openClip(images);
    if (thumbImage()) {
      await loadImage();
    }
    expect(coverThumb().getAttribute("aria-hidden")).toBe("true");
    expect(coverThumb().getAttribute("tabindex")).toBe("-1");
    const buttons = exposedChangeButtons();
    expect(buttons).toEqual([changeButton()]);
    expect(describedBy(changeButton())).toBe(expected);
  });

  it("says nothing about the cover image while it is still loading", async () => {
    await openClip({ "main-image": COVER });
    expect(thumbImage()).not.toBeNull();
    expect(changeButton().hasAttribute("aria-describedby")).toBe(false);
    await loadImage();
    expect(describedBy(changeButton())).toBe("表紙の画像を表示しています。");
  });

  function expectNotLoadedYet() {
    expect(thumbImage()).not.toBeNull();
    expect(thumbImage()?.hasAttribute("data-loaded")).toBe(false);
    expect(changeButton().hasAttribute("aria-describedby")).toBe(false);
  }

  async function expectLoadedAfterLoad() {
    await loadImage();
    expect(thumbImage()?.hasAttribute("data-loaded")).toBe(true);
    expect(describedBy(changeButton())).toBe("表紙の画像を表示しています。");
  }

  it("waits for the new image after reopening the field with the same URL", async () => {
    await openClip({ "main-image": COVER });
    await loadImage();
    await click("表紙を変更");
    await click("完了（表紙）");
    expectNotLoadedYet();
    await expectLoadedAfterLoad();
  });

  it("waits for the image again when the URL goes back to a loaded one", async () => {
    await openClip({ "main-image": COVER });
    await loadImage();
    await click("表紙を変更");
    await editCover("https://cdn.example.com/other.jpg");
    await click("完了（表紙）");
    expectNotLoadedYet();
    await click("表紙を変更");
    await editCover(COVER);
    await click("完了（表紙）");
    expectNotLoadedYet();
    await expectLoadedAfterLoad();
  });

  it("waits for the retried image after a failed load", async () => {
    await openClip({ "main-image": COVER });
    await failImage();
    await click("表紙を変更");
    await click("完了（表紙）");
    expectNotLoadedYet();
    await expectLoadedAfterLoad();
  });

  it("does not take focus when the frame is pressed and still opens the field on click", async () => {
    await openClip({ "main-image": COVER });
    const press = new dom.window.MouseEvent("mousedown", {
      bubbles: true,
      cancelable: true,
    });
    await act(async () => {
      coverThumb().dispatchEvent(press);
      await flush(dom.window);
    });
    expect(press.defaultPrevented).toBe(true);
    expect(dom.window.document.activeElement).not.toBe(coverThumb());
    await act(async () => {
      coverThumb().click();
      await flush(dom.window);
    });
    expect(getInput("表紙")).toBe(dom.window.document.activeElement);
  });

  it("keeps a single tab stop on the change button", async () => {
    await openClip({ "main-image": COVER });
    const stops = [
      ...dom.window.document.querySelectorAll<HTMLElement>(
        ".notion-image-url *"
      ),
    ].filter(
      (element) =>
        element.matches("button, input, a[href]") &&
        element.getAttribute("tabindex") !== "-1"
    );
    expect(stops).toEqual([changeButton()]);
  });

  it("announces a cover that cannot be shown through the change button only", async () => {
    await openClip({ "main-image": COVER });
    await editCover("http://cdn.example.com/cover.jpg");
    await click("完了（表紙）");
    expect(exposedChangeButtons()).toEqual([changeButton()]);
    expect(describedBy(changeButton())).toContain("公開された https");
    await failImage();
    await click("表紙を変更");
    await editCover(COVER);
    await click("完了（表紙）");
    await failImage();
    expect(exposedChangeButtons()).toEqual([changeButton()]);
    expect(describedBy(changeButton())).toContain("読み込めませんでした");
  });

  it("opens the URL field from the thumbnail frame", async () => {
    await openClip({ "main-image": COVER });
    await act(async () => {
      coverThumb().click();
      await flush(dom.window);
    });
    expect(getInput("表紙")).toBe(dom.window.document.activeElement);
  });

  it("opens the URL field with focus and returns to the thumbnail on 完了", async () => {
    await openClip({ "main-image": COVER });
    await click("表紙を変更");
    expect(coverEditor()).not.toBeNull();
    expect(getInput("表紙")).toBe(dom.window.document.activeElement);
    await editCover("https://cdn.example.com/next.jpg");
    await click("完了（表紙）");
    expect(coverEditor()).toBeNull();
    expect(thumbImage()?.getAttribute("src")).toBe(
      "https://cdn.example.com/next.jpg"
    );
    expect(changeButton()).toBe(dom.window.document.activeElement);
  });

  it("closes the URL field on Escape and keeps what was typed", async () => {
    await openClip({ "main-image": COVER });
    await click("表紙を変更");
    await editCover("https://cdn.example.com/typed.jpg");
    await act(async () => {
      getInput("表紙").dispatchEvent(
        new dom.window.KeyboardEvent("keydown", {
          bubbles: true,
          cancelable: true,
          key: "Escape",
        })
      );
      await flush(dom.window);
    });
    expect(coverEditor()).toBeNull();
    expect(changeButton()).toBe(dom.window.document.activeElement);
    expect(thumbImage()?.getAttribute("src")).toBe(
      "https://cdn.example.com/typed.jpg"
    );
  });

  it("shows the thumbnail again for a new URL after a failed one", async () => {
    await openClip({ "main-image": COVER });
    await failImage();
    await editCover("https://cdn.example.com/other.jpg");
    await click("完了（表紙）");
    expect(thumbImage()?.getAttribute("src")).toBe(
      "https://cdn.example.com/other.jpg"
    );
  });

  it("reopens an invalid cover on save and keeps its error when closed again", async () => {
    const clip = await openClip({});
    await editCover("https://192.0.2.1/cover.jpg");
    await click("完了（表紙）");
    await clickSave();
    expect(pageCreates(clip.requests)).toHaveLength(0);
    expect(dom.window.document.activeElement).toBe(getInput("表紙"));
    await click("完了（表紙）");
    expect(dom.window.document.body.textContent).toContain(
      "公開 HTTPS の画像 URL を入力してください。"
    );
    expect(changeButton().getAttribute("aria-describedby")).toContain("-error");
  });
});
