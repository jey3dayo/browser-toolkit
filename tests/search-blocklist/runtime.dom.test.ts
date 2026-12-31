import { Result } from "@praha/byethrow";
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";
import type { SearchBlocklistMutateResponse } from "@/background/runtime_types";
import {
  createBlocklistState,
  type StoredSearchBlocklistData,
} from "@/search-blocklist/state";
import {
  BLOCKLIST_BLOCKED_ATTR,
  BLOCKLIST_REVEALED_ATTR,
  BLOCKLIST_SCAN_ATTR,
  type SearchBlocklistRule,
} from "@/search-blocklist/types";
import { type StorageError, storageLocalGet } from "@/storage/helpers";

function createContainer(): HTMLElement {
  const el = document.createElement("div");
  document.body.appendChild(el);
  return el;
}

function mockChromeStorage(
  initialRules: SearchBlocklistRule[] = [],
  mutationResponse: SearchBlocklistMutateResponse = {
    type: "Success",
    value: { revision: 1, rules: initialRules, skippedCount: 0 },
  }
): {
  failNextRead: () => void;
  store: Map<string, unknown>;
} {
  const store = new Map<string, unknown>();
  store.set("searchBlocklistRules", initialRules);
  let shouldFailNextRead = false;

  vi.stubGlobal("chrome", {
    runtime: {
      lastError: undefined,
      sendMessage: vi.fn(async () => mutationResponse),
    },
    storage: {
      local: {
        get: vi.fn(
          (
            keys: string[],
            callback: (items: Record<string, unknown>) => void
          ) => {
            if (shouldFailNextRead) {
              shouldFailNextRead = false;
              global.chrome.runtime.lastError = { message: "temporary" };
              callback({});
              global.chrome.runtime.lastError = undefined;
              return;
            }
            const items: Record<string, unknown> = {};
            for (const key of keys) {
              if (store.has(key)) {
                items[key] = store.get(key);
              }
            }
            callback(items);
          }
        ),
        set: vi.fn((items: Record<string, unknown>, callback?: () => void) => {
          for (const [key, value] of Object.entries(items)) {
            store.set(key, value);
          }
          callback?.();
        }),
      },
    },
  });

  return {
    failNextRead: () => {
      shouldFailNextRead = true;
    },
    store,
  };
}

beforeEach(() => {
  document.body.innerHTML = "";
});

describe("createBlocklistState fail-open behavior", () => {
  it("resolves ready without rejecting when the storage read fails", async () => {
    mockChromeStorage();
    const failedRead: Promise<
      Result.Result<StoredSearchBlocklistData, StorageError>
    > = Promise.resolve(
      Result.fail({ message: "boom", type: "runtime-error" })
    );

    const state = createBlocklistState("google", failedRead, () => []);

    await expect(state.ready).resolves.toBeUndefined();
    expect(state.getSnapshot().blockedCount).toBe(0);
  });

  it("does not hide any result before the rule read resolves", () => {
    mockChromeStorage();
    const pendingRead: Promise<
      Result.Result<StoredSearchBlocklistData, StorageError>
    > = new Promise(() => {});

    const container = createContainer();
    const state = createBlocklistState("google", pendingRead, () => []);

    state.applyResults([
      { container, title: "Example", url: "https://example.com/" },
    ]);

    expect(container.hasAttribute(BLOCKLIST_BLOCKED_ATTR)).toBe(false);
  });
});

describe("createBlocklistState rule loading", () => {
  it("normalizes a raw pattern saved by the popup before matching", async () => {
    mockChromeStorage([{ createdAt: 0, id: "r1", pattern: "example.com" }]);
    const loaded = storageLocalGet<StoredSearchBlocklistData>([
      "searchBlocklistRules",
    ]);
    const container = createContainer();
    const state = createBlocklistState("google", loaded, () => []);

    await state.ready;
    state.applyResults([
      { container, title: "Example", url: "https://example.com/page" },
    ]);

    expect(container.getAttribute(BLOCKLIST_BLOCKED_ATTR)).toBe("1");
    expect(state.getSnapshot().blockedCount).toBe(1);
  });

  it("does not load stored rules after the rule limit is exceeded", async () => {
    const tooManyRules = Array.from(
      { length: 2001 },
      (_, index): SearchBlocklistRule => ({
        createdAt: index,
        id: `r${index}`,
        pattern: "example.com",
      })
    );
    mockChromeStorage(tooManyRules);
    const loaded = storageLocalGet<StoredSearchBlocklistData>([
      "searchBlocklistRules",
    ]);
    const container = createContainer();
    const state = createBlocklistState("google", loaded, () => []);

    await state.ready;
    state.applyResults([
      { container, title: "Example", url: "https://example.com/page" },
    ]);

    expect(container.hasAttribute(BLOCKLIST_BLOCKED_ATTR)).toBe(false);
  });

  it("does not load stored rules with an invalid shape", async () => {
    const storage = mockChromeStorage();
    storage.store.set("searchBlocklistRules", [
      { createdAt: "invalid", id: "r1", pattern: "example.com" },
    ]);
    const loaded = storageLocalGet<StoredSearchBlocklistData>([
      "searchBlocklistRules",
    ]);
    const container = createContainer();
    const state = createBlocklistState("google", loaded, () => []);

    await state.ready;
    state.applyResults([
      { container, title: "Example", url: "https://example.com/page" },
    ]);

    expect(container.hasAttribute(BLOCKLIST_BLOCKED_ATTR)).toBe(false);
  });

  it("preserves ordered rule matches across host, scheme, and path cases after reload", async () => {
    const wildcardDocsPattern = "*://*.example.com/docs/*";
    const exactApexPattern = "https://example.com/docs/*";
    const privateHttpsPattern = "https://*.example.com/private/*";
    const trailingDotPattern = "*://*.com./docs/*";
    const replacementDocsPattern = "https://*.example.com/docs/*";
    const replacementPrivatePattern = "http://*.example.com/private/*";
    const wildcardDocs: SearchBlocklistRule = {
      createdAt: 0,
      id: "wildcard-docs",
      pattern: wildcardDocsPattern,
    };
    const exactApex: SearchBlocklistRule = {
      createdAt: 1,
      id: "exact-apex",
      pattern: exactApexPattern,
    };
    const privateHttps: SearchBlocklistRule = {
      createdAt: 2,
      id: "private-https",
      pattern: privateHttpsPattern,
    };
    const replacementDocs: SearchBlocklistRule = {
      createdAt: 4,
      id: "replacement-docs",
      pattern: replacementDocsPattern,
    };
    const replacementPrivate: SearchBlocklistRule = {
      createdAt: 5,
      id: "replacement-private",
      pattern: replacementPrivatePattern,
    };
    const trailingDotWildcard: SearchBlocklistRule = {
      createdAt: 3,
      id: "trailing-dot-wildcard",
      pattern: trailingDotPattern,
    };
    const initialRules = [
      wildcardDocs,
      exactApex,
      privateHttps,
      wildcardDocs,
      trailingDotWildcard,
    ];
    const replacementRules = [replacementDocs, replacementPrivate];
    const noRules: SearchBlocklistRule[] = [];
    const cases: {
      title: string;
      url: string;
      initial: SearchBlocklistRule[];
      replacement: SearchBlocklistRule[];
    }[] = [
      {
        initial: [wildcardDocs, exactApex, wildcardDocs],
        replacement: [replacementDocs],
        title: "Apex",
        url: "https://example.com/docs/start",
      },
      {
        initial: [wildcardDocs, wildcardDocs],
        replacement: [replacementDocs],
        title: "Nested",
        url: "https://a.b.example.com/docs/start",
      },
      {
        initial: noRules,
        replacement: noRules,
        title: "False suffix",
        url: "https://notexample.com/docs/start",
      },
      {
        initial: noRules,
        replacement: [replacementPrivate],
        title: "Scheme mismatch",
        url: "http://a.b.example.com/private/entry",
      },
      {
        initial: noRules,
        replacement: noRules,
        title: "Path mismatch",
        url: "https://a.b.example.com/elsewhere",
      },
      {
        initial: [privateHttps],
        replacement: noRules,
        title: "Private page",
        url: "https://a.b.example.com/private/entry",
      },
      {
        initial: [trailingDotWildcard],
        replacement: noRules,
        title: "Trailing dot",
        url: "https://example.com./docs/start",
      },
    ];
    const storage = mockChromeStorage(initialRules);
    const results = cases.map(({ title, url }) => ({
      container: createContainer(),
      title,
      url,
    }));
    const loaded = storageLocalGet<StoredSearchBlocklistData>([
      "searchBlocklistRules",
    ]);
    const state = createBlocklistState("google", loaded, () => results);
    await state.ready;

    const projectMatches = () =>
      state
        .getSnapshot()
        .entries.map(({ url, matchedRuleIds, matchedPatterns }) => ({
          ids: matchedRuleIds,
          patterns: matchedPatterns ?? [],
          url,
        }));
    const expectedFor = (projection: "initial" | "replacement") =>
      cases.map(({ url, [projection]: rules }) => ({
        ids: rules.map((rule) => rule.id),
        patterns: rules.map((rule) => rule.pattern),
        url,
      }));

    expect(projectMatches()).toEqual(expectedFor("initial"));

    storage.store.set("searchBlocklistRules", replacementRules);
    await state.reloadRulesFromStorage();

    expect(projectMatches()).toEqual(expectedFor("replacement"));
  });
});

describe("createBlocklistState snapshots", () => {
  it("returns the same snapshot reference while the state is unchanged", async () => {
    mockChromeStorage();
    const state = createBlocklistState(
      "google",
      Promise.resolve(
        Result.succeed<StoredSearchBlocklistData>({
          searchBlocklistRules: [],
        })
      ),
      () => []
    );

    await state.ready;
    const firstSnapshot = state.getSnapshot();
    const secondSnapshot = state.getSnapshot();

    expect(secondSnapshot).toBe(firstSnapshot);
  });
});

describe("createBlocklistState rescan protocol", () => {
  it("re-judges a container when its result url is replaced", async () => {
    mockChromeStorage([
      { createdAt: 0, id: "r1", pattern: "*://*.example.com/*" },
    ]);
    const loaded = Promise.resolve(
      Result.succeed<StoredSearchBlocklistData>({
        searchBlocklistRules: [
          { createdAt: 0, id: "r1", pattern: "*://*.example.com/*" },
        ],
      })
    );

    const container = createContainer();
    const state = createBlocklistState("google", loaded, () => []);
    await state.ready;

    state.applyResults([
      { container, title: "Example", url: "https://example.com/" },
    ]);
    expect(container.getAttribute(BLOCKLIST_BLOCKED_ATTR)).toBe("1");

    state.applyResults([
      { container, title: "Other", url: "https://other.example.org/" },
    ]);
    expect(container.hasAttribute(BLOCKLIST_BLOCKED_ATTR)).toBe(false);
  });

  it("removes the blocked attribute once the matching rule is deleted", async () => {
    mockChromeStorage(
      [{ createdAt: 0, id: "r1", pattern: "*://*.example.com/*" }],
      {
        type: "Success",
        value: { revision: 2, rules: [], skippedCount: 0 },
      }
    );
    const loaded = Promise.resolve(
      Result.succeed<StoredSearchBlocklistData>({
        searchBlocklistRules: [
          { createdAt: 0, id: "r1", pattern: "*://*.example.com/*" },
        ],
      })
    );

    const container = createContainer();
    const state = createBlocklistState("google", loaded, () => [
      { container, title: "Example", url: "https://example.com/" },
    ]);
    await state.ready;

    expect(container.getAttribute(BLOCKLIST_BLOCKED_ATTR)).toBe("1");

    const removed = await state.removeRules(["r1"]);
    expect(Result.isSuccess(removed)).toBe(true);
    expect(container.hasAttribute(BLOCKLIST_BLOCKED_ATTR)).toBe(false);
  });

  it("scans the same unchanged container idempotently", async () => {
    mockChromeStorage([
      { createdAt: 0, id: "r1", pattern: "*://*.example.com/*" },
    ]);
    const loaded = Promise.resolve(
      Result.succeed<StoredSearchBlocklistData>({
        searchBlocklistRules: [
          { createdAt: 0, id: "r1", pattern: "*://*.example.com/*" },
        ],
      })
    );

    const container = createContainer();
    const state = createBlocklistState("google", loaded, () => []);
    await state.ready;

    const result = {
      container,
      title: "Example",
      url: "https://example.com/",
    };
    state.applyResults([result]);
    const scanKeyAfterFirstPass = container.getAttribute(BLOCKLIST_SCAN_ATTR);
    const setAttributeSpy = vi.spyOn(container, "setAttribute");

    state.applyResults([result]);

    expect(container.getAttribute(BLOCKLIST_SCAN_ATTR)).toBe(
      scanKeyAfterFirstPass
    );
    expect(container.getAttribute(BLOCKLIST_BLOCKED_ATTR)).toBe("1");
    expect(setAttributeSpy).not.toHaveBeenCalled();
  });

  it("adds the revealed attribute only when setRevealed(true) is active", async () => {
    mockChromeStorage([
      { createdAt: 0, id: "r1", pattern: "*://*.example.com/*" },
    ]);
    const loaded = Promise.resolve(
      Result.succeed<StoredSearchBlocklistData>({
        searchBlocklistRules: [
          { createdAt: 0, id: "r1", pattern: "*://*.example.com/*" },
        ],
      })
    );

    const container = createContainer();
    const state = createBlocklistState("google", loaded, () => [
      { container, title: "Example", url: "https://example.com/" },
    ]);
    await state.ready;

    expect(container.hasAttribute(BLOCKLIST_REVEALED_ATTR)).toBe(false);

    state.setRevealed(true);
    expect(container.getAttribute(BLOCKLIST_REVEALED_ATTR)).toBe("1");

    state.setRevealed(false);
    expect(container.hasAttribute(BLOCKLIST_REVEALED_ATTR)).toBe(false);
  });

  it("reconciles removed and disconnected results from the latest scan", async () => {
    mockChromeStorage([{ createdAt: 0, id: "r1", pattern: "example.com" }]);
    const loaded = Promise.resolve(
      Result.succeed<StoredSearchBlocklistData>({
        searchBlocklistRules: [
          { createdAt: 0, id: "r1", pattern: "example.com" },
        ],
      })
    );
    const firstContainer = createContainer();
    const secondContainer = createContainer();
    const state = createBlocklistState("google", loaded, () => []);
    await state.ready;

    state.applyResults([
      {
        container: firstContainer,
        title: "First",
        url: "https://example.com/first",
      },
      {
        container: secondContainer,
        title: "Second",
        url: "https://example.com/second",
      },
    ]);
    expect(state.getSnapshot().blockedCount).toBe(2);

    state.applyResults([
      {
        container: secondContainer,
        title: "Second",
        url: "https://example.com/second",
      },
    ]);
    expect(state.getSnapshot().entries).toHaveLength(1);
    expect(state.getSnapshot().blockedCount).toBe(1);
    expect(firstContainer.hasAttribute(BLOCKLIST_BLOCKED_ATTR)).toBe(false);

    secondContainer.remove();
    state.applyResults([]);
    expect(state.getSnapshot().entries).toHaveLength(0);
    expect(state.getSnapshot().blockedCount).toBe(0);
  });

  it("keeps the loaded rules when a reload read fails", async () => {
    const storage = mockChromeStorage([
      { createdAt: 0, id: "r1", pattern: "example.com" },
    ]);
    const loaded = Promise.resolve(
      Result.succeed<StoredSearchBlocklistData>({
        searchBlocklistRules: [
          { createdAt: 0, id: "r1", pattern: "example.com" },
        ],
      })
    );
    const container = createContainer();
    const state = createBlocklistState("google", loaded, () => [
      { container, title: "Example", url: "https://example.com/page" },
    ]);
    await state.ready;

    expect(container.getAttribute(BLOCKLIST_BLOCKED_ATTR)).toBe("1");
    storage.failNextRead();
    await state.reloadRulesFromStorage();

    expect(container.getAttribute(BLOCKLIST_BLOCKED_ATTR)).toBe("1");
    expect(state.getSnapshot().blockedCount).toBe(1);
  });
});
