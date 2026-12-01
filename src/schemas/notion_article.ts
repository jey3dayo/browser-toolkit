import { array, fallback, object, optional, string, unknown } from "valibot";

export const NotionArticleSnapshotSchema = object({
  descriptions: array(string()),
  metaAuthors: array(string()),
  ogImages: array(string()),
  publishedTimes: array(string()),
  structured: array(unknown()),
});

export const NotionStructuredArticleNodeSchema = object({
  "@graph": optional(unknown()),
  "@type": optional(unknown()),
  author: optional(unknown()),
  datePublished: fallback(optional(string()), undefined),
  image: optional(unknown()),
  mainEntity: optional(unknown()),
});

export const NotionStructuredNameSchema = object({ name: string() });
export const NotionStructuredImageSchema = object({
  contentUrl: optional(string()),
  url: optional(string()),
});
