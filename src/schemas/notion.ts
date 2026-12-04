import {
  array,
  boolean,
  check,
  fallback,
  finite,
  type InferOutput,
  integer,
  isoDate,
  isoTimestamp,
  literal,
  maxLength,
  maxValue,
  minLength,
  minValue,
  never,
  nonEmpty,
  number,
  object,
  optional,
  picklist,
  pipe,
  regex,
  safeInteger,
  strictObject,
  string,
  transform,
  trim,
  union,
  variant,
} from "valibot";
import { NotionBlocksSchema } from "./notion_blocks";
import {
  ERROR_CODE,
  IdSchema,
  NamedPropertySchema,
  NotionDatabaseUrlSchema,
  NotionExternalFileUrlSchema,
  NotionPageUrlSchema,
  NotionTextSchema,
  NotionWebUrlSchema,
  OptionSchema,
  StatusGroupsSchema,
  UuidSchema,
  WritablePropertyTypes,
} from "./notion-shared";

// biome-ignore lint/performance/noBarrelFile: Keep the existing Notion schema import path.
export {
  NotionApiBlockSchema,
  NotionApiBotSchema,
  NotionApiDatabaseSchema,
  NotionApiErrorSchema,
  NotionApiPageQuerySchema,
  NotionApiPageSchema,
  NotionApiPageTitleSchema,
  NotionApiSearchSchema,
  NotionApiSourceSchema,
} from "./notion-api";
export {
  NOTION_TEXT_LIMIT,
  NotionDatabaseUrlSchema,
  NotionExternalFileUrlSchema,
  NotionTextSchema,
  NotionWebUrlSchema,
} from "./notion-shared";

const NOTION_MULTI_SELECT_LIMIT = 100;
const NOTION_OPTION_NAME_LIMIT = 100;
const NOTION_CONNECTION_ID = /^[a-f0-9]{64}$/u;

const RevisionSchema = pipe(number(), safeInteger(), minValue(1));
export const NotionDatabaseDestinationSchema = object({
  databaseId: UuidSchema,
  dataSourceId: UuidSchema,
});

export const NotionTitleSchema = pipe(
  NotionTextSchema,
  check(
    (title) =>
      title.trim().length > 0 && !title.includes("\n") && !title.includes("\r")
  )
);

export const NOTION_CONTACT_TEXT_LIMIT = 200;
const DECIMAL_NUMBER = /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/u;
export const NotionNumberSchema = pipe(
  string(),
  trim(),
  regex(DECIMAL_NUMBER),
  transform(Number),
  finite()
);
export const NotionContactTextSchema = pipe(
  string(),
  trim(),
  nonEmpty(),
  maxLength(NOTION_CONTACT_TEXT_LIMIT),
  check((value) => !(value.includes("\n") || value.includes("\r")))
);

export const NotionOptionNameSchema = pipe(
  string(),
  trim(),
  nonEmpty(),
  maxLength(NOTION_OPTION_NAME_LIMIT),
  check((name) => !name.includes(","))
);

export const NotionDateSchema = pipe(
  string(),
  isoDate(),
  check((value) => {
    const date = new Date(value);
    return (
      !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value
    );
  })
);
export const NotionMultiSelectSchema = pipe(
  array(IdSchema),
  maxLength(NOTION_MULTI_SELECT_LIMIT),
  check((ids) => new Set(ids).size === ids.length)
);

function propertyWithOptions<T extends "select" | "multi_select">(type: T) {
  return object({
    ...NamedPropertySchema,
    options: array(OptionSchema),
    type: literal(type),
  });
}

export const NotionPropertySchema = variant("type", [
  object({
    ...NamedPropertySchema,
    type: picklist([
      "title",
      "url",
      "rich_text",
      "checkbox",
      "date",
      "number",
      "email",
      "phone_number",
      "files",
    ]),
  }),
  propertyWithOptions("select"),
  propertyWithOptions("multi_select"),
  object({
    ...NamedPropertySchema,
    groups: optional(StatusGroupsSchema),
    options: array(OptionSchema),
    type: literal("status"),
  }),
]);

const NotionPropertyValueSchema = variant("type", [
  object({
    propertyId: IdSchema,
    type: picklist([
      "title",
      "url",
      "rich_text",
      "select",
      "status",
      "date",
      "number",
      "email",
      "phone_number",
      "files",
    ]),
    value: string(),
  }),
  object({
    propertyId: IdSchema,
    type: literal("multi_select"),
    value: array(string()),
  }),
  object({
    propertyId: IdSchema,
    type: literal("checkbox"),
    value: boolean(),
  }),
]);

export const NOTION_IMAGE_SOURCES = [
  "main-image",
  "author-avatar",
  "site-icon",
] as const;
const NotionImageSourceSchema = picklist(NOTION_IMAGE_SOURCES);
export type NotionImageSource = InferOutput<typeof NotionImageSourceSchema>;

export const NOTION_CLIP_ACTIONS = ["bookmark", "webpage-content"] as const;
const NotionClipActionSchema = picklist(NOTION_CLIP_ACTIONS);
export type NotionClipAction = InferOutput<typeof NotionClipActionSchema>;

export const NOTION_FORM_BLOCK_LIMIT = 20;
export const NOTION_FORM_BLOCK_TYPES = [
  "paragraph",
  "image",
  "divider",
  "bookmark",
] as const;
const FormBlockFields = {
  position: picklist(["before", "after"]),
};
export const NotionFormBlockTextSchema = pipe(
  NotionTextSchema,
  check((text) => text.trim().length > 0)
);
const NotionFormBlockSchema = union([
  strictObject({
    ...FormBlockFields,
    text: NotionFormBlockTextSchema,
    type: literal("paragraph"),
  }),
  strictObject({
    ...FormBlockFields,
    source: NotionImageSourceSchema,
    type: literal("image"),
  }),
  strictObject({
    ...FormBlockFields,
    source: literal("fixed"),
    type: literal("image"),
    url: NotionExternalFileUrlSchema,
  }),
  strictObject({ ...FormBlockFields, type: literal("divider") }),
  strictObject({
    ...FormBlockFields,
    source: literal("url"),
    type: literal("bookmark"),
  }),
  strictObject({
    ...FormBlockFields,
    source: literal("fixed"),
    type: literal("bookmark"),
    url: NotionWebUrlSchema,
  }),
]);
export type NotionFormBlock = InferOutput<typeof NotionFormBlockSchema>;

const NotionFormContentFields = {
  blocks: optional(
    pipe(
      array(NotionFormBlockSchema),
      minLength(1),
      maxLength(NOTION_FORM_BLOCK_LIMIT)
    )
  ),
  imageSource: optional(NotionImageSourceSchema),
};
const NotionFormContentSchema = strictObject(NotionFormContentFields);
export type NotionFormContent = InferOutput<typeof NotionFormContentSchema>;

export function notionFormContent(form: {
  content?: NotionFormContent;
}): NotionFormContent {
  return form.content ?? {};
}

const NotionFieldSourceSchema = picklist([
  "page-title",
  "page-description",
  "author",
  "publication-date",
  "url",
  ...NOTION_IMAGE_SOURCES,
  "fixed",
  "none",
  "at-save",
]);
export type NotionFieldSource = InferOutput<typeof NotionFieldSourceSchema>;

export function notionFieldSources(
  type: NotionProperty["type"]
): readonly NotionFieldSource[] {
  switch (type) {
    case "title":
      return [
        "page-title",
        "page-description",
        "author",
        "publication-date",
        "url",
        "fixed",
      ];
    case "rich_text":
      return [
        "page-title",
        "page-description",
        "author",
        "publication-date",
        "url",
        "fixed",
        "none",
      ];
    case "date":
      return ["publication-date", "fixed", "none"];
    case "url":
      return ["url", "fixed", "none"];
    case "files":
      return [...NOTION_IMAGE_SOURCES, "fixed", "none"];
    case "select":
    case "multi_select":
    case "status":
      return ["none", "fixed", "at-save"];
    default:
      return ["fixed", "none"];
  }
}

const NotionFieldMappingSchema = pipe(
  strictObject({
    propertyId: IdSchema,
    source: NotionFieldSourceSchema,
    type: picklist(WritablePropertyTypes),
  }),
  check(({ source, type }) => notionFieldSources(type).includes(source))
);
export type NotionFieldMapping = InferOutput<typeof NotionFieldMappingSchema>;

const NotionFieldSettingSchema = strictObject({
  hidden: optional(literal(true)),
  propertyId: IdSchema,
  required: optional(literal(true)),
});
export type NotionFieldSetting = InferOutput<typeof NotionFieldSettingSchema>;

const BookmarkFields = {
  ...NotionDatabaseDestinationSchema.entries,
  clipAction: literal("bookmark"),
  defaults: array(NotionPropertyValueSchema),
  defaultUrl: optional(NotionWebUrlSchema),
  id: UuidSchema,
  urlPropertyId: optional(IdSchema),
};
export const NOTION_FORM_SCHEMA_VERSION = 2;
const FormFields = {
  ...BookmarkFields,
  clipAction: NotionClipActionSchema,
  content: optional(NotionFormContentSchema),
  coverSource: optional(NotionImageSourceSchema),
  detectExistingPages: boolean(),
  fieldSettings: optional(array(NotionFieldSettingSchema)),
  fieldSources: optional(array(NotionFieldMappingSchema)),
  schemaVersion: literal(NOTION_FORM_SCHEMA_VERSION),
};
function hasValidFieldSettings(
  fieldSettings: NotionFieldSetting[],
  assignments: { propertyId: string; type: string }[],
  urlPropertyId?: string
): boolean {
  const assigned = new Set(
    assignments
      .filter(({ type }) => type !== "title")
      .map(({ propertyId }) => propertyId)
  );
  return (
    new Set(fieldSettings.map(({ propertyId }) => propertyId)).size ===
      fieldSettings.length &&
    fieldSettings.every(
      ({ propertyId }) =>
        propertyId !== urlPropertyId && assigned.has(propertyId)
    )
  );
}
function hasValidAssignments({
  defaults,
  detectExistingPages,
  fieldSettings = [],
  fieldSources = [],
  urlPropertyId,
}: {
  defaults: NotionPropertyValue[];
  detectExistingPages: boolean;
  fieldSettings?: NotionFieldSetting[];
  fieldSources?: NotionFieldMapping[];
  urlPropertyId?: string;
}): boolean {
  if (detectExistingPages && !urlPropertyId) {
    return false;
  }
  const mappings = new Map(
    fieldSources.map((mapping) => [mapping.propertyId, mapping])
  );
  const chosenAtSave = new Set(
    fieldSources
      .filter(({ source }) => source === "at-save")
      .map(({ propertyId }) => propertyId)
  );
  return (
    mappings.size === fieldSources.length &&
    !fieldSettings.some(
      ({ hidden, propertyId }) => hidden && chosenAtSave.has(propertyId)
    ) &&
    hasValidFieldSettings(
      fieldSettings,
      [...fieldSources, ...defaults],
      urlPropertyId
    ) &&
    fieldSources.filter(({ type }) => type === "title").length < 2 &&
    !(urlPropertyId && mappings.has(urlPropertyId)) &&
    defaults.every(({ propertyId, type }) => {
      const mapping = mappings.get(propertyId);
      return (
        !mapping ||
        (mapping.type === type &&
          (mapping.source === "fixed" ||
            ((type === "title" || type === "rich_text") &&
              mapping.source === "page-title")))
      );
    })
  );
}
const NotionFormInputSchema = pipe(
  strictObject(FormFields),
  check((form) => hasValidAssignments(form))
);
const NotionFormSchema = pipe(
  strictObject({ ...FormFields, revision: RevisionSchema }),
  check((form) => hasValidAssignments(form))
);
export const NotionFormsSchema = pipe(
  array(NotionFormSchema),
  check((forms) => new Set(forms.map(({ id }) => id)).size === forms.length)
);
export const NotionLastFormIdSchema = UuidSchema;
export const NOTION_SITE_FORMS_LIMIT = 50;
export const NOTION_SITE_HOST_MAX_LENGTH = 253;
const NOTION_SITE_HOST = /^[a-z0-9_-]+(?:\.[a-z0-9_-]+)*$/u;
function isCanonicalHostname(host: string): boolean {
  try {
    return new URL(`http://${host}/`).hostname === host;
  } catch {
    return false;
  }
}
export const NotionSiteHostSchema = pipe(
  string(),
  maxLength(NOTION_SITE_HOST_MAX_LENGTH),
  regex(NOTION_SITE_HOST),
  check(isCanonicalHostname)
);
export const NotionSiteFormSchema = strictObject({
  formId: UuidSchema,
  host: NotionSiteHostSchema,
  usedAt: pipe(number(), safeInteger(), minValue(0)),
});
export const NotionSiteFormsSchema = pipe(
  array(NotionSiteFormSchema),
  maxLength(NOTION_SITE_FORMS_LIMIT),
  check(
    (entries) =>
      new Set(entries.map(({ host }) => host)).size === entries.length
  )
);
export type NotionSiteForm = InferOutput<typeof NotionSiteFormSchema>;
const NotionFormV1Schema = pipe(
  strictObject({
    ...FormFields,
    content: optional(
      strictObject({ ...NotionFormContentFields, pageContent: boolean() })
    ),
    revision: RevisionSchema,
    schemaVersion: literal(1),
  }),
  check((form) => hasValidAssignments(form)),
  transform(({ clipAction, content, ...form }) => {
    const imageSource = content?.imageSource;
    const blocks = content?.blocks;
    return {
      ...form,
      clipAction: content?.pageContent === false ? "bookmark" : clipAction,
      ...(imageSource || blocks
        ? {
            content: {
              ...(imageSource && { imageSource }),
              ...(blocks && { blocks }),
            },
          }
        : {}),
      schemaVersion: NOTION_FORM_SCHEMA_VERSION,
    };
  })
);
const LegacyNotionFormSchema = object({
  ...BookmarkFields,
  destinationLabel: IdSchema,
  destinationLabelResolved: optional(literal(true)),
  name: pipe(string(), trim(), nonEmpty()),
  revision: RevisionSchema,
  schemaVersion: optional(never()),
});
export const MigratingNotionFormsSchema = pipe(
  array(
    union([
      NotionFormSchema,
      NotionFormV1Schema,
      pipe(
        LegacyNotionFormSchema,
        transform(
          ({
            name: _name,
            destinationLabel: _label,
            destinationLabelResolved: _resolved,
            schemaVersion: _version,
            ...form
          }) => ({
            ...form,
            detectExistingPages: false as const,
            schemaVersion: NOTION_FORM_SCHEMA_VERSION,
          })
        )
      ),
    ])
  ),
  NotionFormsSchema
);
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
  allowDuplicate: optional(literal(true)),
  blocks: optional(NotionBlocksSchema),
  connectionId: NotionConnectionIdSchema,
  formId: UuidSchema,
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

export const NOTION_EXISTING_PAGE_LIMIT = 5;
const NotionExistingPageSchema = object({
  pageId: UuidSchema,
  title: string(),
  url: NotionPageUrlSchema,
});
export const NotionExistingPagesSchema = object({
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

export type NotionForm = InferOutput<typeof NotionFormSchema>;
export type NotionFormInput = InferOutput<typeof NotionFormInputSchema>;
export type NotionProperty = InferOutput<typeof NotionPropertySchema>;
export type NotionPropertyValue = InferOutput<typeof NotionPropertyValueSchema>;
export type NotionRequest = InferOutput<typeof NotionRequestSchema>;
export type NotionError = InferOutput<typeof NotionErrorSchema>;
export type NotionDatabaseDestination = InferOutput<
  typeof NotionDatabaseDestinationSchema
>;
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
