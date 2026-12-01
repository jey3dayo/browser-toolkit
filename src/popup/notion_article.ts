import { is, safeParse } from "valibot";
import { NotionCoverUrlSchema, NotionDateSchema } from "@/schemas/notion";
import {
  NotionArticleSnapshotSchema,
  NotionStructuredArticleNodeSchema,
  NotionStructuredImageSchema,
  NotionStructuredNameSchema,
} from "@/schemas/notion_article";

export type NotionArticleMetadata = {
  author?: string;
  coverUrl?: string;
  description?: string;
  publicationDate?: string;
};

export function captureNotionArticle(expectedUrl: string) {
  if (location.href !== expectedUrl) {
    return null;
  }

  const metadata = (selector: string) =>
    Array.from(document.head?.querySelectorAll<HTMLMetaElement>(selector) ?? [])
      .map((element) => element.content.trim())
      .filter(Boolean);

  const structuredKeys = new Set([
    "",
    "@graph",
    "@type",
    "author",
    "datePublished",
    "image",
    "mainEntity",
    "name",
    "url",
    "contentUrl",
  ]);
  const readStructured = ({ textContent }: Element): unknown[] => {
    if (!textContent || textContent.length > 250_000) {
      return [];
    }
    try {
      const article: unknown = JSON.parse(textContent, (key, value: unknown) =>
        structuredKeys.has(key) || Number.isInteger(Number(key))
          ? value
          : undefined
      );
      return [article];
    } catch {
      return [];
    }
  };

  return {
    descriptions: [
      ...metadata('meta[property="og:description"]'),
      ...metadata('meta[name="description" i]'),
    ],
    metaAuthors: metadata('meta[name="author" i]'),
    ogImages: metadata('meta[property="og:image"]'),
    publishedTimes: metadata('meta[property="article:published_time"]'),
    structured: Array.from(
      document.querySelectorAll('script[type="application/ld+json"]')
    ).flatMap(readStructured),
  };
}

const TIMESTAMP_START = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/u;
const ARTICLE_TYPE =
  /^(?:(?:https?:\/\/schema\.org\/)?(?:[A-Za-z]*Article|BlogPosting|LiveBlogPosting|SocialMediaPosting|DiscussionForumPosting|Report))$/u;

function list(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [value];
}

function structuredArticle(scripts: unknown[]) {
  const pending = scripts.flatMap(list);
  for (const node of pending) {
    const parsed = safeParse(NotionStructuredArticleNodeSchema, node);
    if (!parsed.success) {
      continue;
    }
    const article = parsed.output;
    if (
      list(article["@type"]).some(
        (type) => typeof type === "string" && ARTICLE_TYPE.test(type)
      )
    ) {
      return article;
    }
    for (const child of [
      ...list(article.mainEntity),
      ...list(article["@graph"]),
    ]) {
      if (child) {
        pending.push(child);
      }
    }
  }
}

function articleAuthor(author: unknown): string | undefined {
  return (
    list(author)
      .flatMap((item) => {
        const name = safeParse(NotionStructuredNameSchema, item);
        return name.success && name.output.name.trim()
          ? [name.output.name.trim()]
          : [];
      })
      .join("、") || undefined
  );
}

function publicationDate(value: string | undefined): string | undefined {
  const text = value?.trim();
  const day = text?.slice(0, 10);
  if (!(text && is(NotionDateSchema, day))) {
    return undefined;
  }
  if (
    text !== day &&
    (!TIMESTAMP_START.test(text) || Number.isNaN(Date.parse(text)))
  ) {
    return undefined;
  }
  return day;
}

function imageUrls(image: unknown): string[] {
  return list(image).flatMap((value) => {
    if (typeof value === "string") {
      return [value];
    }
    const parsed = safeParse(NotionStructuredImageSchema, value);
    if (!parsed.success) {
      return [];
    }
    return [parsed.output.contentUrl, parsed.output.url].filter(
      (url): url is string => Boolean(url)
    );
  });
}

function resolveCover(value: string, pageUrl: string): string | undefined {
  const text = value.trim();
  if (!text) {
    return undefined;
  }
  try {
    const url = new URL(text, pageUrl).href;
    return is(NotionCoverUrlSchema, url) ? url : undefined;
  } catch {
    return undefined;
  }
}

export function readNotionArticleMetadata(
  snapshot: unknown,
  pageUrl: string
): NotionArticleMetadata {
  const parsed = safeParse(NotionArticleSnapshotSchema, snapshot);
  if (!parsed.success) {
    return {};
  }
  const { descriptions, metaAuthors, ogImages, publishedTimes, structured } =
    parsed.output;
  const article = structuredArticle(structured);
  return {
    author: articleAuthor(article?.author) ?? metaAuthors[0],
    coverUrl: [...ogImages, ...imageUrls(article?.image)]
      .map((url) => resolveCover(url, pageUrl))
      .find(Boolean),
    description: descriptions[0],
    publicationDate:
      publicationDate(article?.datePublished) ??
      publishedTimes.map(publicationDate).find(Boolean),
  };
}
