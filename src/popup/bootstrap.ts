import { Result } from "@praha/byethrow";
import { createElement } from "react";
import { createRoot } from "react-dom/client";
import { PopupApp, type PopupAppProps } from "@/popup/App";
import { takeCopyTitleLinkRecovery } from "@/popup/copy-title-link-failure";
import { replaceHashSafely } from "@/popup/hash";
import { takeNotionClipLaunch } from "@/popup/notion_clip_launch";
import {
  NOTION_CLIP_INTENT_HASH,
  type PaneSurface,
  parsePaneHash,
} from "@/popup/panes";
import { createPopupRuntime } from "@/popup/runtime";
import { ensurePopupUiBaseStyles } from "@/ui/styles";
import { applyTheme, isTheme } from "@/ui/theme";

type SurfaceTestHooks = {
  unmount?: () => void;
};

async function initTheme(): Promise<void> {
  const runtime = createPopupRuntime();
  const result = await runtime.storageLocalGet(["theme"]);
  if (Result.isFailure(result)) {
    applyTheme("auto", document);
    return;
  }
  const { theme } = result.value;
  applyTheme(isTheme(theme) ? theme : "auto", document);
}

async function resolveLaunchProps(
  surface: PaneSurface
): Promise<PopupAppProps> {
  if (surface !== "popup" || window.location.protocol !== "chrome-extension:") {
    return { surface };
  }
  const launch = await takeNotionClipLaunch();
  if (Result.isFailure(launch)) {
    console.error("Failed to read the Notion clip launch", launch.error);
  } else if (launch.value !== null) {
    return { clipTabId: launch.value, surface };
  }

  const { paneId } = parsePaneHash(window.location.hash);
  if (paneId && paneId !== "pane-create-link") {
    return { surface };
  }

  const copyTitleLinkRecovery = await takeCopyTitleLinkRecovery(
    createPopupRuntime()
  );
  return { copyTitleLinkRecovery, surface };
}

function applySurfaceBodyClass(surface: PaneSurface): void {
  if (surface === "options") {
    document.body.classList.add("is-options");
    return;
  }
  if (window.location.protocol === "chrome-extension:") {
    document.body.classList.add("is-extension");
  }
}

// Base UI の ResizeObserver 再入で出る無害な警告だけを抑制する。
// 他も消すとコンソールが空に見え、実際の不具合の手がかりを失う。
const BENIGN_RESIZE_OBSERVER_MESSAGES = [
  "ResizeObserver loop completed with undelivered notifications",
  "ResizeObserver loop limit exceeded",
] as const;

function isBenignResizeObserverError(message: string): boolean {
  return BENIGN_RESIZE_OBSERVER_MESSAGES.some((benign) =>
    message.includes(benign)
  );
}

export function bootstrapSurface(surface: PaneSurface): void {
  const testHooks = (
    globalThis as unknown as { __MBU_TEST_HOOKS__?: SurfaceTestHooks }
  ).__MBU_TEST_HOOKS__;

  let root: ReturnType<typeof createRoot> | null = null;
  let started = false;
  let unmounted = false;

  const start = (): void => {
    if (started) {
      return;
    }
    started = true;

    window.addEventListener("error", (event) => {
      if (isBenignResizeObserverError(event.message)) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    });

    ensurePopupUiBaseStyles(document);
    applyTheme("auto", document);
    initTheme().catch((error: unknown) => {
      console.error("Failed to initialize theme", error);
    });

    applySurfaceBodyClass(surface);

    const rootEl = document.getElementById("root");
    if (!rootEl) {
      throw new Error("Missing #root element in the surface document");
    }

    resolveLaunchProps(surface)
      .then((props) => {
        if (unmounted) {
          return;
        }
        if (typeof props.clipTabId === "number") {
          replaceHashSafely(window, NOTION_CLIP_INTENT_HASH);
        }
        root = createRoot(rootEl);
        root.render(createElement(PopupApp, props));
      })
      .catch((error: unknown) => {
        console.error("Failed to render the surface", error);
      });
  };

  const unmount = (): void => {
    unmounted = true;
    if (!started) {
      document.removeEventListener("DOMContentLoaded", start);
      return;
    }
    root?.unmount();
    root = null;
  };

  if (testHooks) {
    testHooks.unmount = unmount;
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start);
  } else {
    start();
  }
}
