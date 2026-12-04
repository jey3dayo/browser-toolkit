import {
  array,
  check,
  type InferOutput,
  literal,
  maxLength,
  minLength,
  optional,
  picklist,
  pipe,
  strictObject,
  union,
} from "valibot";
import type { NotionProperty } from "./notion_properties";
import {
  IdSchema,
  NotionExternalFileUrlSchema,
  NotionTextSchema,
  NotionWebUrlSchema,
  WritablePropertyTypes,
} from "./notion-shared";

export const NOTION_IMAGE_SOURCES = [
  "main-image",
  "author-avatar",
  "site-icon",
] as const;
export const NotionImageSourceSchema = picklist(NOTION_IMAGE_SOURCES);
export type NotionImageSource = InferOutput<typeof NotionImageSourceSchema>;

export const NOTION_CLIP_ACTIONS = ["bookmark", "webpage-content"] as const;
export const NotionClipActionSchema = picklist(NOTION_CLIP_ACTIONS);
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

export const NotionFormContentFields = {
  blocks: optional(
    pipe(
      array(NotionFormBlockSchema),
      minLength(1),
      maxLength(NOTION_FORM_BLOCK_LIMIT)
    )
  ),
  imageSource: optional(NotionImageSourceSchema),
};
export const NotionFormContentSchema = strictObject(NotionFormContentFields);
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

export const NotionFieldMappingSchema = pipe(
  strictObject({
    propertyId: IdSchema,
    source: NotionFieldSourceSchema,
    type: picklist(WritablePropertyTypes),
  }),
  check(({ source, type }) => notionFieldSources(type).includes(source))
);
export type NotionFieldMapping = InferOutput<typeof NotionFieldMappingSchema>;

export const NotionFieldSettingSchema = strictObject({
  hidden: optional(literal(true)),
  propertyId: IdSchema,
  required: optional(literal(true)),
});
export type NotionFieldSetting = InferOutput<typeof NotionFieldSettingSchema>;
