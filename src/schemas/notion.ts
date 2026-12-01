import {
  array,
  boolean,
  check,
  custom,
  fallback,
  type InferOutput,
  integer,
  isoDate,
  isoTimestamp,
  literal,
  maxLength,
  maxValue,
  minValue,
  never,
  nonEmpty,
  nullish,
  number,
  object,
  optional,
  picklist,
  pipe,
  record,
  regex,
  safeInteger,
  strictObject,
  string,
  toLowerCase,
  transform,
  trim,
  union,
  uuid,
  variant,
} from "valibot";

export const NOTION_TEXT_LIMIT = 2000;
const NOTION_MULTI_SELECT_LIMIT = 100;
const HTTP_URL_PREFIX = /^https?:\/\//iu;
const NOTION_CONNECTION_ID = /^[a-f0-9]{64}$/u;
const ERROR_CODE = /^[a-z][a-z0-9_]{0,63}$/u;

const IdSchema = pipe(string(), nonEmpty());
const UuidSchema = pipe(string(), uuid(), toLowerCase());
const RevisionSchema = pipe(number(), safeInteger(), minValue(1));
const NamedPropertySchema = {
  id: IdSchema,
  name: string(),
};
const ApiObjectSchema = custom<Record<string, unknown>>(
  (value) =>
    typeof value === "object" && value !== null && !Array.isArray(value)
);
export const NotionDatabaseDestinationSchema = object({
  databaseId: UuidSchema,
  dataSourceId: UuidSchema,
});

export const NotionTextSchema = pipe(string(), maxLength(NOTION_TEXT_LIMIT));
export const NotionTitleSchema = pipe(
  NotionTextSchema,
  check(
    (title) =>
      title.trim().length > 0 && !title.includes("\n") && !title.includes("\r")
  )
);

function isWebUrl(value: string, secureOnly = false): boolean {
  if (value !== value.trim() || !HTTP_URL_PREFIX.test(value)) {
    return false;
  }

  try {
    const url = new URL(value);
    return (
      !(url.username || url.password) &&
      (!secureOnly || url.protocol === "https:")
    );
  } catch {
    return false;
  }
}

export const NotionWebUrlSchema = pipe(NotionTextSchema, check(isWebUrl));
const NotionPageUrlSchema = pipe(
  string(),
  check((value) => isWebUrl(value, true))
);

const TRAILING_DOT = /\.$/u;
const LOCAL_COVER_HOST =
  /(?:^|\.)(?:localhost|local|internal|invalid|test|example|onion|home\.arpa)$/iu;
const IPV4_HOST = /^(?:\d+\.){3}\d+$/u;

// IANA special-purpose ranges and multicast are unsuitable as external covers.
const NON_PUBLIC_IPV4_PREFIXES = [
  "0.0.0.0/8",
  "10.0.0.0/8",
  "100.64.0.0/10",
  "127.0.0.0/8",
  "169.254.0.0/16",
  "172.16.0.0/12",
  "192.0.0.0/24",
  "192.0.2.0/24",
  "192.88.99.0/24",
  "192.168.0.0/16",
  "198.18.0.0/15",
  "198.51.100.0/24",
  "203.0.113.0/24",
  "224.0.0.0/3",
].map((cidr) => {
  const [address, bits] = cidr.split("/");
  const start = ipv4Number(address);
  const end = start + 2 ** (32 - Number(bits));
  return { end, start };
});

function ipv4Number(host: string): number {
  return host
    .split(".")
    .reduce((value, octet) => value * 256 + Number(octet), 0);
}

function isPublicCoverHost(host: string): boolean {
  if (IPV4_HOST.test(host)) {
    const address = ipv4Number(host);
    return !NON_PUBLIC_IPV4_PREFIXES.some(
      ({ end, start }) => address >= start && address < end
    );
  }
  return host.includes(".") && !LOCAL_COVER_HOST.test(host);
}

export const NotionCoverUrlSchema = pipe(
  NotionTextSchema,
  check((value) => {
    if (!isWebUrl(value, true)) {
      return false;
    }
    const host = new URL(value).hostname.replace(TRAILING_DOT, "");
    return isPublicCoverHost(host);
  })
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

export const NotionDatabaseUrlSchema = pipe(
  string(),
  check((value) => {
    if (!isWebUrl(value, true)) {
      return false;
    }
    const url = new URL(value);
    return (
      !url.port &&
      (url.hostname === "app.notion.com" ||
        url.hostname === "notion.so" ||
        url.hostname === "www.notion.so" ||
        url.hostname.endsWith(".notion.site"))
    );
  })
);

const OptionSchema = object(NamedPropertySchema);
const StatusGroupsSchema = array(
  object({ ...NamedPropertySchema, option_ids: array(IdSchema) })
);
const WritablePropertyTypes = [
  "title",
  "url",
  "rich_text",
  "select",
  "multi_select",
  "status",
  "checkbox",
  "date",
] as const;

function propertyWithOptions<T extends "select" | "multi_select">(type: T) {
  return object({
    ...NamedPropertySchema,
    options: array(OptionSchema),
    type: literal(type),
  });
}

const NotionPropertySchema = variant("type", [
  object({
    ...NamedPropertySchema,
    type: picklist(["title", "url", "rich_text", "checkbox", "date"]),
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
    type: picklist(["title", "url", "rich_text", "select", "status", "date"]),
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

const ArticleFieldSources = [
  "page-title",
  "page-description",
  "author",
  "publication-date",
  "url",
  "fixed",
  "none",
] as const;

const NotionFieldSourceSchema = picklist(ArticleFieldSources);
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
      return ArticleFieldSources;
    case "date":
      return ["publication-date", "fixed", "none"];
    case "url":
      return ["url", "fixed", "none"];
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

const BookmarkFields = {
  ...NotionDatabaseDestinationSchema.entries,
  clipAction: literal("bookmark"),
  defaults: array(NotionPropertyValueSchema),
  defaultUrl: optional(NotionWebUrlSchema),
  id: UuidSchema,
  urlPropertyId: optional(IdSchema),
};
export const NOTION_FORM_SCHEMA_VERSION = 1;
const FormFields = {
  ...BookmarkFields,
  coverSource: optional(literal("main-image")),
  detectExistingPages: boolean(),
  fieldSources: optional(array(NotionFieldMappingSchema)),
  schemaVersion: literal(NOTION_FORM_SCHEMA_VERSION),
};
function hasValidAssignments({
  defaults,
  detectExistingPages,
  fieldSources = [],
  urlPropertyId,
}: {
  defaults: NotionPropertyValue[];
  detectExistingPages: boolean;
  fieldSources?: NotionFieldMapping[];
  urlPropertyId?: string;
}): boolean {
  if (detectExistingPages && !urlPropertyId) {
    return false;
  }
  const mappings = new Map(
    fieldSources.map((mapping) => [mapping.propertyId, mapping])
  );
  return (
    mappings.size === fieldSources.length &&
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

const NotionTestConnectionRequestSchema = strictObject({
  action: literal("notionTestConnection"),
  version: optional(literal(NOTION_PROTOCOL_VERSION)),
});
const NotionListDatabasesRequestSchema = strictObject({
  ...VersionedRequestFields,
  action: literal("notionListDatabases"),
});
const NotionGetDatabaseSchemaRequestSchema = strictObject({
  ...VersionedRequestFields,
  ...NotionDatabaseDestinationSchema.entries,
  action: literal("notionGetDatabaseSchema"),
  includeDatabaseUrl: optional(boolean()),
});
const NotionConnectionIdSchema = pipe(string(), regex(NOTION_CONNECTION_ID));
const NotionCreatePageRequestSchema = strictObject({
  ...VersionedRequestFields,
  ...NotionCreatePageInputSchema.entries,
  action: literal("notionCreatePage"),
  connectionId: NotionConnectionIdSchema,
  formId: UuidSchema,
  revision: RevisionSchema,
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
  ]),
});
const NotionReadFormsRequestSchema = strictObject({
  ...VersionedRequestFields,
  action: literal("notionReadForms"),
});
const NotionResolveDestinationsRequestSchema = strictObject({
  ...VersionedRequestFields,
  action: literal("notionResolveDestinations"),
  destinations: array(NotionDatabaseDestinationSchema),
});
export const NotionRequestSchema = variant("action", [
  NotionTestConnectionRequestSchema,
  NotionListDatabasesRequestSchema,
  NotionGetDatabaseSchemaRequestSchema,
  NotionCreatePageRequestSchema,
  NotionMutateFormRequestSchema,
  NotionReadFormsRequestSchema,
  NotionResolveDestinationsRequestSchema,
]);

export const NotionTestConnectionSuccessSchema = object({
  botId: UuidSchema,
  name: optional(string()),
});
const NotionDatabaseOptionSchema = object({
  ...NotionDatabaseDestinationSchema.entries,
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
  incomplete: boolean(),
  options: array(NotionDatabaseOptionSchema),
});
export const NotionGetDatabaseSchemaSuccessSchema = object({
  ...NotionDatabaseDestinationSchema.entries,
  databaseUrl: fallback(optional(NotionDatabaseUrlSchema), undefined),
  properties: array(NotionPropertySchema),
});
export const NotionCreatePageSuccessSchema = object({
  pageId: UuidSchema,
  url: NotionPageUrlSchema,
});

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
    "http",
  ]),
  message: optional(pipe(string(), maxLength(300))),
  propertyId: optional(IdSchema),
  retryAt: optional(pipe(string(), isoTimestamp())),
  status: optional(pipe(number(), integer(), minValue(100), maxValue(599))),
});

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
export type NotionConnection = InferOutput<
  typeof NotionTestConnectionSuccessSchema
>;
export type NotionCreatedPage = InferOutput<
  typeof NotionCreatePageSuccessSchema
>;
export type NotionCreatePageInput = InferOutput<
  typeof NotionCreatePageInputSchema
>;

export const NotionApiBotSchema = object({
  id: UuidSchema,
  name: nullish(string()),
  object: literal("user"),
  type: literal("bot"),
});

const SourceParentSchema = object({
  database_id: optional(UuidSchema),
  type: IdSchema,
});
export const NotionApiSearchSchema = object({
  has_more: boolean(),
  next_cursor: nullish(IdSchema),
  object: literal("list"),
  results: array(
    object({
      id: UuidSchema,
      in_trash: optional(boolean()),
      object: literal("data_source"),
      parent: optional(SourceParentSchema),
      title: optional(array(object({ plain_text: string() }))),
    })
  ),
});

const NotionApiParentSchema = object({
  block_id: optional(UuidSchema),
  page_id: optional(UuidSchema),
  type: IdSchema,
});
export const NotionApiBlockSchema = object({
  id: UuidSchema,
  in_trash: optional(boolean()),
  object: literal("block"),
  parent: NotionApiParentSchema,
});

export const NotionApiDatabaseSchema = object({
  data_sources: optional(
    array(object({ id: UuidSchema, name: optional(string()) }))
  ),
  id: UuidSchema,
  in_trash: optional(boolean()),
  object: literal("database"),
  parent: optional(NotionApiParentSchema),
  title: optional(array(object({ plain_text: string() }))),
  url: fallback(optional(NotionDatabaseUrlSchema), undefined),
});

export const NotionApiPageTitleSchema = object({
  id: UuidSchema,
  object: literal("page"),
  properties: record(
    string(),
    object({
      title: optional(array(object({ plain_text: string() }))),
      type: IdSchema,
    })
  ),
});

function simpleApiProperty<
  T extends "title" | "url" | "rich_text" | "checkbox" | "date",
>(type: T) {
  return pipe(
    object({
      ...NamedPropertySchema,
      [type]: ApiObjectSchema,
      type: literal(type),
    }),
    transform(({ id, name, type: propertyType }) => ({
      id,
      name,
      type: propertyType,
    }))
  );
}

const OptionsConfigSchema = object({ options: array(OptionSchema) });
const ApiPropertySchema = union([
  variant("type", [
    simpleApiProperty("title"),
    simpleApiProperty("url"),
    simpleApiProperty("rich_text"),
    simpleApiProperty("checkbox"),
    simpleApiProperty("date"),
    pipe(
      object({
        ...NamedPropertySchema,
        select: OptionsConfigSchema,
        type: literal("select"),
      }),
      transform(({ id, name, select, type }) => ({
        id,
        name,
        options: select.options,
        type,
      }))
    ),
    pipe(
      object({
        ...NamedPropertySchema,
        multi_select: OptionsConfigSchema,
        type: literal("multi_select"),
      }),
      transform(({ id, name, multi_select, type }) => ({
        id,
        name,
        options: multi_select.options,
        type,
      }))
    ),
    pipe(
      object({
        ...NamedPropertySchema,
        status: object({
          ...OptionsConfigSchema.entries,
          groups: fallback(optional(StatusGroupsSchema), undefined),
        }),
        type: literal("status"),
      }),
      transform(({ id, name, status, type }) => ({
        id,
        name,
        ...(status.groups && { groups: status.groups }),
        options: status.options,
        type,
      }))
    ),
  ]),
  pipe(
    object({ ...NamedPropertySchema, type: IdSchema }),
    check(
      ({ type }) =>
        !WritablePropertyTypes.some((supported) => supported === type)
    ),
    transform(() => null)
  ),
]);

export const NotionApiSourceSchema = object({
  id: UuidSchema,
  in_trash: boolean(),
  object: literal("data_source"),
  parent: SourceParentSchema,
  properties: pipe(
    ApiObjectSchema,
    transform((properties) => Object.values(properties)),
    array(ApiPropertySchema),
    transform((properties) =>
      properties.filter((property) => property !== null)
    )
  ),
});

export const NotionApiPageSchema = object({
  id: UuidSchema,
  object: literal("page"),
  parent: optional(
    object({
      data_source_id: optional(UuidSchema),
      type: IdSchema,
    })
  ),
  url: NotionPageUrlSchema,
});

export const NotionApiErrorSchema = object({
  additional_data: optional(
    object({ committed_resource_id: optional(UuidSchema) })
  ),
  code: pipe(string(), regex(ERROR_CODE)),
  message: string(),
  object: literal("error"),
  status: pipe(number(), integer(), minValue(400), maxValue(599)),
});
