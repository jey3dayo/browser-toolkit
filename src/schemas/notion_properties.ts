import {
  array,
  boolean,
  check,
  finite,
  type InferOutput,
  isoDate,
  literal,
  maxLength,
  nonEmpty,
  object,
  optional,
  picklist,
  pipe,
  regex,
  string,
  transform,
  trim,
  variant,
} from "valibot";
import {
  IdSchema,
  NamedPropertySchema,
  NotionTextSchema,
  OptionSchema,
  StatusGroupsSchema,
  UuidSchema,
} from "./notion-shared";

const NOTION_MULTI_SELECT_LIMIT = 100;
const NOTION_OPTION_NAME_LIMIT = 100;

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

export const NotionPropertyValueSchema = variant("type", [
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

export type NotionProperty = InferOutput<typeof NotionPropertySchema>;
export type NotionPropertyValue = InferOutput<typeof NotionPropertyValueSchema>;
export type NotionDatabaseDestination = InferOutput<
  typeof NotionDatabaseDestinationSchema
>;
