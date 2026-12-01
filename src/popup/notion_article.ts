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

function documentUrl(value: string | undefined, pageUrl: string) {
  const href = absoluteUrl(value, pageUrl);
  if (!href) {
    return;
  }
  const url = new URL(href);
  url.hash = "";
  return url.href;
}

function articleForEntity(
  entity: unknown,
  nodes: StructuredNode[],
  pageUrl: string
): StructuredNode | undefined {
  const parsed = safeParse(NotionStructuredArticleNodeSchema, entity);
  const inline = parsed.success ? parsed.output : undefined;
  const inlineArticle =
    inline && hasType(inline, ARTICLE_TYPE) ? inline : undefined;
  const id = absoluteUrl(
    typeof entity === "string" ? entity : inline?.["@id"],
    pageUrl
  );
  const url = absoluteUrl(inline?.url, pageUrl);
  if (!(id || url)) {
    return inlineArticle;
  }
  const matches = nodes.filter((node) => {
    const hasDetails =
      node.url ||
      node.mainEntityOfPage ||
      node.author ||
      node.datePublished ||
      node.image;
    const matchesReference = id
      ? absoluteUrl(node["@id"], pageUrl) === id
      : absoluteUrl(node.url, pageUrl) === url;
    return (
      hasDetails &&
      matchesReference &&
      (hasType(node, ARTICLE_TYPE) ||
        (inlineArticle && node["@type"] === undefined))
    );
  });
  return matches.length === 1 ? matches[0] : inlineArticle;
}

function pageReferenceUrl(value: unknown, pageUrl: string) {
  if (typeof value === "string") {
    return documentUrl(value, pageUrl);
  }
  const ref = safeParse(NotionStructuredReferenceSchema, value);
  return ref.success
    ? (documentUrl(ref.output.url, pageUrl) ??
        absoluteUrl(ref.output["@id"], pageUrl))
    : undefined;
}

function isTargetWebPage(node: StructuredNode, target: string): boolean {
  if (!hasType(node, WEB_PAGE_TYPE)) {
    return false;
  }
  if (node.url) {
    return documentUrl(node.url, target) === target;
  }
  const id = absoluteUrl(node["@id"], target);
  return id === target || id === `${target}#webpage`;
}

function structuredArticle(scripts: unknown[], pageUrl: string) {
  const target = documentUrl(pageUrl, pageUrl);
  if (!target) {
    return;
  }
  const nodes = structuredNodes(scripts);
  const articles = nodes.filter((node) => hasType(node, ARTICLE_TYPE));
  const exact = articles.filter(
    (node) => documentUrl(node.url, target) === target
  );
  if (exact.length === 1) {
    return exact[0];
  }
  const primary = new Set(
    nodes
      .filter((node) => isTargetWebPage(node, target))
      .flatMap((node) => list(node.mainEntity))
      .map((entity) => articleForEntity(entity, nodes, target))
      .filter(
        (node) =>
          node && (!node.url || documentUrl(node.url, target) === target)
      )
  );
  if (primary.size === 1) {
    return primary.values().next().value;
  }
  const linked = articles.filter(
    (node) =>
      !node.url &&
      (absoluteUrl(node["@id"], target) === target ||
        pageReferenceUrl(node.mainEntityOfPage, target) === target)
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

const MAX_COVER_PROBES = 3;

export async function canLoadNotionCover(url: string): Promise<boolean> {
  if (!is(NotionCoverUrlSchema, url)) {
    return false;
  }

  const requested = new URL(url);
  requested.hash = "";
  try {
    const response = await fetch(requested.href, {
      cache: "no-store",
      credentials: "omit",
      redirect: "error",
      referrerPolicy: "no-referrer",
      signal: AbortSignal.timeout(1500),
    });
    const reader = response.body?.getReader();
    if (!reader) {
      return false;
    }
    try {
      return (
        response.ok &&
        !response.redirected &&
        response.url === requested.href &&
        Boolean(
          response.headers
            .get("Content-Type")
            ?.toLowerCase()
            .startsWith("image/")
        ) &&
        Boolean((await reader.read()).value?.byteLength)
      );
    } finally {
      await reader.cancel();
    }
  } catch {
    return false;
  }
}

async function firstLoadableCover(
  [url, ...rest]: string[],
  check: (url: string) => Promise<boolean>
): Promise<string | undefined> {
  return url && !(await check(url)) ? firstLoadableCover(rest, check) : url;
}

export function findNotionCover(
  candidates: string[],
  check: (url: string) => Promise<boolean>
): Promise<string | undefined> {
  return firstLoadableCover(candidates.slice(0, MAX_COVER_PROBES), check);
}
