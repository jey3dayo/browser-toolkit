import {
  array,
  type GenericSchema,
  type InferOutput,
  integer,
  literal,
  maxLength,
  number,
  optional,
  picklist,
  pipe,
  strictObject,
  string,
  variant,
} from "valibot";
import type {
  ChatFollowUpRequest,
  OpenPopupPaneRequest,
} from "@/background/runtime_types";
import type { BackgroundRequest } from "@/background/types";
import type { SummaryTarget } from "@/content-script-messages";
import type { DownloadImagePayload } from "@/image-zoom/download-url";
import { AI_PROVIDERS } from "@/schemas/provider";
import { SETTINGS_TRANSFER_MAX_BYTES } from "@/schemas/settings_transfer";

export const SummaryTargetSchema: GenericSchema<SummaryTarget> = strictObject({
  source: picklist(["selection", "page"]),
  text: string(),
  title: optional(string()),
  url: optional(string()),
});

export const RunContextActionRequestSchema: GenericSchema<BackgroundRequest> =
  strictObject({
    action: literal("runContextAction"),
    actionId: string(),
    source: optional(picklist(["popup", "contextMenu"])),
    tabId: pipe(number(), integer()),
    target: optional(SummaryTargetSchema),
  });

export const SummarizeEventRequestSchema = strictObject({
  action: literal("summarizeEvent"),
  target: SummaryTargetSchema,
}) satisfies GenericSchema<{ action: "summarizeEvent"; target: SummaryTarget }>;

export const ChatFollowUpRequestSchema = strictObject({
  action: literal("chatFollowUp"),
  context: string(),
  messages: array(
    strictObject({
      content: string(),
      role: picklist(["user", "assistant"]),
    })
  ),
}) satisfies GenericSchema<ChatFollowUpRequest>;

export const OpenPopupPaneRequestSchema = strictObject({
  action: literal("openPopupPane"),
  paneId: string(),
}) satisfies GenericSchema<OpenPopupPaneRequest>;

export const ExportSettingsRequestSchema = strictObject({
  action: literal("exportSettings"),
});

export const ImportSettingsRequestSchema = strictObject({
  action: literal("importSettings"),
  content: pipe(string(), maxLength(SETTINGS_TRANSFER_MAX_BYTES)),
});

export const DownloadImageRequestSchema = strictObject({
  action: literal("downloadImage"),
  url: string(),
}) satisfies GenericSchema<DownloadImagePayload>;

export const TestAiTokenRequestSchema = variant("action", [
  strictObject({
    action: literal("testAiToken"),
    provider: picklist(AI_PROVIDERS),
    token: optional(string()),
  }),
  strictObject({
    action: literal("testOpenAiToken"),
    token: optional(string()),
  }),
]);

export const ChatGptSignInRequestSchema = strictObject({
  action: literal("chatgptSignIn"),
});

export const GetDebugLogsRequestSchema = strictObject({
  action: literal("getDebugLogs"),
});

export const DownloadDebugLogsRequestSchema = strictObject({
  action: literal("downloadDebugLogs"),
});

export const ClearDebugLogsRequestSchema = strictObject({
  action: literal("clearDebugLogs"),
});

export const GetDebugLogStatsRequestSchema = strictObject({
  action: literal("getDebugLogStats"),
});

export const ChatGptAuthStateRequestSchema = strictObject({
  action: literal("chatgptAuthState"),
});

export const ChatGptSignOutRequestSchema = strictObject({
  action: literal("chatgptSignOut"),
});

export const SearchBlocklistMutateRequestSchema = variant("op", [
  strictObject({
    action: literal("searchBlocklistMutate"),
    op: literal("add"),
    pattern: string(),
  }),
  strictObject({
    action: literal("searchBlocklistMutate"),
    op: literal("remove"),
    ruleIds: array(string()),
  }),
  strictObject({
    action: literal("searchBlocklistMutate"),
    op: literal("update"),
    pattern: string(),
    ruleId: string(),
  }),
  strictObject({
    action: literal("searchBlocklistMutate"),
    op: literal("purgeCorrupted"),
  }),
]);

export type TestAiTokenRequest = InferOutput<typeof TestAiTokenRequestSchema>;
export type ChatGptSignInRequest = InferOutput<
  typeof ChatGptSignInRequestSchema
>;
export type SearchBlocklistMutateRequest = InferOutput<
  typeof SearchBlocklistMutateRequestSchema
>;
