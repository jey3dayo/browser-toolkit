import {
  array,
  boolean,
  check,
  custom,
  fallback,
  integer,
  literal,
  maxValue,
  minValue,
  nullish,
  number,
  object,
  optional,
  pipe,
  record,
  regex,
  string,
  transform,
  union,
  unknown,
  variant,
} from "valibot";
import {
  ERROR_CODE,
  IdSchema,
  NamedPropertySchema,
  NotionDatabaseUrlSchema,
  NotionDestinationEmojiIconSchema,
  NotionExternalFileUrlSchema,
  NotionPageUrlSchema,
  OptionSchema,
  StatusGroupsSchema,
  UuidSchema,
  WritablePropertyTypes,
} from "./notion-shared";

const ApiObjectSchema = custom<Record<string, unknown>>(
  (value) =>
    typeof value === "object" && value !== null && !Array.isArray(value)
);

const NotionApiDestinationIconSchema = union([
  NotionDestinationEmojiIconSchema,
  pipe(
    object({
      external: object({ url: NotionExternalFileUrlSchema }),
      type: literal("external"),
    }),
    transform(({ external }) => ({
      type: "external" as const,
      url: external.url,
    }))
  ),
]);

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
const NotionApiParentSchema = object({
  block_id: optional(UuidSchema),
  page_id: optional(UuidSchema),
  type: IdSchema,
});
export const NotionApiSearchSchema = object({
  has_more: boolean(),
  next_cursor: nullish(IdSchema),
  object: literal("list"),
  results: array(
    object({
      database_parent: fallback(optional(NotionApiParentSchema), undefined),
      icon: fallback(optional(NotionApiDestinationIconSchema), undefined),
      id: UuidSchema,
      in_trash: optional(boolean()),
      object: literal("data_source"),
      parent: optional(SourceParentSchema),
      properties: optional(unknown()),
      title: optional(array(object({ plain_text: string() }))),
    })
  ),
});

export const NotionApiBlockSchema = object({
  id: UuidSchema,
  in_trash: optional(boolean()),
  object: literal("block"),
  parent: NotionApiParentSchema,
});

export const NotionApiDatabaseSchema = object({
  data_sources: optional(
    array(
      object({
        icon: fallback(optional(NotionApiDestinationIconSchema), undefined),
        id: UuidSchema,
        name: optional(string()),
      })
    )
  ),
  icon: fallback(optional(NotionApiDestinationIconSchema), undefined),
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
  T extends
    | "title"
    | "url"
    | "rich_text"
    | "checkbox"
    | "date"
    | "number"
    | "email"
    | "phone_number"
    | "files",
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
    simpleApiProperty("number"),
    simpleApiProperty("email"),
    simpleApiProperty("phone_number"),
    simpleApiProperty("files"),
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

export const NotionApiPageQuerySchema = object({
  has_more: boolean(),
  next_cursor: nullish(string()),
  object: literal("list"),
  results: array(
    object({
      id: UuidSchema,
      in_trash: optional(boolean()),
      object: literal("page"),
      properties: record(
        string(),
        object({
          id: IdSchema,
          title: optional(array(object({ plain_text: string() }))),
          type: IdSchema,
          url: nullish(string()),
        })
      ),
      url: NotionPageUrlSchema,
    })
  ),
});

export const NotionApiErrorSchema = object({
  additional_data: optional(
    object({
      committed_resource_id: optional(UuidSchema),
      rate_limit_reason: fallback(
        optional(pipe(string(), regex(ERROR_CODE))),
        undefined
      ),
    })
  ),
  code: pipe(string(), regex(ERROR_CODE)),
  message: string(),
  object: literal("error"),
  status: pipe(number(), integer(), minValue(400), maxValue(599)),
});
