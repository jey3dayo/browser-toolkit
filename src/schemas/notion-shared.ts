import {
  array,
  check,
  nonEmpty,
  object,
  pipe,
  string,
  toLowerCase,
  uuid,
} from "valibot";

const HTTP_URL_PREFIX = /^https?:\/\//iu;

export const ERROR_CODE = /^[a-z][a-z0-9_]{0,63}$/u;

export const IdSchema = pipe(string(), nonEmpty());
export const UuidSchema = pipe(string(), uuid(), toLowerCase());

export const NamedPropertySchema = {
  id: IdSchema,
  name: string(),
};

export function isWebUrl(value: string, secureOnly = false): boolean {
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

export const NotionPageUrlSchema = pipe(
  string(),
  check((value) => isWebUrl(value, true))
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

export const OptionSchema = object(NamedPropertySchema);
export const StatusGroupsSchema = array(
  object({ ...NamedPropertySchema, option_ids: array(IdSchema) })
);
export const WritablePropertyTypes = [
  "title",
  "url",
  "rich_text",
  "select",
  "multi_select",
  "status",
  "checkbox",
  "date",
  "number",
  "email",
  "phone_number",
  "files",
] as const;
