import { Result } from "@praha/byethrow";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vite-plus/test";
import { scheduleRefreshContextMenus } from "@/background/context_menu_registry";
import { syncFocusOverrideContentScript } from "@/background/focus_override_registration";
import {
  dispatchNotionRuntimeRequest,
  queueFormOperation,
} from "@/background/runtime_notion_handlers";
import { queueSearchBlocklistOperation } from "@/background/runtime_search_blocklist_handlers";
import { exportSettings, importSettings } from "@/background/settings_transfer";
import { legacyReadLaterForm } from "../fixtures/notionLegacyForms";
import {
  TRANSFER_LOCAL,
  TRANSFER_SYNC,
  transferFile,
} from "../helpers/settingsFixtures";
import {
  installSettingsStorage,
  type StorageCall,
} from "../helpers/settingsStorage";

vi.mock("@/background/context_menu_registry", () => ({
  scheduleRefreshContextMenus: vi.fn(() => Promise.resolve()),
}));
vi.mock("@/background/focus_override_registration", () => ({
  syncFocusOverrideContentScript: vi.fn(() => Promise.resolve()),
}));

const MARKER = "__storage_fallback_keys__";

const EXCLUDED_LOCAL = {
  actionHistory: [{ url: "https://history.test/secret-history" }],
  backup_scoped_6_1: { localData: { openaiApiToken: "secret-backup" } },
  chatgptClientId: "secret-client-id",
  chatgptClientSubject: "secret-subject",
  chatgptCredentials: { refreshToken: "secret-refresh" },
  chatgptHostId: "secret-host",
  debugMode: true,
  lastCopyTitleLinkFailure: { url: "https://failure.test/secret-failure" },
  migrationLog: ["secret-log"],
  notionDestinationCache: { token: "secret-cache" },
  notionSiteForms: [{ formId: "x", host: "secret-site.test", usedAt: 1 }],
  schemaVersion: 6,
};

let storage: ReturnType<typeof installSettingsStorage>;

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  storage = installSettingsStorage();
  storage.seed("local", { schemaVersion: 6 });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function exportContent(): Promise<string> {
  const result = await exportSettings();
  if (Result.isFailure(result)) {
    throw new Error(result.error);
  }
  return result.value.content;
}

async function importError(content: string) {
  const result = await importSettings(content);
  return Result.isFailure(result) ? result.error : undefined;
}

function seedPreviousDevice(): void {
  storage.seed("local", {
    ...EXCLUDED_LOCAL,
    openaiApiToken: "previous-token",
    openaiModel: "previous-legacy-model",
    searchBlocklistRevision: 5,
    searchBlocklistRules: [
      { createdAt: 1, id: "old", pattern: "*://old.test/*" },
    ],
    theme: "light",
    zaiApiToken: "previous-zai",
  });
  storage.seed("sync", {
    domainPatterns: ["legacy.test/*"],
    linkFormat: "url",
    textTemplates: [{ content: "old", hidden: false, id: "old", title: "old" }],
  });
}

describe("exportSettings", () => {
  it("許可リストのキーだけを書き出し、別の端末へ往復できる", async () => {
    storage.seed("local", { ...TRANSFER_LOCAL, ...EXCLUDED_LOCAL });
    storage.seed("sync", TRANSFER_SYNC);

    const content = await exportContent();

    expect(content).not.toContain("secret-");
    const file = JSON.parse(content);
    expect(file.schemaVersion).toBe(6);
    expect(file.local).toEqual(TRANSFER_LOCAL);
    expect(file.sync).toEqual(TRANSFER_SYNC);

    storage = installSettingsStorage();
    storage.seed("local", { schemaVersion: 6 });
    expect(await importError(content)).toBeUndefined();
    expect(storage.dump().sync).toEqual(TRANSFER_SYNC);
    expect(storage.dump().local).toEqual({
      ...TRANSFER_LOCAL,
      schemaVersion: 6,
      searchBlocklistRevision: 1,
    });
  });

  it.each([
    [
      "新旧の両方がある",
      {
        aiCustomPrompt: "current",
        aiModel: "current-model",
        openaiCustomPrompt: "stale",
        openaiModel: "stale-model",
      },
      { aiCustomPrompt: "current", aiModel: "current-model" },
    ],
    [
      "旧キーだけがある",
      { openaiCustomPrompt: "legacy", openaiModel: "legacy-model" },
      { aiCustomPrompt: "legacy", aiModel: "legacy-model" },
    ],
    [
      "新キーが空文字",
      { aiCustomPrompt: "", openaiCustomPrompt: "stale" },
      { aiCustomPrompt: "" },
    ],
  ])(
    "OpenAI の旧キーは%s端末の実効値を新キーで書き出す",
    async (_name, stored, expected) => {
      storage.seed("local", stored);

      const file = JSON.parse(await exportContent());

      expect(file.local).toEqual(expected);
    }
  );

  it("local へ退避した sync 設定は実効値を書き出す", async () => {
    storage.seed("sync", { linkFormat: "url" });
    storage.seed("local", { linkFormat: "markdown", [MARKER]: ["linkFormat"] });

    const file = JSON.parse(await exportContent());

    expect(file.sync).toEqual({ linkFormat: "markdown" });
  });

  it("マーカーを読めないときは書き出さない", async () => {
    storage.seed("sync", TRANSFER_SYNC);
    storage.control.shouldFail = ({ area, keys, op }) =>
      area === "local" && op === "get" && keys.includes(MARKER);

    const result = await exportSettings();

    expect(Result.isFailure(result) && result.error).toBe("exportFailed");
  });

  it("端末に残った不整合は取り除いて書き出す", async () => {
    storage.seed("sync", {
      searchEngineGroups: [
        {
          enabled: true,
          engineIds: ["custom:e1", "custom:deleted"],
          id: "group-1",
          name: "group",
        },
      ],
      searchEngines: TRANSFER_SYNC.searchEngines,
      textTemplates: [
        ...TRANSFER_SYNC.textTemplates,
        ...TRANSFER_SYNC.textTemplates,
      ],
    });
    storage.seed("local", {
      notionForms: TRANSFER_LOCAL.notionForms,
      notionLastFormId: "00000000-0000-4000-8000-000000000099",
      theme: "sepia",
    });

    const file = JSON.parse(await exportContent());

    expect(file.sync.searchEngineGroups[0].engineIds).toEqual(["custom:e1"]);
    expect(file.sync.textTemplates.map(({ id }: { id: string }) => id)).toEqual(
      ["template-1", "template-1-2"]
    );
    expect(file.local).toEqual({ notionForms: TRANSFER_LOCAL.notionForms });
  });

  it.each([
    ["domainPatternConfigs", [{ pattern: "a.test/*" }]],
    ["domainPatterns", ["a.test/*", 1]],
  ])("壊れた %s は黙って落とさず失敗する", async (key, value) => {
    storage.seed("sync", { [key]: value });

    const result = await exportSettings();

    expect(Result.isFailure(result) && result.error).toBe("invalidData");
  });

  it("壊れた Notion 保存先は黙って落とさず失敗する", async () => {
    storage.seed("local", { notionForms: [{ id: "broken" }] });

    const result = await exportSettings();

    expect(Result.isFailure(result) && result.error).toBe("invalidData");
  });
});

describe("importSettings", () => {
  it("ファイルにない設定を削除し、対象外のキーは残す", async () => {
    seedPreviousDevice();

    const error = await importError(
      transferFile({
        local: { aiModel: "next-model" },
        sync: { linkFormat: "markdown" },
      })
    );

    expect(error).toBeUndefined();
    expect(storage.dump().sync).toEqual({ linkFormat: "markdown" });
    expect(storage.dump().local).toEqual({
      ...EXCLUDED_LOCAL,
      aiModel: "next-model",
      searchBlocklistRevision: 6,
      searchBlocklistRules: [],
    });
    expect(scheduleRefreshContextMenus).toHaveBeenCalled();
    expect(syncFocusOverrideContentScript).toHaveBeenCalled();
  });

  it("クォータ超過のキーだけを local へ退避し、マーカーを整える", async () => {
    storage.seed("sync", { linkFormat: "url" });
    storage.seed("local", {
      focusOverridePatterns: ["old"],
      [MARKER]: ["focusOverridePatterns"],
    });
    const textTemplates = [
      { content: "x".repeat(9000), hidden: false, id: "big", title: "big" },
    ];

    const error = await importError(
      transferFile({
        local: {},
        sync: { linkFormat: "markdown", textTemplates },
      })
    );

    expect(error).toBeUndefined();
    expect(storage.dump().sync).toEqual({ linkFormat: "markdown" });
    expect(storage.dump().local[MARKER]).toEqual(["textTemplates"]);
    expect(storage.dump().local.textTemplates).toEqual(textTemplates);
    expect(storage.dump().local.focusOverridePatterns).toBeUndefined();
  });

  it.each([
    ["不正なファイル", "{}", "invalid"],
    ["新しい版", transferFile({ schemaVersion: 7 }), "newer"],
  ])("%s では何も書き込まない", async (_name, content, expected) => {
    seedPreviousDevice();

    expect(await importError(content)).toBe(expected);

    expect(storage.writes).toEqual([]);
  });

  it("退避に失敗したときは何も書き込まない", async () => {
    seedPreviousDevice();
    storage.control.shouldFail = ({ area, op }) =>
      area === "sync" && op === "get";

    expect(await importError(transferFile())).toBe("rolledBack");

    expect(storage.writes).toEqual([]);
  });

  const failOnce = (matches: (call: StorageCall) => boolean) => {
    let failed = false;
    storage.control.shouldFail = (call) => {
      if (failed || !matches(call)) {
        return false;
      }
      failed = true;
      return true;
    };
  };

  it.each<[string, (call: StorageCall) => boolean]>([
    [
      "sync の書き込み",
      ({ area, keys, op }) =>
        area === "sync" && op === "set" && keys.includes("searchEngines"),
    ],
    [
      "local の書き込み",
      ({ area, keys, op }) =>
        area === "local" && op === "set" && keys.includes("aiModel"),
    ],
    ["sync の削除", ({ area, op }) => area === "sync" && op === "remove"],
    [
      "local の削除",
      ({ area, keys, op }) =>
        area === "local" && op === "remove" && keys.includes("zaiApiToken"),
    ],
  ])("%s で失敗したら元の設定へ戻す", async (_name, matches) => {
    seedPreviousDevice();
    const before = storage.dump();
    failOnce(matches);

    const error = await importError(
      transferFile({
        local: { aiModel: "next-model" },
        sync: {
          linkFormat: "markdown",
          searchEngines: TRANSFER_SYNC.searchEngines,
        },
      })
    );

    expect(error).toBe("rolledBack");
    const after = storage.dump();
    expect(after.sync).toEqual(before.sync);
    const { searchBlocklistRevision: revision, ...local } = after.local;
    const { searchBlocklistRevision: previous, ...previousLocal } =
      before.local;
    expect(local).toEqual(previousLocal);
    expect(revision).toBeGreaterThanOrEqual(previous as number);
  });

  it("戻すときも、取り込み中に退避された対象外キーのマーカーは残す", async () => {
    seedPreviousDevice();
    let failed = false;
    storage.control.shouldFail = ({ area, op }) => {
      if (failed || area !== "sync" || op !== "remove") {
        return false;
      }
      failed = true;
      storage.seed("local", { [MARKER]: ["otherKey"], otherKey: "kept" });
      return true;
    };

    expect(await importError(transferFile({ sync: {} }))).toBe("rolledBack");

    expect(storage.dump().local).toMatchObject({
      [MARKER]: ["otherKey"],
      otherKey: "kept",
    });
  });

  it("ルール保存後に戻すときも revision は巻き戻さない", async () => {
    seedPreviousDevice();
    failOnce(({ area, op }) => area === "sync" && op === "remove");

    await importError(transferFile({ local: { aiModel: "m" }, sync: {} }));

    expect(storage.dump().local.searchBlocklistRevision).toBe(7);
  });

  it("復元にも失敗したら restoreFailed を返す", async () => {
    seedPreviousDevice();
    let localWrites = 0;
    storage.control.shouldFail = ({ area, op }) => {
      if (area === "sync" && op === "remove") {
        return true;
      }
      if (area === "local" && op === "set") {
        localWrites += 1;
        return localWrites > 1;
      }
      return false;
    };

    expect(await importError(transferFile({ sync: {} }))).toBe("restoreFailed");
  });
});

const [FORM] = TRANSFER_LOCAL.notionForms;

function storedRevision(): unknown {
  const forms = storage.dump().local.notionForms as { revision: number }[];
  return forms[0]?.revision;
}

function deleteForm(revision: number): Promise<unknown> {
  return new Promise((resolve) => {
    dispatchNotionRuntimeRequest(
      {
        action: "notionMutateForm",
        mutation: { formId: FORM?.id ?? "", operation: "delete", revision },
      },
      resolve
    );
  });
}

describe("importSettings の Notion フォーム", () => {
  it.each([
    ["ファイルと同じ", 3, 3, 4],
    ["ファイルより大きい", 5, 2, 6],
    ["ファイルより小さい", 1, 7, 7],
  ])(
    "移行先の revision が%s場合は、移行先より大きい値にする",
    async (_name, existing, imported, expected) => {
      storage.seed("local", {
        notionForms: [{ ...FORM, revision: existing }],
      });

      const error = await importError(
        transferFile({
          local: { notionForms: [{ ...FORM, revision: imported }] },
          sync: {},
        })
      );

      expect(error).toBeUndefined();
      expect(storedRevision()).toBe(expected);
      expect(await deleteForm(existing)).toEqual(
        Result.fail({ kind: "stale-form" })
      );
    }
  );

  it("旧形式のフォームを現行形式で取り込み、revision を進める", async () => {
    storage.seed("local", { notionForms: [legacyReadLaterForm] });

    const error = await importError(
      transferFile({
        local: { notionForms: [legacyReadLaterForm] },
        schemaVersion: 5,
        sync: {},
      })
    );

    expect(error).toBeUndefined();
    const { destinationLabel, name, ...form } = legacyReadLaterForm;
    expect(storage.dump().local.notionForms).toEqual([
      { ...form, detectExistingPages: false, revision: 2, schemaVersion: 2 },
    ]);
  });
});

describe("importSettings の直列化", () => {
  it.each([
    ["Notion フォーム操作", queueFormOperation],
    ["ブロックリスト操作", queueSearchBlocklistOperation],
  ])("実行中の%sを待ち、後続の操作を割り込ませない", async (_name, queue) => {
    const gate: { release?: () => void } = {};
    const held = queue(
      () =>
        new Promise<void>((resolve) => {
          gate.release = resolve;
        })
    );

    const pending = importSettings(
      transferFile({ local: { aiModel: "next-model" }, sync: {} })
    );
    await new Promise((resolve) => setTimeout(resolve, 0));
    const after = queue(async () => storage.dump().local.aiModel);

    expect(storage.writes).toEqual([]);
    gate.release?.();
    await held;
    expect(Result.isSuccess(await pending)).toBe(true);
    expect(await after).toBe("next-model");
  });
});
