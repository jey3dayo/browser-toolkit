import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { createChromeStub } from "../helpers/chromeStub";

const ALARM_NAME = "keep-alive";

async function startWorker(debugMode?: boolean, legacyAlarm = false) {
  const chrome = createChromeStub();
  const storage: Record<string, unknown> = { debugMode };
  const alarms = new Map(
    legacyAlarm ? [[ALARM_NAME, { periodInMinutes: 1 }]] : []
  );
  const getAlarm = async (name: string) => alarms.get(name);
  const onAlarm =
    vi.fn<(listener: (alarm: chrome.alarms.Alarm) => void) => void>();
  chrome.storage.local.get.mockImplementation(
    (
      keys: string | string[],
      callback?: (items: Record<string, unknown>) => void
    ) => {
      const items = Object.fromEntries(
        [keys].flat().map((key) => [key, storage[key]])
      );
      if (callback) {
        callback(items);
        return;
      }
      return Promise.resolve(items);
    }
  );
  chrome.storage.local.set.mockImplementation(
    (items: Record<string, unknown>, callback: () => void) => {
      Object.assign(storage, items);
      callback();
    }
  );
  vi.stubGlobal("chrome", {
    ...chrome,
    alarms: {
      clear: async (name: string) => alarms.delete(name),
      create: (name: string, info: { periodInMinutes: number }) => {
        alarms.set(name, info);
        return Promise.resolve();
      },
      get: getAlarm,
      onAlarm: { addListener: onAlarm },
    },
  });
  const registry = await import("@/background/context_menu_registry");
  const recoverySpy = vi.spyOn(registry, "scheduleContextMenuRecovery");
  await import("@/background");
  await recoverySpy.mock.results[0]?.value;

  return {
    fireAlarm: () =>
      onAlarm.mock.calls[0]?.[0]({
        name: ALARM_NAME,
        persistAcrossSessions: true,
        scheduledTime: Date.now(),
      }),
    getAlarm,
    getLogs: () => storage.debugLogs,
    setDebugMode: (enabled: boolean) => {
      const oldValue = storage.debugMode;
      storage.debugMode = enabled;
      for (const [listener] of chrome.storage.onChanged.addListener.mock
        .calls) {
        listener({ debugMode: { newValue: enabled, oldValue } }, "local");
      }
    },
  };
}

describe("background heartbeat alarm", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it("clears the previous version's alarm when debug mode was never enabled", async () => {
    const worker = await startWorker(undefined, true);

    await vi.waitFor(async () => {
      await expect(worker.getAlarm(ALARM_NAME)).resolves.toBeUndefined();
    });
  });

  it("registers a one-minute heartbeat on startup when debug mode is enabled", async () => {
    const worker = await startWorker(true);

    await vi.waitFor(async () => {
      await expect(worker.getAlarm(ALARM_NAME)).resolves.toEqual({
        periodInMinutes: 1,
      });
    });
    worker.fireAlarm();

    await vi.waitFor(() => {
      expect(worker.getLogs()).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            context: "background",
            message: "Service Worker keep-alive ping",
          }),
        ])
      );
    });
  });

  it("updates the scheduled alarm when the user enables and disables debug mode", async () => {
    const worker = await startWorker(false);
    await expect(worker.getAlarm(ALARM_NAME)).resolves.toBeUndefined();

    worker.setDebugMode(true);
    await vi.waitFor(async () => {
      await expect(worker.getAlarm(ALARM_NAME)).resolves.toBeDefined();
    });

    worker.setDebugMode(false);
    await vi.waitFor(async () => {
      await expect(worker.getAlarm(ALARM_NAME)).resolves.toBeUndefined();
    });
  });
});
