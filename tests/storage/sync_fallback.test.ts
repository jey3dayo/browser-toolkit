import { Result } from "@praha/byethrow";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vite-plus/test";
import { syncFocusOverrideContentScript } from "@/background/focus_override_registration";
import { importSettings } from "@/background/settings_transfer";
import { storageSyncSet } from "@/background/storage";
import { createPopupStorage } from "@/popup/runtime_storage";
import { storageSyncGet } from "@/storage/helpers";
import { addSyncSettingsListener } from "@/storage/sync_fallback";
import { transferFile } from "../helpers/settingsFixtures";
import { installSettingsStorage } from "../helpers/settingsStorage";

vi.mock("@/background/context_menu_registry", () => ({
  scheduleRefreshContextMenus: vi.fn(() => Promise.resolve()),
}));

const MARKER = "__storage_fallback_keys__";
const LARGE_PATTERNS = Array.from(
  { length: 100 },
  (_, index) => `*://${"a".repeat(90)}${index}.test/*`
);
const LARGE_TEMPLATES = [
  { content: "x".repeat(9000), hidden: false, id: "big", title: "big" },
];

let storage: ReturnType<typeof installSettingsStorage>;
let register: ReturnType<typeof vi.fn>;

const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

beforeEach(() => {
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  storage = installSettingsStorage();
  storage.seed("local", { schemaVersion: 6 });
  register = vi.fn(() => Promise.resolve());
  Object.assign(chrome, {
    notifications: { create: vi.fn(() => Promise.resolve("id")) },
    scripting: {
      getRegisteredContentScripts: vi.fn(() => Promise.resolve([])),
      registerContentScripts: register,
    },
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function importSync(sync: Record<string, unknown>): Promise<void> {
  storage.seed("sync", {
    focusOverridePatterns: ["*://old.test/*"],
    textTemplates: [{ content: "old", hidden: false, id: "old", title: "old" }],
  });
  const result = await importSettings(transferFile({ local: {}, sync }));
  expect(Result.isSuccess(result)).toBe(true);
}

async function readPopup(key: "focusOverridePatterns" | "textTemplates") {
  const result = await createPopupStorage(true).storageSyncGet([key]);
  return Result.isSuccess(result) ? result.value[key] : result.error;
}

describe("8KB を超える sync 設定の取り込み", () => {
  it("popup・content・フォーカス維持が取り込んだ値を読む", async () => {
    await importSync({
      focusOverridePatterns: LARGE_PATTERNS,
      textTemplates: LARGE_TEMPLATES,
    });
    await syncFocusOverrideContentScript();

    expect(await readPopup("focusOverridePatterns")).toEqual(LARGE_PATTERNS);
    expect(await readPopup("textTemplates")).toEqual(LARGE_TEMPLATES);
    expect(await storageSyncGet(["textTemplates"])).toEqual(
      Result.succeed({ textTemplates: LARGE_TEMPLATES })
    );
    expect(register).toHaveBeenLastCalledWith([
      expect.objectContaining({ matches: LARGE_PATTERNS }),
    ]);
  });

  it("その後の小さな保存が優先され、マーカーを外す", async () => {
    await importSync({ textTemplates: LARGE_TEMPLATES });
    const next = [{ content: "next", hidden: false, id: "n", title: "n" }];

    const saved = await createPopupStorage(true).storageSyncSet({
      textTemplates: next,
    });

    expect(Result.isSuccess(saved)).toBe(true);
    expect(await readPopup("textTemplates")).toEqual(next);
    expect(storage.dump().sync.textTemplates).toEqual(next);
    expect(storage.dump().local[MARKER]).toBeUndefined();
    expect(storage.dump().local.textTemplates).toBeUndefined();
  });

  it("超過したままの退避キーも編集できる", async () => {
    await importSync({ textTemplates: LARGE_TEMPLATES });
    const next = [...LARGE_TEMPLATES, { ...LARGE_TEMPLATES[0], id: "big-2" }];

    const saved = await createPopupStorage(true).storageSyncSet({
      textTemplates: next,
    });

    expect(Result.isSuccess(saved)).toBe(true);
    expect(await readPopup("textTemplates")).toEqual(next);
    expect(storage.dump().local[MARKER]).toEqual(["textTemplates"]);
  });

  it("マーカーを読めないときは古い sync の値を返さない", async () => {
    await importSync({ textTemplates: LARGE_TEMPLATES });
    storage.control.shouldFail = ({ area, keys, op }) =>
      area === "local" && op === "get" && keys.includes(MARKER);

    const result = await createPopupStorage(true).storageSyncGet([
      "textTemplates",
    ]);

    expect(Result.isFailure(result)).toBe(true);
  });
});

describe("addSyncSettingsListener", () => {
  type Listener = (
    changes: Record<string, chrome.storage.StorageChange>,
    area: string
  ) => void;

  function listen() {
    const onChange = vi.fn();
    const added: Listener[] = [];
    Object.assign(chrome.storage.onChanged, {
      addListener: (listener: Listener) => added.push(listener),
    });
    addSyncSettingsListener(["textTemplates"], onChange);
    return { emit: added[0], onChange };
  }

  it("退避されたキーの local の変更と、写しの削除を通知する", async () => {
    storage.seed("local", { [MARKER]: ["textTemplates"] });
    const { emit, onChange } = listen();

    emit?.({ textTemplates: { newValue: [1] } }, "local");
    await flush();
    emit?.({ textTemplates: { oldValue: [1] } }, "local");
    await flush();

    expect(onChange.mock.calls).toEqual([
      [["textTemplates"]],
      [["textTemplates"]],
    ]);
  });

  it("退避していないキーと対象外のキーは通知しない", async () => {
    const { emit, onChange } = listen();

    emit?.({ textTemplates: { newValue: [1] } }, "local");
    emit?.({ openaiApiToken: { oldValue: "dummy" } }, "local");
    emit?.({ linkFormat: { newValue: "url" } }, "sync");
    await flush();

    expect(onChange).not.toHaveBeenCalled();
  });
});

describe("退避マーカーの更新", () => {
  it("同時に退避と解除をしても、互いの変更を失わない", async () => {
    storage.seed("local", { linkFormat: "url", [MARKER]: ["linkFormat"] });

    await Promise.all([
      storageSyncSet({ textTemplates: LARGE_TEMPLATES }),
      storageSyncSet({ focusOverridePatterns: LARGE_PATTERNS }),
      storageSyncSet({ linkFormat: "markdown" }),
    ]);

    expect(new Set(storage.dump().local[MARKER])).toEqual(
      new Set(["textTemplates", "focusOverridePatterns"])
    );
  });
});
