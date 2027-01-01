import { Result } from "@praha/byethrow";
import { safeParse } from "valibot";
import type {
  SearchBlocklistMutateRequest,
  SearchBlocklistMutateResponse,
} from "@/background/runtime_types";
import type {
  ActiveTabInfo,
  FocusOverrideDiagnosticSnapshot,
  PopupRuntime,
  RunContextActionRequest,
  SummarizeEventRequest,
  SummaryTarget,
  SyncStorageData,
  TestOpenAiTokenRequest,
} from "@/popup/runtime";
import { SearchBlocklistMutateRequestSchema } from "@/schemas/runtime_requests";
import {
  applySearchBlocklistRuleMutation,
  partitionStoredSearchBlocklistRules,
} from "@/search-blocklist/rules";
import type { LocalStorageData } from "@/storage/types";
import { matchesAnyPattern } from "@/utils/url-pattern";

type Options = {
  sync?: Partial<SyncStorageData>;
  local?: Partial<LocalStorageData>;
  activeTab?: ActiveTabInfo | null;
  activeTabId?: number | null;
  background?: {
    testOpenAiToken?: (
      message: TestOpenAiTokenRequest
    ) => unknown | Promise<unknown>;
    runContextAction?: (
      message: RunContextActionRequest
    ) => unknown | Promise<unknown>;
    summarizeEvent?: (
      message: SummarizeEventRequest
    ) => unknown | Promise<unknown>;
    exportSettings?: () => unknown | Promise<unknown>;
    importSettings?: (message: unknown) => unknown | Promise<unknown>;
  };
  summaryTarget?: SummaryTarget;
  focusOverrideDiagnostic?: FocusOverrideDiagnosticSnapshot;
};

type InMemoryStorageArea<T extends Record<string, unknown>> = {
  get: (keys: (keyof T)[]) => Promise<Partial<T>>;
  set: (items: Partial<T>) => Promise<void>;
  remove: (keys: (keyof T)[] | keyof T) => Promise<void>;
};

function createInMemoryStorageArea<T extends Record<string, unknown>>(
  initial?: Partial<T>
): InMemoryStorageArea<T> {
  const data = new Map<string, unknown>(Object.entries(initial ?? {}));

  return {
    get: (keys) => {
      const result: Partial<T> = {};
      for (const key of keys) {
        const stored = data.get(String(key));
        if (typeof stored === "undefined") {
          continue;
        }
        (result as Record<string, unknown>)[String(key)] = stored;
      }
      return Promise.resolve(result);
    },
    remove: (keys) => {
      const list = Array.isArray(keys) ? keys : [keys];
      for (const key of list) {
        data.delete(String(key));
      }
      return Promise.resolve();
    },
    set: (items) => {
      for (const [key, value] of Object.entries(items)) {
        if (typeof value === "undefined") {
          continue;
        }
        data.set(key, value);
      }
      return Promise.resolve();
    },
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function getMessageAction(message: unknown): unknown {
  if (!isRecord(message)) {
    return null;
  }
  return message.action ?? null;
}

function isSearchBlocklistMutateRequest(
  value: unknown
): value is SearchBlocklistMutateRequest {
  return safeParse(SearchBlocklistMutateRequestSchema, value).success;
}

function respondToOtherAction(
  background: Options["background"],
  action: unknown,
  message: unknown
): unknown {
  if (action !== "exportSettings" && action !== "importSettings") {
    return {};
  }
  const handler = background?.[action];
  return handler
    ? handler(message)
    : Result.fail("storybook runtime: not implemented");
}

export function createStoryPopupRuntime(options: Options = {}): PopupRuntime {
  let activeTab: ActiveTabInfo | null;
  if (typeof options.activeTab !== "undefined") {
    ({ activeTab } = options);
  } else if (options.activeTabId === null) {
    activeTab = null;
  } else {
    activeTab = {
      id: options.activeTabId ?? 123,
      title: "storybook tab",
      url: "https://example.com",
    };
  }
  const sync = createInMemoryStorageArea<SyncStorageData>(options.sync);
  const local = createInMemoryStorageArea<LocalStorageData>(options.local);
  const summaryTarget: SummaryTarget = options.summaryTarget ?? {
    source: "selection",
    text: "storybook summary target",
    title: "storybook title",
    url: "https://example.com",
  };
  function sendStoryTabMessage<TRequest, TResponse>(
    tabId: number,
    message: TRequest
  ): Result.ResultAsync<TResponse, string>;
  function sendStoryTabMessage(
    _tabId: number,
    message: unknown
  ): Result.ResultAsync<unknown, string> {
    const documentId = "storybook-document";
    if (isRecord(message) && message.action === "getSummaryDocumentId") {
      return Promise.resolve(
        Result.succeed(Result.succeed({ documentId, url: summaryTarget.url }))
      );
    }
    if (
      isRecord(message) &&
      message.action === "getSummaryTargetText" &&
      message.includeDocumentId
    ) {
      return Promise.resolve(
        Result.succeed(Result.succeed({ documentId, target: summaryTarget }))
      );
    }
    return Promise.resolve(Result.succeed(summaryTarget));
  }

  let searchBlocklistRevision = 0;
  let searchBlocklistMutationQueue: Promise<void> = Promise.resolve();

  const mutateSearchBlocklistNow = async (
    request: SearchBlocklistMutateRequest
  ): Promise<SearchBlocklistMutateResponse> => {
    const stored = await local.get(["searchBlocklistRules"]);
    const partition = partitionStoredSearchBlocklistRules(
      stored.searchBlocklistRules
    );

    const mutated = applySearchBlocklistRuleMutation(partition, request);
    if (Result.isFailure(mutated)) {
      return mutated;
    }
    await local.set({ searchBlocklistRules: mutated.value.rules });
    searchBlocklistRevision += 1;
    return Result.succeed({
      revision: searchBlocklistRevision,
      rules: mutated.value.rules,
      skippedCount: mutated.value.skippedCount,
    });
  };

  const mutateSearchBlocklist = (
    request: SearchBlocklistMutateRequest
  ): Promise<SearchBlocklistMutateResponse> => {
    const pending = searchBlocklistMutationQueue.then(() =>
      mutateSearchBlocklistNow(request)
    );
    searchBlocklistMutationQueue = pending.then(
      () => undefined,
      () => undefined
    );
    return pending;
  };

  return {
    diagnoseFocusOverride: async () =>
      Result.succeed(
        options.focusOverrideDiagnostic ?? {
          hasFocus: true,
          hidden: false,
          markerPresent: false,
          visibilityState: "visible",
        }
      ),
    getActiveTab: async () => Result.succeed(activeTab),
    getActiveTabId: async () => Result.succeed(activeTab?.id ?? null),
    getRecentWebTab: async () => Result.succeed(activeTab),
    getSearchResultTabId: async () => Result.succeed(activeTab?.id ?? null),
    getTab: async () => Result.succeed(activeTab),
    isExtensionPage: false,
    matchesFocusOverridePatterns: (patterns, url) =>
      matchesAnyPattern(patterns, url),
    openOptionsPane: async () => Result.succeed(),
    openUrl: (url) => {
      try {
        const trimmed = url.trim();
        if (!trimmed) {
          return;
        }
        window.open(trimmed, "_blank", "noopener,noreferrer");
      } catch {}
    },
    readNotionArticle: async () => Result.succeed({}),
    readNotionArticleContent: async () => Result.fail("empty"),
    reloadTab: async () => Result.succeed(),
    sendMessageToBackground: async (message) => {
      const action = getMessageAction(message);

      if (action === "testOpenAiToken") {
        if (options.background?.testOpenAiToken) {
          const response = await options.background.testOpenAiToken(
            message as TestOpenAiTokenRequest
          );
          return Result.succeed(response as never);
        }
        return Result.succeed(Result.succeed() as never);
      }

      if (action === "runContextAction") {
        if (options.background?.runContextAction) {
          const response = await options.background.runContextAction(
            message as RunContextActionRequest
          );
          return Result.succeed(response as never);
        }
        return Result.succeed(
          Result.fail("storybook runtime: not implemented") as never
        );
      }

      if (action === "summarizeEvent") {
        if (options.background?.summarizeEvent) {
          const response = await options.background.summarizeEvent(
            message as SummarizeEventRequest
          );
          return Result.succeed(response as never);
        }
        return Result.succeed(
          Result.fail("storybook runtime: not implemented") as never
        );
      }

      if (action === "searchBlocklistMutate") {
        if (!isSearchBlocklistMutateRequest(message)) {
          return Result.fail(
            "storybook runtime: invalid search blocklist request"
          );
        }
        const response = await mutateSearchBlocklist(message);
        return Result.succeed(response) as never;
      }

      return Result.succeed(
        (await respondToOtherAction(
          options.background,
          action,
          message
        )) as never
      );
    },
    sendMessageToTab: sendStoryTabMessage,
    storageLocalGet: async (keys) => Result.succeed(await local.get(keys)),
    storageLocalRemove: async (keys) => {
      await local.remove(keys);
      return Result.succeed();
    },
    storageLocalSet: async (items) => {
      await local.set(items);
      return Result.succeed();
    },
    storageSyncGet: async (keys) => Result.succeed(await sync.get(keys)),
    storageSyncSet: async (items) => {
      await sync.set(items);
      return Result.succeed();
    },
    watchNotionTab: () => ({
      changed: () => false,
      expired: () => new Promise<void>(() => undefined),
      reloads: () => 0,
      settled: () => Promise.resolve(),
      stop: () => undefined,
    }),
  };
}
