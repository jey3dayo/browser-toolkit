import {
  array,
  boolean,
  fallback,
  type InferOutput,
  integer,
  isoTimestamp,
  literal,
  maxLength,
  maxValue,
  minLength,
  minValue,
  number,
  object,
  optional,
  picklist,
  pipe,
  regex,
  strictObject,
  string,
  trim,
  union,
  variant,
} from "valibot";
import { NotionBlocksSchema } from "./notion_blocks";
import {
  NotionFormInputSchema,
  NotionFormSchema,
  RevisionSchema,
} from "./notion_form";
import {
  NotionDatabaseDestinationSchema,
  NotionOptionNameSchema,
  NotionPropertySchema,
  NotionPropertyValueSchema,
} from "./notion_properties";
import {
  ERROR_CODE,
  IdSchema,
  NotionDatabaseUrlSchema,
  NotionDestinationIconSchema,
  NotionPageUrlSchema,
  NotionWebUrlSchema,
  UuidSchema,
} from "./notion-shared";

const NOTION_CONNECTION_ID = /^[a-f0-9]{64}$/u;

export const NotionCreatePageInputSchema = object({
  coverUrl: optional(string()),
  title: string(),
  titlePropertyId: optional(IdSchema),
  url: string(),
  values: array(NotionPropertyValueSchema),
});

export const NOTION_PROTOCOL_VERSION = 3;
const VersionedRequestFields = {
  version: literal(NOTION_PROTOCOL_VERSION),
};

const CachedReadFields = {
  allowStale: optional(literal(true)),
  refresh: optional(literal(true)),
};

const NotionTestConnectionRequestSchema = strictObject({
  action: literal("notionTestConnection"),
  version: optional(literal(NOTION_PROTOCOL_VERSION)),
});
export const NOTION_DESTINATION_QUERY_MAX_LENGTH = 100;
const NotionListDatabasesRequestSchema = strictObject({
  ...VersionedRequestFields,
  ...CachedReadFields,
  action: literal("notionListDatabases"),
  preview: optional(literal(true)),
  query: optional(
    pipe(
      string(),
      trim(),
      minLength(1),
      maxLength(NOTION_DESTINATION_QUERY_MAX_LENGTH)
    )
  ),
  settle: optional(literal(true)),
});
const NotionGetDatabaseSchemaRequestSchema = strictObject({
  ...VersionedRequestFields,
  ...CachedReadFields,
  ...NotionDatabaseDestinationSchema.entries,
  action: literal("notionGetDatabaseSchema"),
  background: optional(literal(true)),
  includeDatabaseUrl: optional(boolean()),
});
const NotionConnectionIdSchema = pipe(string(), regex(NOTION_CONNECTION_ID));
const NotionCreatePageRequestSchema = strictObject({
  ...VersionedRequestFields,
  ...NotionCreatePageInputSchema.entries,
  action: literal("notionCreatePage"),
  blocks: optional(NotionBlocksSchema),
  connectionId: NotionConnectionIdSchema,
  formId: UuidSchema,
  revision: RevisionSchema,
  sourceUrl: optional(NotionWebUrlSchema),
});
const NotionOverwritePageRequestSchema = strictObject({
  ...VersionedRequestFields,
  ...NotionCreatePageInputSchema.entries,
  action: literal("notionOverwritePage"),
  connectionId: NotionConnectionIdSchema,
  formId: UuidSchema,
  pageId: UuidSchema,
  revision: RevisionSchema,
  sourceUrl: optional(NotionWebUrlSchema),
});
const NotionMutateFormRequestSchema = strictObject({
  ...VersionedRequestFields,
  action: literal("notionMutateForm"),
  mutation: variant("operation", [
    strictObject({
      form: NotionFormInputSchema,
      operation: literal("create"),
    }),
    strictObject({ form: NotionFormSchema, operation: literal("update") }),
    strictObject({
      formId: UuidSchema,
      operation: literal("delete"),
      revision: RevisionSchema,
    }),
    strictObject({
      formIds: array(UuidSchema),
      operation: literal("reorder"),
    }),
  ]),
});
const NotionReadFormsRequestSchema = strictObject({
  ...VersionedRequestFields,
  action: literal("notionReadForms"),
});
const NotionResolveDestinationsRequestSchema = strictObject({
  ...VersionedRequestFields,
  ...CachedReadFields,
  action: literal("notionResolveDestinations"),
  background: optional(literal(true)),
  destinations: array(NotionDatabaseDestinationSchema),
});
const NotionCreateOptionRequestSchema = strictObject({
  ...VersionedRequestFields,
  ...NotionDatabaseDestinationSchema.entries,
  action: literal("notionCreateOption"),
  name: NotionOptionNameSchema,
  propertyId: IdSchema,
});
export const NotionRequestSchema = variant("action", [
  NotionTestConnectionRequestSchema,
  NotionListDatabasesRequestSchema,
  NotionGetDatabaseSchemaRequestSchema,
  NotionCreatePageRequestSchema,
  NotionOverwritePageRequestSchema,
  NotionMutateFormRequestSchema,
  NotionReadFormsRequestSchema,
  NotionResolveDestinationsRequestSchema,
  NotionCreateOptionRequestSchema,
]);

export const NotionErrorSchema = object({
  code: optional(pipe(string(), regex(ERROR_CODE))),
  kind: picklist([
    "token-missing",
    "storage",
    "invalid-request",
    "stale-form",
    "stale-connection",
    "unauthorized",
    "forbidden",
    "not-found",
    "conflict",
    "rate-limited",
    "overloaded",
    "validation",
    "network",
    "invalid-response",
    "unknown-outcome",
    "update-forbidden",
    "page-not-found",
    "unavailable-destination",
    "tab-changed",
    "superseded",
    "http",
  ]),
  message: optional(pipe(string(), maxLength(300))),
  propertyId: optional(IdSchema),
  rateLimitReason: optional(pipe(string(), regex(ERROR_CODE))),
  retryAt: optional(pipe(string(), isoTimestamp())),
  status: optional(pipe(number(), integer(), minValue(100), maxValue(599))),
  step: optional(literal("existing-pages")),
});

const NotionTimestampSchema = pipe(string(), isoTimestamp());
const NotionStaleSchema = object({
  error: optional(NotionErrorSchema),
  fetchedAt: NotionTimestampSchema,
});
export type NotionStale = InferOutput<typeof NotionStaleSchema>;

export const NotionTestConnectionSuccessSchema = object({
  botId: UuidSchema,
  name: optional(string()),
});
export const NotionDatabaseOptionSchema = object({
  ...NotionDatabaseDestinationSchema.entries,
  fetchedAt: optional(NotionTimestampSchema),
  icon: fallback(optional(NotionDestinationIconSchema), undefined),
  label: string(),
  parentLabel: optional(string()),
  sourceName: optional(string()),
  url: optional(NotionDatabaseUrlSchema),
});
const NotionResolvedDestinationSchema = object({
  ...NotionDatabaseOptionSchema.entries,
  connectionId: NotionConnectionIdSchema,
});
export type NotionResolvedDestination = InferOutput<
  typeof NotionResolvedDestinationSchema
>;
export const NotionResolvedDestinationsSchema = array(
  NotionResolvedDestinationSchema
);
export const NotionListDatabasesSuccessSchema = object({
  hasMore: optional(literal(true)),
  incomplete: boolean(),
  options: array(NotionDatabaseOptionSchema),
  resolving: optional(literal(true)),
  stale: optional(NotionStaleSchema),
});
export const NotionGetDatabaseSchemaSuccessSchema = object({
  ...NotionDatabaseDestinationSchema.entries,
  databaseUrl: fallback(optional(NotionDatabaseUrlSchema), undefined),
  properties: array(NotionPropertySchema),
  stale: optional(NotionStaleSchema),
});
export const NotionCreateOptionSuccessSchema = object({
  optionId: IdSchema,
  properties: array(NotionPropertySchema),
});
const NotionContentCountSchema = pipe(number(), integer(), minValue(0));
const NotionContentResultSchema = object({
  error: optional(NotionErrorSchema),
  saved: NotionContentCountSchema,
  total: NotionContentCountSchema,
});
export type NotionContentResult = InferOutput<typeof NotionContentResultSchema>;

export const NotionCreatePageSuccessSchema = object({
  content: optional(NotionContentResultSchema),
  pageId: UuidSchema,
  url: NotionPageUrlSchema,
});

export const NotionOverwritePageSuccessSchema = object({
  ...NotionCreatePageSuccessSchema.entries,
  update: optional(picklist(["none", "cover", "properties"])),
});

export const NOTION_EXISTING_PAGE_LIMIT = 5;
const NotionExistingPageSchema = object({
  pageId: UuidSchema,
  title: string(),
  url: NotionPageUrlSchema,
});
const NotionExistingPagesSchema = object({
  existing: pipe(
    array(NotionExistingPageSchema),
    minLength(1),
    maxLength(NOTION_EXISTING_PAGE_LIMIT)
  ),
  more: boolean(),
});
export const NotionCreatePageResultSchema = union([
  NotionCreatePageSuccessSchema,
  NotionExistingPagesSchema,
]);

export type NotionRequest = InferOutput<typeof NotionRequestSchema>;
export type NotionError = InferOutput<typeof NotionErrorSchema>;
export type NotionDatabaseOption = InferOutput<
  typeof NotionDatabaseOptionSchema
>;
export type NotionDatabaseSchema = InferOutput<
  typeof NotionGetDatabaseSchemaSuccessSchema
>;
export type NotionDatabaseList = InferOutput<
  typeof NotionListDatabasesSuccessSchema
>;
export type NotionConnection = InferOutput<
  typeof NotionTestConnectionSuccessSchema
>;
export type NotionCreatedPage = InferOutput<
  typeof NotionCreatePageSuccessSchema
>;
export type NotionOverwritePageResult = InferOutput<
  typeof NotionOverwritePageSuccessSchema
>;
export type NotionExistingPage = InferOutput<typeof NotionExistingPageSchema>;
export type NotionExistingPages = InferOutput<typeof NotionExistingPagesSchema>;
export type NotionCreatePageResult = InferOutput<
  typeof NotionCreatePageResultSchema
>;
export type NotionCreatedOption = InferOutput<
  typeof NotionCreateOptionSuccessSchema
>;
export type NotionCreatePageInput = InferOutput<
  typeof NotionCreatePageInputSchema
>;
