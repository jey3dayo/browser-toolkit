import { vi } from "vite-plus/test";
import { resetNotionRequestState } from "@/background/notion_http";

export function stubSessionStorage(): Map<string, unknown> {
  const values = new Map<string, unknown>();
  vi.stubGlobal("chrome", {
    storage: {
      session: {
        get: (key: string) =>
          Promise.resolve(values.has(key) ? { [key]: values.get(key) } : {}),
        set: (items: Record<string, unknown>) => {
          for (const [key, value] of Object.entries(items)) {
            values.set(key, value);
          }
          return Promise.resolve();
        },
      },
    },
  });
  return values;
}

export function startNotionRequestClock(): void {
  resetNotionRequestState();
  vi.stubGlobal("__MBU_IS_VITEST__", true);
  vi.useFakeTimers();
  vi.setTimerTickMode("nextTimerAsync");
}
