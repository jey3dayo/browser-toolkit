import { JSDOM } from "jsdom";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { ensurePopupUiBaseStyles, ensureShadowUiBaseStyles } from "@/ui/styles";

describe("UI base styles", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    for (const id of [
      "mbu-ui-token-primitives",
      "mbu-ui-token-semantic",
      "mbu-style-base",
      "mbu-style-layout",
      "mbu-style-utilities",
      "mbu-ui-base-styles",
    ]) {
      document.getElementById(id)?.remove();
    }
  });

  it("injects popup base styles once", () => {
    ensurePopupUiBaseStyles(document);
    expect(document.getElementById("mbu-ui-base-styles")).not.toBeNull();
    expect(document.getElementById("mbu-style-base")).not.toBeNull();
    expect(document.getElementById("mbu-style-layout")).not.toBeNull();
    expect(document.getElementById("mbu-style-utilities")).not.toBeNull();

    const before = document.querySelectorAll("#mbu-ui-base-styles").length;
    ensurePopupUiBaseStyles(document);
    const after = document.querySelectorAll("#mbu-ui-base-styles").length;
    expect(after).toBe(before);
  });

  it("injects shadow-root base styles once", () => {
    const host = document.createElement("div");
    const shadow = host.attachShadow({ mode: "open" });

    ensureShadowUiBaseStyles(shadow);
    expect(shadow.querySelector("#mbu-ui-base-styles")).not.toBeNull();

    const before = shadow.querySelectorAll("#mbu-ui-base-styles").length;
    ensureShadowUiBaseStyles(shadow);
    const after = shadow.querySelectorAll("#mbu-ui-base-styles").length;
    expect(after).toBe(before);
  });

  it("uses chrome.runtime.getURL for href resolution when available", () => {
    vi.stubGlobal("chrome", {
      runtime: {
        getURL: (input: string) => `chrome-extension://test/${input}`,
      },
    });

    ensurePopupUiBaseStyles(document);

    expect(
      document.getElementById("mbu-ui-token-primitives")?.getAttribute("href")
    ).toBe("chrome-extension://test/src/styles/tokens/primitives.css");
    expect(
      document.getElementById("mbu-ui-token-semantic")?.getAttribute("href")
    ).toBe("chrome-extension://test/src/styles/tokens/semantic.css");
    expect(
      document.getElementById("mbu-ui-base-styles")?.getAttribute("href")
    ).toBe("chrome-extension://test/src/styles/tokens/components.css");
  });

  it("redirects existing stylesheet links to packaged assets on an extension page", () => {
    const dom = new JSDOM("", { url: "chrome-extension://test/popup.html" });
    const doc = dom.window.document;
    vi.stubGlobal("HTMLLinkElement", dom.window.HTMLLinkElement);
    let assetsBase = "chrome-extension://test/";
    vi.stubGlobal("chrome", {
      runtime: { getURL: (path: string) => new URL(path, assetsBase).href },
    });

    try {
      ensurePopupUiBaseStyles(doc);
      const links = [...doc.querySelectorAll('link[rel="stylesheet"]')];
      expect(links.length).toBeGreaterThan(0);
      for (const link of links) {
        expect(
          link
            .getAttribute("href")
            ?.startsWith("chrome-extension://test/dist/styles/")
        ).toBe(true);
      }

      const oldUrls = links.map((link) => link.getAttribute("href"));
      assetsBase = "chrome-extension://replacement/";
      ensurePopupUiBaseStyles(doc);

      expect([...doc.querySelectorAll('link[rel="stylesheet"]')]).toEqual(
        links
      );
      expect(links.map((link) => link.getAttribute("href"))).toEqual(
        oldUrls.map((url) =>
          url?.replace("chrome-extension://test/", assetsBase)
        )
      );
    } finally {
      dom.window.close();
    }
  });
});
