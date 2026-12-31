import { JSDOM } from "jsdom";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vite-plus/test";

describe("focus override runtime", () => {
  let dom: JSDOM;

  beforeEach(() => {
    dom = new JSDOM();
    Object.assign(dom.window, { __MBU_FOCUS_OVERRIDE_APPLIED__: false });
    vi.stubGlobal("window", dom.window);
    vi.stubGlobal("document", dom.window.document);
  });

  afterEach(() => {
    dom.window.close();
    vi.unstubAllGlobals();
  });

  it("keeps the document visible and blocks focus-related listeners", async () => {
    const existingVisibilityListener = vi.fn();
    const newVisibilityListener = vi.fn();
    const existingBlurListener = vi.fn();
    const newBlurListener = vi.fn();

    document.addEventListener("visibilitychange", existingVisibilityListener);
    window.addEventListener("blur", existingBlurListener);

    const { applyAlwaysFocusedOverrides } = await import(
      "@/focus-override/runtime"
    );
    applyAlwaysFocusedOverrides(window, document);

    document.addEventListener("visibilitychange", newVisibilityListener);
    window.addEventListener("blur", newBlurListener);

    document.dispatchEvent(new dom.window.Event("visibilitychange"));
    window.dispatchEvent(new dom.window.Event("blur"));

    expect(document.visibilityState).toBe("visible");
    expect(document.hidden).toBe(false);
    expect(document.hasFocus()).toBe(true);
    expect(
      document.documentElement?.getAttribute("data-mbu-focus-override-applied")
    ).toBe("true");
    expect(existingVisibilityListener).not.toHaveBeenCalled();
    expect(newVisibilityListener).not.toHaveBeenCalled();
    expect(existingBlurListener).not.toHaveBeenCalled();
    expect(newBlurListener).not.toHaveBeenCalled();
  });

  it("is idempotent when applied multiple times", async () => {
    const { applyAlwaysFocusedOverrides } = await import(
      "@/focus-override/runtime"
    );

    const originalAddListener = window.addEventListener;
    applyAlwaysFocusedOverrides(window, document);
    const wrappedAddListener = window.addEventListener;
    expect(wrappedAddListener).not.toBe(originalAddListener);

    applyAlwaysFocusedOverrides(window, document);
    expect(window.addEventListener).toBe(wrappedAddListener);

    expect(document.visibilityState).toBe("visible");
    expect(document.hidden).toBe(false);
    expect(document.hasFocus()).toBe(true);
    expect(
      document.documentElement?.getAttribute("data-mbu-focus-override-applied")
    ).toBe("true");
  });

  it("suppresses focus handler properties while allowing ordinary clicks", async () => {
    const { applyAlwaysFocusedOverrides } = await import(
      "@/focus-override/runtime"
    );
    applyAlwaysFocusedOverrides(window, document);
    const focusHandler = vi.fn();
    const clickHandler = vi.fn();
    window.onblur = focusHandler;
    window.onfocus = focusHandler;
    document.onvisibilitychange = focusHandler;
    document.addEventListener("click", clickHandler);

    window.dispatchEvent(new dom.window.Event("blur"));
    window.dispatchEvent(new dom.window.Event("focus"));
    document.dispatchEvent(new dom.window.Event("visibilitychange"));
    document.dispatchEvent(new dom.window.Event("click"));

    expect(window.onblur).toBeNull();
    expect(window.onfocus).toBeNull();
    expect(document.onvisibilitychange).toBeNull();
    expect(focusHandler).not.toHaveBeenCalled();
    expect(clickHandler).toHaveBeenCalledOnce();
  });
});
