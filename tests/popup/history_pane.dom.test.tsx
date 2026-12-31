import { Result } from "@praha/byethrow";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { t } from "@/i18n";
import { HistoryPane } from "@/popup/panes/HistoryPane";
import type { PopupPaneBaseProps } from "@/popup/panes/types";
import type { PopupRuntime } from "@/popup/runtime";
import { flush } from "../helpers/async";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

function buildRuntime(text = "  copied text \n"): PopupRuntime {
  return {
    diagnoseFocusOverride: async () =>
      Result.succeed({
        hasFocus: true,
        hidden: false,
        markerPresent: false,
        visibilityState: "visible",
      }),
    getActiveTab: async () => Result.succeed(null),
    getActiveTabId: async () => Result.succeed(1),
    getSearchResultTabId: async () => Result.succeed(1),
    isExtensionPage: true,
    matchesFocusOverridePatterns: () => false,
    openOptionsPane: async () => Result.succeed(),
    openUrl: () => {},
    reloadTab: async () => Result.succeed(),
    sendMessageToBackground: async () => Result.succeed({}),
    sendMessageToTab: async () => Result.succeed({ available: false }),
    storageLocalGet: async () =>
      Result.succeed({
        actionHistory: [
          {
            actionTitle: "要約",
            createdAt: 1,
            id: "h1",
            text,
          },
        ],
      }),
    storageLocalRemove: async () => Result.succeed(),
    storageLocalSet: async () => Result.succeed(),
    storageSyncGet: async () => Result.succeed({}),
    storageSyncSet: async () => Result.succeed(),
  };
}

const mountedRoots: Root[] = [];

async function renderHistoryPane(
  props: PopupPaneBaseProps
): Promise<HTMLDivElement> {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  mountedRoots.push(root);
  await act(async () => {
    root.render(createElement(HistoryPane, props));
    await flush(setTimeout);
  });
  return container;
}

function stubClipboard(writeText: (text: string) => Promise<void>): void {
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText },
  });
}

async function clickButton(
  container: HTMLDivElement,
  label: string
): Promise<void> {
  const button = Array.from(container.querySelectorAll("button")).find(
    (candidate) => candidate.textContent === label
  );
  expect(button).toBeDefined();
  await act(async () => {
    button?.click();
    await flush(setTimeout);
  });
}

describe("HistoryPane", () => {
  afterEach(async () => {
    await act(async () => {
      for (const root of mountedRoots.splice(0)) {
        root.unmount();
      }
      await flush(setTimeout);
    });
    document.body.innerHTML = "";
    Reflect.deleteProperty(navigator, "clipboard");
  });

  it("全削除に失敗したら行を残し、再試行が成功したら一覧を空にする", async () => {
    const runtime = buildRuntime();
    vi.spyOn(runtime, "storageLocalSet").mockResolvedValueOnce(
      Result.fail("failed")
    );
    const notify = { error: vi.fn(), info: vi.fn(), success: vi.fn() };
    const container = await renderHistoryPane({ notify, runtime });

    await clickButton(container, "全削除");
    expect(container.textContent).toContain("copied text");
    expect(notify.error).toHaveBeenCalledWith("履歴の削除に失敗しました");
    expect(notify.success).not.toHaveBeenCalled();

    await clickButton(container, "全削除");
    expect(container.textContent).toContain("履歴がありません");
    expect(notify.success).toHaveBeenCalledWith("履歴を削除しました");
  });

  it("トリム済みの本文をコピーして成功を通知する", async () => {
    const writeText = vi.fn(async (_text: string) => {});
    stubClipboard(writeText);
    const props: PopupPaneBaseProps = {
      notify: { error: vi.fn(), info: vi.fn(), success: vi.fn() },
      runtime: buildRuntime(),
    };
    const container = await renderHistoryPane(props);

    await clickButton(container, "コピー");

    expect(writeText).toHaveBeenCalledWith("copied text");
    expect(props.notify.success).toHaveBeenCalledWith("コピーしました");
    expect(props.notify.error).not.toHaveBeenCalled();
  });

  it("書き込みが失敗したらコピー失敗を通知する", async () => {
    stubClipboard(() => Promise.reject(new Error("denied")));
    const props: PopupPaneBaseProps = {
      notify: { error: vi.fn(), info: vi.fn(), success: vi.fn() },
      runtime: buildRuntime(),
    };
    const container = await renderHistoryPane(props);

    await clickButton(container, "コピー");

    expect(props.notify.error).toHaveBeenCalledWith("コピーに失敗しました");
    expect(props.notify.success).not.toHaveBeenCalled();
  });

  it("copies the full history entry when only a preview is displayed", async () => {
    const text = `${"history ".repeat(100)}last words`;
    const writeText = vi.fn().mockResolvedValue(undefined);
    stubClipboard(writeText);
    const container = await renderHistoryPane({
      notify: { error: vi.fn(), info: vi.fn(), success: vi.fn() },
      runtime: buildRuntime(text),
    });

    expect(container.textContent).toContain("history ");
    expect(container.textContent).toContain("…");
    expect(container.textContent).not.toContain("last words");
    await clickButton(container, t("common.copy"));

    expect(writeText).toHaveBeenCalledExactlyOnceWith(text);
  });
});
