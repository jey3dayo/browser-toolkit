import { is, safeParse } from "valibot";
import {
  NotionContactTextSchema,
  NotionDateSchema,
  NotionExternalFileUrlSchema,
  NotionMultiSelectSchema,
  NotionNumberSchema,
  type NotionProperty,
  type NotionPropertyValue,
  NotionTextSchema,
  NotionWebUrlSchema,
} from "@/schemas/notion";

export function textElement(content: string, url?: string) {
  return { text: { content, ...(url && { link: { url } }) }, type: "text" };
}
type OptionId = { id: string };
type ExternalFile = {
  name: string;
  type: "external";
  external: { url: string };
};
export type PropertyWrite =
  | { title: ReturnType<typeof textElement>[] }
  | { rich_text: ReturnType<typeof textElement>[] }
  | { url: string }
  | { select: OptionId }
  | { multi_select: OptionId[] }
  | { status: OptionId }
  | { checkbox: boolean }
  | { date: { start: string } }
  | { number: number }
  | { email: string }
  | { phone_number: string }
  | { files: ExternalFile[] };

function encodeFormattedText(
  type: "number" | "email" | "phone_number",
  value: string
): PropertyWrite | undefined {
  if (type === "number") {
    const parsed = safeParse(NotionNumberSchema, value);
    return parsed.success ? { number: parsed.output } : undefined;
  }
  const parsed = safeParse(NotionContactTextSchema, value);
  if (!parsed.success) {
    return undefined;
  }
  return type === "email"
    ? { email: parsed.output }
    : { phone_number: parsed.output };
}

const NOTION_FILE_NAME_LIMIT = 100;
const DANGLING_HIGH_SURROGATE = /[\uD800-\uDBFF]$/u;

function decodePathSegment(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

function externalFileName(url: URL): string {
  const segment = url.pathname.split("/").filter(Boolean).at(-1);
  const name = segment ? decodePathSegment(segment) : url.hostname;
  return name
    .slice(0, NOTION_FILE_NAME_LIMIT)
    .replace(DANGLING_HIGH_SURROGATE, "");
}

function encodeExternalFile(value: string): PropertyWrite | undefined {
  if (!is(NotionExternalFileUrlSchema, value)) {
    return undefined;
  }
  return {
    files: [
      {
        external: { url: value },
        name: externalFileName(new URL(value)),
        type: "external",
      },
    ],
  };
}

export function encodeProperty(
  property: NotionProperty,
  input: NotionPropertyValue
): PropertyWrite | undefined {
  const { type, value } = input;
  switch (type) {
    case "title":
      return undefined;
    case "rich_text":
      return is(NotionTextSchema, value)
        ? { rich_text: [textElement(value)] }
        : undefined;
    case "url":
      return is(NotionWebUrlSchema, value) ? { url: value } : undefined;
    case "date":
      return is(NotionDateSchema, value)
        ? { date: { start: value } }
        : undefined;
    case "checkbox":
      return { checkbox: value };
    case "number":
    case "email":
    case "phone_number":
      return encodeFormattedText(type, value);
    case "files":
      return encodeExternalFile(value);
    case "select":
      return property.type === "select" &&
        property.options.some(({ id }) => id === value)
        ? { select: { id: value } }
        : undefined;
    case "status":
      return property.type === "status" &&
        property.options.some(({ id }) => id === value)
        ? { status: { id: value } }
        : undefined;
    case "multi_select": {
      if (
        property.type !== "multi_select" ||
        !is(NotionMultiSelectSchema, value)
      ) {
        return undefined;
      }
      const options = new Set(property.options.map(({ id }) => id));
      return value.every((id) => options.has(id))
        ? { multi_select: value.map((id) => ({ id })) }
        : undefined;
    }
    default:
      return undefined;
  }
}
