import {
  array,
  boolean,
  check,
  type InferOutput,
  literal,
  maxLength,
  minValue,
  never,
  nonEmpty,
  number,
  object,
  optional,
  pipe,
  regex,
  safeInteger,
  strictObject,
  string,
  transform,
  trim,
  union,
} from "valibot";
import {
  NotionClipActionSchema,
  type NotionFieldMapping,
  NotionFieldMappingSchema,
  type NotionFieldSetting,
  NotionFieldSettingSchema,
  NotionFormContentFields,
  NotionFormContentSchema,
  NotionImageSourceSchema,
} from "./notion_form_content";
import {
  NotionDatabaseDestinationSchema,
  type NotionPropertyValue,
  NotionPropertyValueSchema,
} from "./notion_properties";
import { IdSchema, NotionWebUrlSchema, UuidSchema } from "./notion-shared";

export const RevisionSchema = pipe(number(), safeInteger(), minValue(1));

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
export const NotionFormInputSchema = pipe(
  strictObject(FormFields),
  check((form) => hasValidAssignments(form))
);
export const NotionFormSchema = pipe(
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

export type NotionForm = InferOutput<typeof NotionFormSchema>;
export type NotionFormInput = InferOutput<typeof NotionFormInputSchema>;
