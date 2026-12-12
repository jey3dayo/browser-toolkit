import type { Result } from "@praha/byethrow";
import type { SummaryTarget } from "@/background/types";
import type { NotionArticleMetadata } from "@/popup/notion_article";
import type { NotionArticleContent } from "@/popup/notion_article_blocks";
import type { PaneId, PaneNavigateOptions } from "@/popup/panes";
import { createPopupStorage } from "@/popup/runtime_storage";
import { createPopupTabs } from "@/popup/runtime_tabs";
import type { NotionImageSource } from "@/schemas/notion";
import type { TestAiTokenRequest as RuntimeTestAiTokenRequest } from "@/schemas/runtime_requests";
import type { LocalStorageData, SyncStorageData } from "@/storage/types";

export type {
  ChatGptAuthStateRequest,
  ChatGptSignInRequest,
  ChatGptSignOutRequest,
  NotionAction,
  NotionResponse,
  NotionSuccessByAction,
} from "@/background/runtime_types";
export type {
  BackgroundRequest as RunContextActionRequest,
  SummaryTarget,
} from "@/background/types";
export type { NotionRequest } from "@/schemas/notion";
export type { SyncStorageData } from "@/storage/types";

export type EnableTableSortMessage = { action: "enableTableSort" };

export type SummarizeEventRequest = {
  action: "summarizeEvent";
  target: SummaryTarget;
};

export type TestOpenAiTokenRequest = Extract<
  RuntimeTestAiTokenRequest,
  { action: "testOpenAiToken" }
>;

export type TestAiTokenRequest = Extract<
  RuntimeTestAiTokenRequest,
  { action: "testAiToken" }
>;
export type TestAiTokenResponse = Result.Result<void, string>;

type ChatGptAuthStatus = "signedOut" | "pending" | "signedIn" | "failed";
export type ChatGptAuthState = {
  status: ChatGptAuthStatus;
  email: string | null;
  errorMessage: string | null;
};
export type ChatGptAuthStateResponse = Result.Result<ChatGptAuthState, string>;
export type ChatGptSignInResponse = Result.Result<
  Record<string, never>,
  string
>;
export type ChatGptSignOutResponse = Result.Result<
  { revokeConfirmed: boolean },
  string
>;

export type ActiveTabInfo = {
  id: number;
  loading?: boolean;
  pendingUrl?: string;
  title?: string;
  url?: string;
};

export type FocusOverrideDiagnosticSnapshot = {
  markerPresent: boolean;
  visibilityState: string;
  hidden: boolean;
  hasFocus: boolean;
};

export type PopupRuntime = {
  isExtensionPage: boolean;
  storageSyncGet: (
    keys: (keyof SyncStorageData)[]
  ) => Result.ResultAsync<Partial<SyncStorageData>, string>;
  storageSyncSet: (
    items: Partial<SyncStorageData>
  ) => Result.ResultAsync<void, string>;
  storageLocalGet: (
    keys: (keyof LocalStorageData)[]
  ) => Result.ResultAsync<Partial<LocalStorageData>, string>;
  storageLocalSet: (
    items: Partial<LocalStorageData>
  ) => Result.ResultAsync<void, string>;
  storageLocalRemove: (
    keys: (keyof LocalStorageData)[] | keyof LocalStorageData
  ) => Result.ResultAsync<void, string>;
  getActiveTab: (options?: {
    fallbackToWebTab?: boolean;
  }) => Result.ResultAsync<ActiveTabInfo | null, string>;
  getTab: (tabId: number) => Result.ResultAsync<ActiveTabInfo | null, string>;
  watchNotionTab: (tab: { id: number; url: string }) => {
    changed: () => boolean;
    expired: () => Promise<void>;
    reloads: () => number;
    settled: () => Promise<void>;
    stop: () => void;
  };
  readNotionArticle: (tab: {
    id: number;
    imageSources: readonly NotionImageSource[];
    url: string;
  }) => Result.ResultAsync<
    NotionArticleMetadata,
    "unavailable" | "tab-changed"
  >;
  readNotionArticleContent: (tab: {
    id: number;
    url: string;
  }) => Result.ResultAsync<
    NotionArticleContent,
    "unavailable" | "tab-changed" | "empty"
  >;
  getActiveTabId: () => Result.ResultAsync<number | null, string>;
  getRecentWebTab: () => Result.ResultAsync<ActiveTabInfo | null, string>;
  getSearchResultTabId: () => Result.ResultAsync<number | null, string>;
  matchesFocusOverridePatterns: (patterns: string[], url: string) => boolean;
  diagnoseFocusOverride: (
    tabId: number
  ) => Result.ResultAsync<FocusOverrideDiagnosticSnapshot, string>;
  reloadTab: (tabId: number) => Result.ResultAsync<void, string>;
  sendMessageToBackground: <TRequest, TResponse>(
    message: TRequest
  ) => Result.ResultAsync<TResponse, string>;
  sendMessageToTab: <TRequest, TResponse>(
    tabId: number,
    message: TRequest
  ) => Result.ResultAsync<TResponse, string>;
  openUrl: (url: string) => void;
  openOptionsPane: (
    paneId: PaneId,
    options?: PaneNavigateOptions
  ) => Result.ResultAsync<void, string>;
};

export function createPopupRuntime(): PopupRuntime {
  const isExtensionPage = window.location.protocol === "chrome-extension:";

  return {
    isExtensionPage,
    ...createPopupStorage(isExtensionPage),
    ...createPopupTabs(isExtensionPage),
  };
}
