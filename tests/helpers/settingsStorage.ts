import { vi } from "vite-plus/test";
import { createChromeStub } from "./chromeStub";

type AreaName = "local" | "sync";

export type StorageCall = {
  area: AreaName;
  keys: string[];
  op: "get" | "remove" | "set";
};

export function installSettingsStorage() {
  const areas: Record<AreaName, Map<string, unknown>> = {
    local: new Map(),
    sync: new Map(),
  };
  const writes: StorageCall[] = [];
  const control = {
    shouldFail: (_call: StorageCall): boolean => false,
  };
  const stub = createChromeStub();
  const runtime = Object.assign(stub.runtime, {
    getURL: (path: string) => path,
  });

  const run = (call: StorageCall, apply: () => void, done: () => void) => {
    if (control.shouldFail(call)) {
      runtime.lastError = { message: `${call.area}.${call.op} failed` };
      done();
      runtime.lastError = null;
      return;
    }
    if (call.op !== "get") {
      writes.push(call);
    }
    apply();
    done();
  };

  for (const area of ["local", "sync"] as const) {
    const values = areas[area];
    stub.storage[area].get.mockImplementation(
      (keys: string[], callback: (items: unknown) => void) => {
        const items: Record<string, unknown> = {};
        run(
          { area, keys, op: "get" },
          () => {
            for (const key of keys) {
              if (values.has(key)) {
                items[key] = structuredClone(values.get(key));
              }
            }
          },
          () => callback(items)
        );
      }
    );
    stub.storage[area].set.mockImplementation(
      (items: Record<string, unknown>, callback?: () => void) => {
        run(
          { area, keys: Object.keys(items), op: "set" },
          () => {
            for (const [key, value] of Object.entries(items)) {
              values.set(key, structuredClone(value));
            }
          },
          () => callback?.()
        );
      }
    );
    stub.storage[area].remove.mockImplementation(
      (keys: string | string[], callback?: () => void) => {
        const list = Array.isArray(keys) ? keys : [keys];
        run(
          { area, keys: list, op: "remove" },
          () => {
            for (const key of list) {
              values.delete(key);
            }
          },
          () => callback?.()
        );
      }
    );
  }
  vi.stubGlobal("chrome", stub);

  return {
    areas,
    control,
    dump: () => ({
      local: Object.fromEntries(areas.local),
      sync: Object.fromEntries(areas.sync),
    }),
    seed: (area: AreaName, items: Record<string, unknown>) => {
      for (const [key, value] of Object.entries(items)) {
        areas[area].set(key, structuredClone(value));
      }
    },
    writes,
  };
}
