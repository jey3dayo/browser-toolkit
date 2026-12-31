import type { JSDOM } from "jsdom";
import { act } from "react";
import { createRoot } from "react-dom/client";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vite-plus/test";
import { t } from "@/i18n";
import { ActionTargetAccordion } from "@/popup/panes/actions/ActionTargetAccordion";
import { createPopupDom } from "../helpers/popupDom";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

describe("ActionTargetAccordion", () => {
  let dom: JSDOM;

  beforeEach(() => {
    dom = createPopupDom();
    vi.stubGlobal("window", dom.window);
    vi.stubGlobal("document", dom.window.document);
    vi.stubGlobal("navigator", dom.window.navigator);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("renders the accordion when whitespace-only text becomes non-empty", () => {
    const rootEl = dom.window.document.getElementById("root");
    if (!rootEl) {
      throw new Error("missing #root");
    }
    const root = createRoot(rootEl);

    act(() => {
      root.render(
        <ActionTargetAccordion
          sourceLabel="selection"
          target={{ source: "selection", text: "   " }}
        />
      );
    });
    expect(rootEl.querySelector("textarea")).toBeNull();

    act(() => {
      root.render(
        <ActionTargetAccordion
          sourceLabel="selection"
          target={{ source: "selection", text: "hello" }}
        />
      );
    });
    expect(rootEl.querySelector("textarea")?.value).toBe("hello");

    act(() => {
      root.unmount();
    });
  });

  it("bounds a long preview and labels the copied preview after copying", async () => {
    vi.useFakeTimers();
    const rootEl = document.getElementById("root");
    if (!rootEl) {
      throw new Error("missing #root");
    }
    const root = createRoot(rootEl);
    const text = `${"snippet ".repeat(1000)}hidden tail`;
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText } });
    try {
      act(() =>
        root.render(
          <ActionTargetAccordion
            sourceLabel="selection"
            target={{ source: "selection", text }}
          />
        )
      );
      const preview = rootEl.querySelector("textarea")?.value ?? "";
      expect(preview.startsWith("snippet ")).toBe(true);
      expect(preview).not.toContain("hidden tail");
      expect(preview).toContain(t("actions.target.omitted"));
      expect(rootEl.textContent).toContain(t("actions.target.truncated"));

      const copyButton = [...rootEl.querySelectorAll("button")].find(
        (button) =>
          button.getAttribute("aria-label") ===
          t("actions.target.copyTextAriaLabel")
      );
      if (!copyButton) {
        throw new Error("missing copy button");
      }
      await act(async () => copyButton.click());

      expect(writeText).toHaveBeenCalledExactlyOnceWith(preview);
      expect(copyButton.getAttribute("aria-label")).toBe(
        t("actions.target.copiedAriaLabel")
      );
      await act(async () => {
        await vi.runOnlyPendingTimersAsync();
      });
      expect(copyButton.getAttribute("aria-label")).toBe(
        t("actions.target.copyTextAriaLabel")
      );
    } finally {
      act(() => root.unmount());
      vi.useRealTimers();
    }
  });
});
