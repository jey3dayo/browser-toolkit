import { Result } from "@praha/byethrow";
import type { JSDOM } from "jsdom";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { safeParse } from "valibot";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PopupApp } from "@/popup/App";
import { NotionRequestSchema } from "@/schemas/notion";
import { flush } from "../helpers/async";
import { inputValue } from "../helpers/forms";
import {
  createPopupChromeStub,
  type PopupChromeStub,
} from "../helpers/popupChromeStub";
import { createPopupDom } from "../helpers/popupDom";

(
  globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

describe("options surface token focus", () => {
  let dom: JSDOM;
  let chromeStub: PopupChromeStub;

  const mountDom = (url: string): void => {
    dom = createPopupDom(url);
    chromeStub = createPopupChromeStub();
    vi.stubGlobal("window", dom.window);
    vi.stubGlobal("document", dom.window.document);
    vi.stubGlobal("navigator", dom.window.navigator);
    vi.stubGlobal("chrome", chromeStub);
  };

  const renderOptions = async (): Promise<ReturnType<typeof createRoot>> => {
    const rootEl = dom.window.document.getElementById("root");
    if (!rootEl) {
      throw new Error("missing #root");
    }
    const root = createRoot(rootEl);
    await act(async () => {
      root.render(<PopupApp surface="options" />);
      await flush(dom.window);
    });
    await act(async () => {
      await flush(dom.window);
    });
    return root;
  };

  beforeEach(() => {
    vi.resetModules();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("focuses the token input when the hash requests it", async () => {
    mountDom("chrome-extension://test/options.html#pane-settings?focus=token");
    const root = await renderOptions();

    const tokenInput = dom.window.document.querySelector<HTMLInputElement>(
      '[data-testid="ai-token"]'
    );
    expect(tokenInput).not.toBeNull();
    expect(dom.window.document.activeElement).toBe(tokenInput);

    act(() => {
      root.unmount();
    });
  });

  it.each([
    { focus: "notion-token", selector: '[data-testid="notion-token"]' },
    { focus: "notion-forms", selector: '[data-testid="notion-forms"]' },
  ])(
    "focuses $focus directly from the initial hash",
    async ({ focus, selector }) => {
      mountDom(
        `chrome-extension://test/options.html#pane-settings?focus=${focus}`
      );
      const root = await renderOptions();
      expect(dom.window.document.activeElement).toBe(
        dom.window.document.querySelector(
          `[data-pane="pane-notion"] ${selector}`
        )
      );
      act(() => {
        root.unmount();
      });
    }
  );

  it.each([
    { focus: "notion-token", selector: '[data-testid="notion-token"]' },
    { focus: "notion-forms", selector: '[data-testid="notion-forms"]' },
  ])(
    "moves focus for the old $focus hash after the pane is rendered",
    async ({ focus, selector }) => {
      mountDom(
        "chrome-extension://test/options.html#pane-settings?focus=token"
      );
      const root = await renderOptions();
      await act(async () => {
        dom.window.location.hash = `#pane-settings?focus=${focus}`;
        await flush(dom.window);
      });
      expect(dom.window.document.activeElement).toBe(
        dom.window.document.querySelector(
          `[data-pane="pane-notion"] ${selector}`
        )
      );
      act(() => {
        root.unmount();
      });
    }
  );

  it("focuses the new-form heading and protects edits when leaving the pane", async () => {
    mountDom(
      "chrome-extension://test/options.html#pane-notion?focus=notion-new-form"
    );
    chromeStub.storage.local.get.mockImplementation((_keys, callback) => {
      callback({ notionApiToken: "ntn_example_for_test" });
    });
    const destination = {
      databaseId: "295ea6a4-eaa8-4aac-836e-70f58b27a4a4",
      dataSourceId: "7a0f31ae-5cca-42d9-9ef5-0235c21b9508",
      label: "記事一覧",
    };
    chromeStub.runtime.sendMessage.mockImplementation((message, respond) => {
      const parsed = safeParse(NotionRequestSchema, message);
      switch (parsed.success ? parsed.output.action : null) {
        case "notionReadForms":
          respond(Result.succeed([]));
          break;
        case "notionListDatabases":
          respond(
            Result.succeed({ incomplete: false, options: [destination] })
          );
          break;
        case "notionResolveDestinations":
          respond(
            Result.succeed([{ ...destination, connectionId: "a".repeat(64) }])
          );
          break;
        case "notionGetDatabaseSchema":
          respond(
            Result.succeed({
              ...destination,
              properties: [{ id: "title", name: "Title", type: "title" }],
            })
          );
          break;
        default:
          respond({ ok: true });
      }
    });
    const root = await renderOptions();
    const pane = dom.window.document.querySelector('[data-pane="pane-notion"]');
    const heading = pane?.querySelector("h2");
    expect(heading?.textContent).toBe("新規フォーム");
    expect(dom.window.document.activeElement).toBe(heading);

    const picker = [...(pane?.querySelectorAll("button") ?? [])].find(
      (button) => button.textContent === "既存 DB を接続"
    );
    expect(picker).toBeDefined();
    await act(async () => {
      picker?.click();
      await flush(dom.window);
    });
    const candidate = pane?.querySelector<HTMLElement>('[role="option"]');
    expect(candidate?.textContent).toBe("記事一覧");
    await act(async () => {
      candidate?.click();
      await flush(dom.window);
    });
    await act(async () => {
      pane
        ?.querySelector<HTMLButtonElement>('[aria-label="「Title」の値の編集"]')
        ?.click();
      await flush(dom.window);
    });
    await act(async () => {
      [...(pane?.querySelectorAll<HTMLButtonElement>("button") ?? [])]
        .find((button) => button.textContent === "取得できないときの値を設定")
        ?.click();
      await flush(dom.window);
    });
    const title = [
      ...(pane?.querySelectorAll<HTMLLabelElement>("label") ?? []),
    ].find(
      (label) => label.textContent === "取得できない場合のタイトル"
    )?.control;
    if (!(title instanceof dom.window.HTMLInputElement)) {
      throw new Error("Missing title fallback field");
    }
    const settingsTab = dom.window.document.querySelector<HTMLButtonElement>(
      '[role="tab"][data-value="pane-settings"]'
    );
    expect(settingsTab).not.toBeNull();
    await act(async () => {
      title.focus();
      inputValue(dom.window, title, "編集中");
      await flush(dom.window);
    });
    await act(async () => {
      dom.window.location.hash = "#pane-actions?focus=token";
      dom.window.dispatchEvent(new dom.window.HashChangeEvent("hashchange"));
      await flush(dom.window);
    });
    let dialog = dom.window.document.querySelector('[role="dialog"]');
    expect(dialog?.textContent).toContain("操作を取り消す");
    const keepEditing = dialog?.querySelector("button");
    expect(keepEditing?.textContent).toBe("操作を取り消す");
    await act(async () => {
      keepEditing?.click();
      await flush(dom.window);
    });
    expect(dom.window.location.hash).toBe("#pane-notion");
    expect(title.value).toBe("編集中");
    expect(dom.window.document.activeElement).toBe(title);
    await act(async () => {
      settingsTab?.click();
      await flush(dom.window);
    });
    dialog = dom.window.document.querySelector('[role="dialog"]');
    const discard = dialog?.querySelector("button:last-child");
    expect(discard?.textContent).toBe("入力を破棄して続ける");
    await act(async () => {
      discard?.click();
      await flush(dom.window);
    });
    expect(dom.window.location.hash).toBe("#pane-settings");
    act(() => root.unmount());
  });

  it("leaves focus alone without the focus parameter", async () => {
    mountDom("chrome-extension://test/options.html#pane-settings");
    const root = await renderOptions();

    const tokenInput = dom.window.document.querySelector<HTMLInputElement>(
      '[data-testid="ai-token"]'
    );
    expect(tokenInput).not.toBeNull();
    expect(dom.window.document.activeElement).not.toBe(tokenInput);

    act(() => {
      root.unmount();
    });
  });
});
