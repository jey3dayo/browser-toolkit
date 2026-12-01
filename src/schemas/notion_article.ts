import { array, fallback, object, optional, string, unknown } from "valibot";

export const NotionArticleSnapshotSchema = object({
  descriptions: array(string()),
  icons: array(string()),
  metaAuthors: array(string()),
  ogImages: array(string()),
  publishedTimes: array(string()),
  structured: array(unknown()),
});

export const NotionStructuredArticleNodeSchema = object({
  "@graph": optional(unknown()),
  "@id": fallback(optional(string()), undefined),
  "@type": optional(unknown()),
  author: optional(unknown()),
  datePublished: fallback(optional(string()), undefined),
  image: optional(unknown()),
  mainEntity: optional(unknown()),
  mainEntityOfPage: optional(unknown()),
  url: fallback(optional(string()), undefined),
});

export const NotionStructuredNameSchema = object({ name: string() });
export const NotionStructuredImageSchema = object({
  contentUrl: optional(string()),
  url: optional(string()),
});

export const NotionStructuredReferenceSchema = object({
  "@id": fallback(optional(string()), undefined),
  url: fallback(optional(string()), undefined),
});
