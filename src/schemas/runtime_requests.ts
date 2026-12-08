import {
  array,
  type InferOutput,
  literal,
  optional,
  picklist,
  strictObject,
  string,
  variant,
} from "valibot";

export const TestAiTokenRequestSchema = strictObject({
  action: picklist(["testAiToken", "testOpenAiToken"]),
  token: optional(string()),
});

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
