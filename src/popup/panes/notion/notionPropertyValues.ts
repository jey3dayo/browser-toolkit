import { is } from "valibot";
import { t } from "@/i18n";
import {
  NotionContactTextSchema,
  type NotionCreatePageInput,
  NotionDateSchema,
  NotionExternalFileUrlSchema,
  type NotionFieldSetting,
  NotionMultiSelectSchema,
  NotionNumberSchema,
  type NotionProperty,
  type NotionPropertyValue,
  NotionTextSchema,
  NotionTitleSchema,
  NotionWebUrlSchema,
} from "@/schemas/notion";
import { missingRequiredPropertyIds } from "@/utils/notion_field_settings";

export type NotionPropertyErrors = {
  cover?: string;
  title?: string;
  url?: string;
  properties: ReadonlyMap<string, string>;
};

export const EMPTY_NOTION_INPUT: NotionCreatePageInput = {
  title: "",
  url: "",
  values: [],
};

export function withCreatedOption(
  input: NotionCreatePageInput,
  property: NotionProperty,
  optionId: string
): NotionCreatePageInput {
  const rest = input.values.filter(
    ({ propertyId }) => propertyId !== property.id
  );
  if (property.type === "select") {
    return {
      ...input,
      values: [
        ...rest,
        { propertyId: property.id, type: "select", value: optionId },
      ],
    };
  }
  if (property.type === "multi_select") {
    const current = input.values.find(
      ({ propertyId }) => propertyId === property.id
    );
    const chosen = Array.isArray(current?.value) ? current.value : [];
    return {
      ...input,
      values: [
        ...rest,
        {
          propertyId: property.id,
          type: "multi_select",
          value: chosen.includes(optionId) ? chosen : [...chosen, optionId],
        },
      ],
    };
  }
  return input;
}

export function sameNotionInput(
  left: NotionCreatePageInput,
  right: NotionCreatePageInput
): boolean {
  const byProperty = (input: NotionCreatePageInput) =>
    input.values
      .filter(
        ({ value }) =>
          value !== "" && (!Array.isArray(value) || value.length > 0)
      )
      .map(({ propertyId, type, value }) => ({
        propertyId,
        type,
        value: Array.isArray(value) ? [...value].sort() : value,
      }))
      .sort((a, b) => a.propertyId.localeCompare(b.propertyId));
  return (
    (left.coverUrl ?? "") === (right.coverUrl ?? "") &&
    left.title === right.title &&
    left.url === right.url &&
    JSON.stringify(byProperty(left)) === JSON.stringify(byProperty(right))
  );
}

export function readNotionPropertyInput(
  values: NotionPropertyValue[],
  properties: NotionProperty[],
  urlPropertyId?: string,
  defaultUrl?: string
): {
  input: NotionCreatePageInput;
  review: Map<string, "column" | "choice">;
} {
  const titleId = properties.find((property) => property.type === "title")?.id;
  const title = values.find(
    (value) => value.propertyId === titleId && value.type === "title"
  )?.value;
  const url = values.find(
    (value) => value.propertyId === urlPropertyId && value.type === "url"
  )?.value;
  const byId = new Map(properties.map((property) => [property.id, property]));
  const review = new Map<string, "column" | "choice">();
  const additional = values.flatMap((entry) => {
    const property = byId.get(entry.propertyId);
    if (!property || property.type !== entry.type) {
      review.set(entry.propertyId, "column");
      return [];
    }
    if (entry.type === "title" || entry.propertyId === urlPropertyId) {
      return [];
    }
    if (entry.type === "multi_select" && property.type === "multi_select") {
      const options = new Set(property.options.map(({ id }) => id));
      const remaining = entry.value.filter((value) => options.has(value));
      if (remaining.length !== entry.value.length) {
        review.set(entry.propertyId, "choice");
      }
      return remaining.length > 0 ? [{ ...entry, value: remaining }] : [];
    }
    if (
      (entry.type === "select" || entry.type === "status") &&
      propertyError(property, entry)
    ) {
      review.set(entry.propertyId, "choice");
      return [];
    }
    return [entry];
  });
  const fallbackUrl = urlPropertyId ? "" : (defaultUrl ?? "");
  return {
    input: {
      title: typeof title === "string" ? title : "",
      url: typeof url === "string" ? url : fallbackUrl,
      values: additional,
    },
    review,
  };
}

export function toNotionFormDefaults(
  input: NotionCreatePageInput,
  properties: NotionProperty[],
  urlPropertyId?: string
): NotionPropertyValue[] {
  const defaults = input.values.filter(
    ({ value }) => value !== "" && (!Array.isArray(value) || value.length > 0)
  );
  const title = properties.find((property) => property.type === "title");
  if (title && input.title) {
    defaults.push({ propertyId: title.id, type: "title", value: input.title });
  }
  if (input.url && urlPropertyId) {
    defaults.push({ propertyId: urlPropertyId, type: "url", value: input.url });
  }
  return defaults;
}

function formattedTextError(
  type: "number" | "email" | "phone_number",
  value: string
): string | undefined {
  switch (type) {
    case "number":
      return is(NotionNumberSchema, value)
        ? undefined
        : t("notionPane.format.number");
    case "email":
      return is(NotionContactTextSchema, value)
        ? undefined
        : t("notionPane.format.email");
    default:
      return is(NotionContactTextSchema, value)
        ? undefined
        : t("notionPane.format.phone");
  }
}

function propertyError(
  property: NotionProperty | undefined,
  entry: NotionPropertyValue
): string | undefined {
  if (!property || property.type !== entry.type) {
    return t("notionPane.errors.validation");
  }
  const { type, value } = entry;
  if (value === "") {
    return undefined;
  }
  switch (type) {
    case "date":
      return is(NotionDateSchema, value)
        ? undefined
        : t("notionPane.format.date");
    case "url":
      return is(NotionWebUrlSchema, value)
        ? undefined
        : t("notionPane.format.url");
    case "number":
    case "email":
    case "phone_number":
      return formattedTextError(type, value);
    case "files":
      return is(NotionExternalFileUrlSchema, value)
        ? undefined
        : t("notionPane.format.files");
    case "rich_text":
      return is(NotionTextSchema, value)
        ? undefined
        : t("notionPane.format.text");
    case "select":
    case "status":
      return (property.type === "select" || property.type === "status") &&
        property.options.some((option) => option.id === value)
        ? undefined
        : t("notionPane.format.option");
    case "multi_select":
      return property.type === "multi_select" &&
        is(NotionMultiSelectSchema, value) &&
        value.every((id) => property.options.some((option) => option.id === id))
        ? undefined
        : t("notionPane.format.multiSelect");
    default:
      return undefined;
  }
}

export function validateNotionPropertyInput(
  input: NotionCreatePageInput,
  properties: NotionProperty[],
  required: boolean,
  fieldSettings?: readonly NotionFieldSetting[]
): NotionPropertyErrors {
  const byId = new Map(properties.map((property) => [property.id, property]));
  const errors = new Map<string, string>();
  for (const entry of input.values) {
    const error = propertyError(byId.get(entry.propertyId), entry);
    if (error) {
      errors.set(entry.propertyId, error);
    }
  }
  for (const propertyId of missingRequiredPropertyIds(
    properties,
    input.values,
    fieldSettings
  )) {
    if (!errors.has(propertyId)) {
      const type = byId.get(propertyId)?.type;
      errors.set(
        propertyId,
        t(
          type === "select" || type === "multi_select" || type === "status"
            ? "notionPane.requiredChoice"
            : "notionPane.requiredField"
        )
      );
    }
  }
  return {
    cover:
      input.coverUrl && !is(NotionExternalFileUrlSchema, input.coverUrl)
        ? t("notionPane.format.cover")
        : undefined,
    properties: errors,
    title:
      (required || input.title) && !is(NotionTitleSchema, input.title)
        ? t("notionPane.format.title")
        : undefined,
    url:
      (required || input.url) && !is(NotionWebUrlSchema, input.url)
        ? t("notionPane.format.url")
        : undefined,
  };
}
