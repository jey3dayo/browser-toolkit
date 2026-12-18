import {
  array,
  check,
  fallback,
  type InferOutput,
  literal,
  maxLength,
  nonEmpty,
  object,
  optional,
  picklist,
  pipe,
  string,
  toLowerCase,
  uuid,
  variant,
} from "valibot";

const HTTP_URL_PREFIX = /^https?:\/\//iu;
const NOTION_EMOJI_LIMIT = 32;
const SINGLE_PICTOGRAPH = /^(?=\p{Emoji})\p{Extended_Pictographic}$/u;
const KEYCAP_EMOJI = /^[#*0-9]\uFE0F?\u20E3$/u;
const RGI_EMOJI_SOURCE = String.raw`^\p{RGI_Emoji}$`;
const RGI_EMOJI =
  "unicodeSets" in RegExp.prototype
    ? new RegExp(RGI_EMOJI_SOURCE, "v")
    : undefined;

export const NOTION_TEXT_LIMIT = 2000;

export const ERROR_CODE = /^[a-z][a-z0-9_]{0,63}$/u;

export const IdSchema = pipe(string(), nonEmpty());
export const UuidSchema = pipe(string(), uuid(), toLowerCase());

export const NamedPropertySchema = {
  id: IdSchema,
  name: string(),
};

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

export const NotionTextSchema = pipe(string(), maxLength(NOTION_TEXT_LIMIT));

export const NotionWebUrlSchema = pipe(NotionTextSchema, check(isWebUrl));

const TRAILING_DOT = /\.$/u;
const LOCAL_EXTERNAL_HOST =
  /(?:^|\.)(?:localhost|local|internal|invalid|test|example|onion|home\.arpa)$/iu;
const IPV4_HOST = /^(?:\d+\.){3}\d+$/u;

// IANA special-purpose ranges and multicast are unsuitable as external file URLs.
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

function isPublicExternalHost(host: string): boolean {
  if (IPV4_HOST.test(host)) {
    const address = ipv4Number(host);
    return !NON_PUBLIC_IPV4_PREFIXES.some(
      ({ end, start }) => address >= start && address < end
    );
  }
  return host.includes(".") && !LOCAL_EXTERNAL_HOST.test(host);
}

export const NotionExternalFileUrlSchema = pipe(
  NotionTextSchema,
  check((value) => {
    if (!isWebUrl(value, true)) {
      return false;
    }
    const host = new URL(value).hostname.replace(TRAILING_DOT, "");
    return isPublicExternalHost(host);
  })
);

export const NotionDestinationEmojiIconSchema = object({
  emoji: pipe(
    string(),
    maxLength(NOTION_EMOJI_LIMIT),
    check(
      (emoji) =>
        SINGLE_PICTOGRAPH.test(emoji) ||
        (RGI_EMOJI !== undefined &&
          (KEYCAP_EMOJI.test(emoji) || RGI_EMOJI.test(emoji)))
    )
  ),
  type: literal("emoji"),
});
const NotionDestinationExternalIconSchema = object({
  type: literal("external"),
  url: NotionExternalFileUrlSchema,
});
export const NotionDestinationIconSchema = variant("type", [
  NotionDestinationEmojiIconSchema,
  NotionDestinationExternalIconSchema,
]);
export type NotionDestinationIcon = InferOutput<
  typeof NotionDestinationIconSchema
>;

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

export const NOTION_OPTION_COLORS = [
  "default",
  "gray",
  "brown",
  "orange",
  "yellow",
  "green",
  "blue",
  "purple",
  "pink",
  "red",
] as const;
const NotionOptionColorSchema = picklist(NOTION_OPTION_COLORS);
export type NotionOptionColor = InferOutput<typeof NotionOptionColorSchema>;
export const OptionSchema = object({
  ...NamedPropertySchema,
  color: optional(fallback(NotionOptionColorSchema, "default")),
});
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
