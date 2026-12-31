import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vite-plus/test";
import { NotionDestinationIcon } from "@/popup/panes/notion/NotionDestinationIcon";
import type { NotionDestinationIcon as Icon } from "@/schemas/notion";

Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);

const FIRST = {
  type: "external",
  url: "https://cdn.example.com/a.png",
} as const;
const SECOND = {
  type: "external",
  url: "https://cdn.example.com/b.png",
} as const;

describe("NotionDestinationIcon", () => {
  let container: HTMLElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    act(() => root.unmount());
    container.remove();
  });

  function show(icon: Icon | undefined) {
    act(() => root.render(<NotionDestinationIcon icon={icon} />));
  }

  function frame(): HTMLElement | null {
    return container.querySelector<HTMLElement>(".notion-destination-icon");
  }

  function image(): HTMLImageElement | null {
    return container.querySelector("img");
  }

  function fire(type: "error" | "load") {
    const target = image();
    if (!target) {
      throw new Error("missing image");
    }
    act(() => {
      target.dispatchEvent(new Event(type));
    });
  }

  it("renders nothing without an icon", () => {
    show(undefined);

    expect(container.childElementCount).toBe(0);
  });

  it("draws an emoji as text without loading an image", () => {
    show({ emoji: "📌", type: "emoji" });

    expect(frame()?.textContent).toBe("📌");
    expect(frame()?.getAttribute("aria-hidden")).toBe("true");
    expect(image()).toBeNull();
  });

  it("reserves the frame at first render and loads the image without a referrer", () => {
    show(FIRST);

    expect(frame()?.getAttribute("aria-hidden")).toBe("true");
    expect(frame()?.getAttribute("data-state")).toBe("loading");
    expect(image()?.getAttribute("src")).toBe(FIRST.url);
    expect(image()?.getAttribute("referrerpolicy")).toBe("no-referrer");
    expect(image()?.getAttribute("alt")).toBe("");
    expect(image()?.getAttribute("loading")).toBe("lazy");
    expect(image()?.getAttribute("decoding")).toBe("async");
  });

  it("keeps the same frame element when the image loads", () => {
    show(FIRST);
    const before = frame();

    fire("load");

    expect(frame()).toBe(before);
    expect(frame()?.getAttribute("data-state")).toBe("loaded");
    expect(image()?.getAttribute("src")).toBe(FIRST.url);
  });

  it("keeps the same frame element and draws no image when loading fails", () => {
    show(FIRST);
    const before = frame();

    fire("error");

    expect(frame()).toBe(before);
    expect(frame()?.getAttribute("data-state")).toBe("failed");
    expect(frame()?.classList.contains("notion-destination-icon")).toBe(true);
    expect(image()).toBeNull();
  });

  it("starts over when the icon changes to another URL", () => {
    show(FIRST);
    fire("error");

    show(SECOND);

    expect(frame()?.getAttribute("data-state")).toBe("loading");
    expect(image()?.getAttribute("src")).toBe(SECOND.url);
  });

  function settleBefore(sizes: { height: number; width: number }) {
    vi.spyOn(HTMLImageElement.prototype, "complete", "get").mockReturnValue(
      true
    );
    vi.spyOn(HTMLImageElement.prototype, "currentSrc", "get").mockReturnValue(
      FIRST.url
    );
    vi.spyOn(HTMLImageElement.prototype, "naturalWidth", "get").mockReturnValue(
      sizes.width
    );
    vi.spyOn(
      HTMLImageElement.prototype,
      "naturalHeight",
      "get"
    ).mockReturnValue(sizes.height);
  }

  it("marks an image that finished loading before listening as failed when it has no size", () => {
    settleBefore({ height: 0, width: 0 });

    show(FIRST);

    expect(frame()?.getAttribute("data-state")).toBe("failed");
    expect(image()).toBeNull();
  });

  it.each([
    { height: 24, width: 24 },
    { height: 0, width: 24 },
    { height: 24, width: 0 },
  ])(
    "marks an image that finished loading before listening as loaded when it has a size ($width x $height)",
    (sizes) => {
      settleBefore(sizes);

      show(FIRST);

      expect(frame()?.getAttribute("data-state")).toBe("loaded");
    }
  );

  it("keeps waiting while the image is not complete", () => {
    vi.spyOn(HTMLImageElement.prototype, "complete", "get").mockReturnValue(
      false
    );
    vi.spyOn(HTMLImageElement.prototype, "currentSrc", "get").mockReturnValue(
      FIRST.url
    );

    show(FIRST);

    expect(frame()?.getAttribute("data-state")).toBe("loading");
  });

  it("keeps waiting when the image has no source to report yet", () => {
    vi.spyOn(HTMLImageElement.prototype, "complete", "get").mockReturnValue(
      true
    );
    vi.spyOn(HTMLImageElement.prototype, "currentSrc", "get").mockReturnValue(
      ""
    );

    show(FIRST);

    expect(frame()?.getAttribute("data-state")).toBe("loading");
  });

  it("still fails on a later error event after waiting", () => {
    vi.spyOn(HTMLImageElement.prototype, "complete", "get").mockReturnValue(
      false
    );
    vi.spyOn(HTMLImageElement.prototype, "currentSrc", "get").mockReturnValue(
      FIRST.url
    );

    show(FIRST);
    fire("error");

    expect(frame()?.getAttribute("data-state")).toBe("failed");
  });
});
