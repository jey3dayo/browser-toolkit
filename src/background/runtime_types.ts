import type { Result } from "@praha/byethrow";
import type {
  BackgroundRequest,
  RunContextActionResponse,
  SummarizeEventResponse,
  SummaryTarget,
} from "@/background/types";
import type { DownloadImagePayload } from "@/image-zoom/download-url";
import type {
  NotionConnection,
  NotionCreatedOption,
  NotionCreatePageResult,
  NotionDatabaseList,
  NotionDatabaseSchema,
  NotionError,
  NotionForm,
  NotionOverwritePageResult,
  NotionRequest,
  NotionResolvedDestination,
} from "@/schemas/notion";
import type {
  ChatGptSignInRequest,
  SearchBlocklistMutateRequest,
  TestAiTokenRequest,
} from "@/schemas/runtime_requests";
import type {
  SettingsExportError,
  SettingsImportError,
} from "@/schemas/settings_transfer";
import type { SearchBlocklistMutatePayload } from "@/search-blocklist/types";

export type {
  ChatGptSignInRequest,
  SearchBlocklistMutateRequest,
  TestAiTokenRequest,
} from "@/schemas/runtime_requests";

export type ChatMessage = {
  role: "user" | "assistant";
  content: string;
};

export type ChatFollowUpRequest = {
  action: "chatFollowUp";
  messages: ChatMessage[];
  context: string;
};

type ChatFollowUpResponse = Result.Result<{ text: string }, string>;

export type OpenPopupPaneRequest = {
  action: "openPopupPane";
  paneId: string;
};

export type SearchBlocklistMutateResponse = Result.Result<
  SearchBlocklistMutatePayload,
  string
>;

export type DownloadImageRequest = DownloadImagePayload;

export type ExportSettingsRequest = { action: "exportSettings" };
export type ImportSettingsRequest = {
  action: "importSettings";
  content: string;
};
export type ExportSettingsResponse = Result.Result<
  { content: string },
  SettingsExportError
>;
export type ImportSettingsResponse = Result.Result<
  Record<string, never>,
  SettingsImportError
>;

type DownloadImageResponse = Result.Result<Record<string, never>, string>;

type ChatGptAuthStateResponse = Result.Result<
  {
    status: "signedOut" | "pending" | "signedIn" | "failed";
    email: string | null;
    errorMessage: string | null;
  },
  string
>;
type ChatGptSignInResponse = Result.Result<Record<string, never>, string>;
type ChatGptSignOutResponse = Result.Result<
  { revokeConfirmed: boolean },
  string
>;

export type NotionAction = NotionRequest["action"];

export type NotionSuccessByAction = {
  notionCreateOption: NotionCreatedOption;
  notionCreatePage: NotionCreatePageResult;
  notionGetDatabaseSchema: NotionDatabaseSchema;
  notionListDatabases: NotionDatabaseList;
  notionMutateForm: NotionForm[];
  notionOverwritePage: NotionOverwritePageResult;
  notionReadForms: NotionForm[];
  notionResolveDestinations: NotionResolvedDestination[];
  notionTestConnection: NotionConnection;
};

export type NotionResponse<TAction extends NotionAction = NotionAction> =
  Result.Result<NotionSuccessByAction[TAction], NotionError>;

export type ChatGptAuthStateRequest = { action: "chatgptAuthState" };
export type ChatGptSignOutRequest = { action: "chatgptSignOut" };

type RuntimeRequest =
  | NotionRequest
  | BackgroundRequest
  | TestAiTokenRequest
  | { action: "summarizeEvent"; target: SummaryTarget }
  | OpenPopupPaneRequest
  | SearchBlocklistMutateRequest
  | DownloadImageRequest
  | ExportSettingsRequest
  | ImportSettingsRequest
  | { action: "downloadDebugLogs" }
  | { action: "clearDebugLogs" }
  | { action: "getDebugLogStats" }
  | { action: "getDebugLogs" }
  | ChatFollowUpRequest
  | ChatGptAuthStateRequest
  | ChatGptSignInRequest
  | ChatGptSignOutRequest;

type TestOpenAiTokenResponse = Result.Result<Record<string, never>, string>;
type DownloadDebugLogsResponse = Result.Result<Record<string, never>, string>;
type ClearDebugLogsResponse = Result.Result<Record<string, never>, string>;

type RuntimeResponse =
  | NotionResponse
  | RunContextActionResponse
  | SummarizeEventResponse
  | TestOpenAiTokenResponse
  | DownloadDebugLogsResponse
  | ClearDebugLogsResponse
  | ChatFollowUpResponse
  | ChatGptAuthStateResponse
  | ChatGptSignInResponse
  | ChatGptSignOutResponse
  | SearchBlocklistMutateResponse
  | DownloadImageResponse
  | ExportSettingsResponse
  | ImportSettingsResponse
  | { ok: true }
  | { ok: false; error: string }
  | {
      ok: true;
      logs: Array<{
        timestamp: string;
        level: string;
        context: string;
        message: string;
        data?: unknown;
      }>;
    }
  | {
      ok: true;
      entryCount: number;
      sizeBytes: number;
      sizeKB: string;
    };

export type RuntimeSendResponse = (response?: RuntimeResponse) => void;

type DebugLogAction =
  "downloadDebugLogs" | "clearDebugLogs" | "getDebugLogStats" | "getDebugLogs";

export type DebugLogRequest<TAction extends DebugLogAction> = {
  action: TAction;
};

export type SummarizeEventRequest = Extract<
  RuntimeRequest,
  { action: "summarizeEvent" }
>;
