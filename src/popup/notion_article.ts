import { type InferOutput, is, safeParse } from "valibot";
import {
  NotionDateSchema,
  NotionExternalFileUrlSchema,
  type NotionImageSource,
} from "@/schemas/notion";
import {
  NotionArticleSnapshotSchema,
  NotionStructuredArticleNodeSchema,
  NotionStructuredImageSchema,
  NotionStructuredNameSchema,
  NotionStructuredReferenceSchema,
} from "@/schemas/notion_article";

export type NotionArticleMetadata = {
  author?: string;
  description?: string;
  images?: Partial<Record<NotionImageSource, string>>;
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

  const iconLinks = (selector: string) =>
    Array.from(document.head?.querySelectorAll<HTMLLinkElement>(selector) ?? [])
      .filter((element) => element.getAttribute("href")?.trim())
      .map((element) => element.href);

  return {
    descriptions: [
      ...metadata('meta[property="og:description"]'),
      ...metadata('meta[name="description" i]'),
    ],
    icons: [
      ...iconLinks('link[rel~="icon" i]'),
      ...iconLinks(
        'link[rel="apple-touch-icon" i], link[rel="apple-touch-icon-precomposed" i]'
      ),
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

function structuredNodeKey(node: StructuredNode, pageUrl: string) {
  const id = absoluteUrl(node["@id"], pageUrl);
  if (!id) {
    return;
  }
  return JSON.stringify({ ...node, "@id": id }, (_key, value: unknown) =>
    value && typeof value === "object" && !Array.isArray(value)
      ? Object.fromEntries(
          Object.entries(value).sort(([left], [right]) =>
            left.localeCompare(right)
          )
        )
      : value
  );
}

function structuredNodes(
  scripts: unknown[],
  pageUrl: string
): StructuredNode[] {
  const pending = scripts.flatMap(list);
  const nodes: StructuredNode[] = [];
  const seen = new Set<string>();
  for (const raw of pending) {
    const parsed = safeParse(NotionStructuredArticleNodeSchema, raw);
    if (!parsed.success) {
      continue;
    }
    const node = parsed.output;
    const key = structuredNodeKey(node, pageUrl);
    if (key !== undefined) {
      if (seen.has(key)) {
        continue;
      }
      seen.add(key);
    }
    nodes.push(node);
    pending.push(...list(node.mainEntity), ...list(node["@graph"]));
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

function hasArticleDetails(node: StructuredNode): boolean {
  return Boolean(
    node.url ||
      node.mainEntityOfPage ||
      node.author ||
      node.datePublished ||
      node.image
  );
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
  const inlineDetails =
    inlineArticle && hasArticleDetails(inlineArticle)
      ? inlineArticle
      : undefined;
  const id = absoluteUrl(
    typeof entity === "string" ? entity : inline?.["@id"],
    pageUrl
  );
  const url = absoluteUrl(inline?.url, pageUrl);
  if (!(id || url)) {
    return inlineDetails;
  }
  const matches = nodes.filter((node) => {
    const matchesReference = id
      ? absoluteUrl(node["@id"], pageUrl) === id
      : absoluteUrl(node.url, pageUrl) === url;
    return (
      matchesReference &&
      hasArticleDetails(node) &&
      (hasType(node, ARTICLE_TYPE) ||
        (inlineArticle && node["@type"] === undefined))
    );
  });
  return matches.length === 1 ? matches[0] : inlineDetails;
}

type ArticleTarget = { tabUrl: string; documentHref: string };

function matchesTabUrl(
  value: string | undefined,
  target: ArticleTarget
): boolean {
  const url = absoluteUrl(value, target.documentHref);
  return url === target.tabUrl || url === target.documentHref;
}

function isTargetWebPage(node: StructuredNode, target: ArticleTarget): boolean {
  if (node.url) {
    return matchesTabUrl(node.url, target);
  }
  return (
    matchesTabUrl(node["@id"], target) ||
    absoluteUrl(node["@id"], target.documentHref) ===
      `${target.documentHref}#webpage`
  );
}

function matchesPageReference(
  value: unknown,
  webPages: StructuredNode[],
  target: ArticleTarget
): boolean {
  const ref = safeParse(
    NotionStructuredReferenceSchema,
    typeof value === "string" ? { "@id": value } : value
  );
  if (ref.issues) {
    return false;
  }
  if (ref.output.url) {
    return matchesTabUrl(ref.output.url, target);
  }
  const id = absoluteUrl(ref.output["@id"], target.documentHref);
  if (!id) {
    return false;
  }
  const pages = webPages.filter(
    (node) => absoluteUrl(node["@id"], target.documentHref) === id
  );
  return pages.length > 0
    ? pages.every((node) => isTargetWebPage(node, target))
    : matchesTabUrl(id, target);
}

function structuredArticle(scripts: unknown[], pageUrl: string) {
  const tabUrl = absoluteUrl(pageUrl, pageUrl);
  if (!tabUrl) {
    return;
  }
  const documentAddress = new URL(tabUrl);
  documentAddress.hash = "";
  const target = { documentHref: documentAddress.href, tabUrl };
  const nodes = structuredNodes(scripts, target.documentHref);
  const webPages = nodes.filter((node) => hasType(node, WEB_PAGE_TYPE));
  const primary = new Set(
    webPages
      .filter((node) => isTargetWebPage(node, target))
      .flatMap((node) => list(node.mainEntity))
      .map((entity) => articleForEntity(entity, nodes, target.documentHref))
      .filter((node) => node && (!node.url || matchesTabUrl(node.url, target)))
  );
  if (primary.size === 1) {
    return primary.values().next().value;
  }
  const articles = nodes.filter((node) => hasType(node, ARTICLE_TYPE));
  const exact = articles.filter((node) => matchesTabUrl(node.url, target));
  if (exact.length === 1) {
    return exact[0];
  }
  if (exact.length > 0 || primary.size > 0) {
    return;
  }
  const linked = articles.filter(
    (node) =>
      !node.url &&
      (matchesTabUrl(node["@id"], target) ||
        matchesPageReference(node.mainEntityOfPage, webPages, target))
  );
  return linked.length === 1 ? linked[0] : undefined;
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

function resolveImageUrl(value: string, pageUrl: string): string | undefined {
  const text = value.trim();
  if (!text) {
    return undefined;
  }
  try {
    const url = new URL(text, pageUrl).href;
    return is(NotionExternalFileUrlSchema, url) ? url : undefined;
  } catch {
    return undefined;
  }
}

function firstImageUrl(
  candidates: string[],
  pageUrl: string
): string | undefined {
  return candidates.map((url) => resolveImageUrl(url, pageUrl)).find(Boolean);
}

function authorImageCandidates(
  author: unknown,
  nodes: StructuredNode[],
  documentHref: string
): string[] {
  const parsed = safeParse(NotionStructuredArticleNodeSchema, author);
  const inline = parsed.success ? parsed.output : undefined;
  const reference = absoluteUrl(
    typeof author === "string" ? author : inline?.["@id"],
    documentHref
  );
  const referenced = reference
    ? nodes
        .filter((node) => absoluteUrl(node["@id"], documentHref) === reference)
        .flatMap((node) => imageUrls(node.image))
    : [];
  return [...imageUrls(inline?.image), ...referenced];
}

function authorAvatarUrl(
  article: StructuredNode | undefined,
  scripts: unknown[],
  pageUrl: string
): string | undefined {
  const tabUrl = absoluteUrl(pageUrl, pageUrl);
  if (!(article && tabUrl)) {
    return undefined;
  }
  const address = new URL(tabUrl);
  address.hash = "";
  const nodes = structuredNodes(scripts, address.href);
  for (const author of list(article.author)) {
    const url = firstImageUrl(
      authorImageCandidates(author, nodes, address.href),
      pageUrl
    );
    if (url) {
      return url;
    }
  }
  return undefined;
}

export function readNotionArticleMetadata(
  snapshot: unknown,
  pageUrl: string
): NotionArticleMetadata | undefined {
  const parsed = safeParse(NotionArticleSnapshotSchema, snapshot);
  if (!parsed.success) {
    return;
  }
  const {
    descriptions,
    icons,
    metaAuthors,
    ogImages,
    publishedTimes,
    structured,
  } = parsed.output;
  const article = structuredArticle(structured, pageUrl);
  const mainImage = firstImageUrl(
    [...ogImages, ...imageUrls(article?.image)],
    pageUrl
  );
  const authorAvatar = authorAvatarUrl(article, structured, pageUrl);
  const siteIcon = firstImageUrl(icons, pageUrl);
  return {
    author: articleAuthor(article?.author) ?? metaAuthors[0],
    description: descriptions[0],
    images: {
      ...(mainImage && { "main-image": mainImage }),
      ...(authorAvatar && { "author-avatar": authorAvatar }),
      ...(siteIcon && { "site-icon": siteIcon }),
    },
    publicationDate:
      publicationDate(article?.datePublished) ??
      publishedTimes.map(publicationDate).find(Boolean),
  };
}
