import type { JSDOM } from "jsdom";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { PopupRuntime } from "@/popup/runtime";
import { flush } from "./async";
import {
  createNotifierStub,
  createPopupRuntimeStub,
  type PopupSyncStorageStub,
} from "./popupSyncStorageStub";

type PopupStateProbeProps<T> = {
  notify: ReturnType<typeof createNotifierStub>;
  output: { current: T | null };
  runtime: PopupRuntime;
};

export function createPopupStateHookMount<T>(
  Probe: (props: PopupStateProbeProps<T>) => null
) {
  return async function mountHook(params: {
    dom: JSDOM;
    notify?: PopupStateProbeProps<T>["notify"];
    storageStub: PopupSyncStorageStub;
    storageSyncSet?: PopupSyncStorageStub["set"];
  }): Promise<{ output: PopupStateProbeProps<T>["output"]; root: Root }> {
    const container = params.dom.window.document.createElement("div");
    params.dom.window.document.body.append(container);
    const root = createRoot(container);
    const runtime = createPopupRuntimeStub({
      storageSyncGet: params.storageStub.get,
      storageSyncSet: params.storageSyncSet ?? params.storageStub.set,
    });
    const output: PopupStateProbeProps<T>["output"] = { current: null };
    await act(async () => {
      root.render(
        createElement(Probe, {
          notify: params.notify ?? createNotifierStub(),
          output,
          runtime,
        })
      );
      await flush(params.dom.window);
    });
    return { output, root };
  };
}
