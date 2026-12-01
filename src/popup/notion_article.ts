import { type InferOutput, is, safeParse } from "valibot";
import { NotionCoverUrlSchema, NotionDateSchema } from "@/schemas/notion";
import {
  NotionArticleSnapshotSchema,
  NotionStructuredArticleNodeSchema,
  NotionStructuredImageSchema,
  NotionStructuredNameSchema,
  NotionStructuredReferenceSchema,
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
    "@id",
    "@type",
    "author",
    "datePublished",
    "image",
    "mainEntity",
    "mainEntityOfPage",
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

type StructuredNode = InferOutput<typeof NotionStructuredArticleNodeSchema>;
const WEB_PAGE_TYPE = /^(?:https?:\/\/schema\.org\/)?[A-Za-z]*WebPage$/u;

function hasType(node: StructuredNode, pattern: RegExp): boolean {
  return list(node["@type"]).some(
    (type) => typeof type === "string" && pattern.test(type)
  );
}

function structuredNodes(scripts: unknown[]): StructuredNode[] {
  const pending = scripts.flatMap(list);
  const nodes: StructuredNode[] = [];
  for (const raw of pending) {
    const parsed = safeParse(NotionStructuredArticleNodeSchema, raw);
    if (parsed.success) {
      nodes.push(parsed.output);
      pending.push(
        ...list(parsed.output.mainEntity),
        ...list(parsed.output["@graph"])
      );
    }
  }
  return nodes;
}

function absoluteUrl(
  value: string | undefined,
  pageUrl: string
): string | undefined {
  if (!value?.trim()) {
    return undefined;
  }
  try {
    return new URL(value, pageUrl).href;
  } catch {
    return undefined;
  }
}

function referenceUrl(value: unknown, pageUrl: string): string | undefined {
  if (typeof value === "string") {
    return absoluteUrl(value, pageUrl);
  }
  const ref = safeParse(NotionStructuredReferenceSchema, value);
  return ref.success
    ? absoluteUrl(ref.output.url ?? ref.output["@id"], pageUrl)
    : undefined;
}

function pageEntities(nodes: StructuredNode[], pageUrl: string): unknown[] {
  return nodes
    .filter((node) => {
      if (!hasType(node, WEB_PAGE_TYPE)) {
        return false;
      }
      if (node.url) {
        return absoluteUrl(node.url, pageUrl) === pageUrl;
      }
      const id = absoluteUrl(node["@id"], pageUrl);
      return id === pageUrl || id === `${pageUrl}#webpage`;
    })
    .flatMap((node) => list(node.mainEntity));
}

function articleForEntity(
  entity: unknown,
  articles: StructuredNode[],
  pageUrl: string
) {
  const parsed = safeParse(NotionStructuredArticleNodeSchema, entity);
  if (parsed.success && hasType(parsed.output, ARTICLE_TYPE)) {
    return parsed.output;
  }
  const ref = referenceUrl(entity, pageUrl);
  if (!ref) {
    return;
  }
  const matches = articles.filter(
    (node) =>
      absoluteUrl(node["@id"], pageUrl) === ref ||
      absoluteUrl(node.url, pageUrl) === ref
  );
  return matches.length === 1 ? matches[0] : undefined;
}

function structuredArticle(scripts: unknown[], pageUrl: string) {
  const target = absoluteUrl(pageUrl, pageUrl);
  if (!target) {
    return;
  }
  const nodes = structuredNodes(scripts);
  const articles = nodes.filter((node) => hasType(node, ARTICLE_TYPE));
  const exact = articles.filter(
    (node) => absoluteUrl(node.url, target) === target
  );
  if (exact.length === 1) {
    return exact[0];
  }
  const primary = new Set(
    pageEntities(nodes, target)
      .map((entity) => articleForEntity(entity, articles, target))
      .filter(
        (node) =>
          node && (!node.url || absoluteUrl(node.url, target) === target)
      )
  );
  if (primary.size === 1) {
    return primary.values().next().value;
  }
  const linked = articles.filter(
    (node) =>
      !node.url &&
      (absoluteUrl(node["@id"], target) === target ||
        referenceUrl(node.mainEntityOfPage, target) === target)
  );
  return exact.length === 0 && primary.size === 0 && linked.length === 1
    ? linked[0]
    : undefined;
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

export function readNotionArticleMetadata(snapshot: unknown, pageUrl: string) {
  const parsed = safeParse(NotionArticleSnapshotSchema, snapshot);
  if (!parsed.success) {
    return;
  }
  const { descriptions, metaAuthors, ogImages, publishedTimes, structured } =
    parsed.output;
  const article = structuredArticle(structured, pageUrl);
  return {
    author: articleAuthor(article?.author) ?? metaAuthors[0],
    coverCandidates: [
      ...new Set(
        [...ogImages, ...imageUrls(article?.image)]
          .map((url) => resolveCover(url, pageUrl))
          .filter((url): url is string => Boolean(url))
      ),
    ],
    description: descriptions[0],
    publicationDate:
      publicationDate(article?.datePublished) ??
      publishedTimes.map(publicationDate).find(Boolean),
  };
}

const COVER_PROBE_TIMEOUT_MS = 1500;
const MAX_COVER_PROBES = 3;

export function canLoadNotionCover(url: string): Promise<boolean> {
  if (!is(NotionCoverUrlSchema, url)) {
    return Promise.resolve(false);
  }
  return new Promise((resolve) => {
    const image = new Image();
    function finish(loaded: boolean): void {
      clearTimeout(timeout);
      image.onload = null;
      image.onerror = null;
      if (!loaded) {
        image.removeAttribute("src");
      }
      resolve(loaded);
    }
    const timeout = setTimeout(() => finish(false), COVER_PROBE_TIMEOUT_MS);
    image.crossOrigin = "anonymous";
    image.referrerPolicy = "no-referrer";
    image.onload = () => finish(image.naturalWidth > 0);
    image.onerror = () => finish(false);
    image.src = url;
  });
}

async function firstLoadableCover([url, ...rest]: string[]): Promise<
  string | undefined
> {
  return url && !(await canLoadNotionCover(url))
    ? firstLoadableCover(rest)
    : url;
}

export function findNotionCover(
  candidates: string[]
): Promise<string | undefined> {
  return firstLoadableCover(candidates.slice(0, MAX_COVER_PROBES));
}
