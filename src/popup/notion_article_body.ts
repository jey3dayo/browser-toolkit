import type { NotionArticleBodyNode } from "@/schemas/notion_article_body";

export function captureNotionArticleBody(expectedUrl: string) {
  if (location.href !== expectedUrl) {
    return null;
  }

  const MIN_BODY_LENGTH = 200;
  const MIN_PARAGRAPH_LENGTH = 25;
  const MIN_IMAGE_SIDE = 40;
  const MAX_NODES = 5000;
  const MAX_TEXT_LENGTH = 200_000;
  const MAX_DEPTH = 40;
  const EXCLUDED_TAGS = new Set([
    "script",
    "style",
    "noscript",
    "template",
    "nav",
    "aside",
    "footer",
    "form",
    "button",
    "input",
    "select",
    "textarea",
    "iframe",
    "svg",
    "math",
    "canvas",
    "video",
    "audio",
    "object",
    "embed",
    "dialog",
  ]);
  const EXCLUDED_ROLES = new Set(["navigation", "complementary"]);
  const LANGUAGE_PREFIXES = ["language-", "lang-"];

  const isElement = (node: Node): node is Element => node.nodeType === 1;
  const isImage = (element: Element): element is HTMLImageElement =>
    element.localName === "img";
  const isAnchor = (element: Element): element is HTMLAnchorElement =>
    element.localName === "a";

  const isExcluded = (element: Element): boolean => {
    if (EXCLUDED_TAGS.has(element.localName)) {
      return true;
    }
    const roles = (element.getAttribute("role") ?? "").toLowerCase().split(" ");
    if (
      roles.some((role) => EXCLUDED_ROLES.has(role)) ||
      element.hasAttribute("hidden") ||
      element.getAttribute("aria-hidden") === "true"
    ) {
      return true;
    }
    const style = getComputedStyle(element);
    return style.display === "none" || style.visibility === "hidden";
  };

  const excludedCache = new WeakMap<Element, boolean>();
  const isInsideExcluded = (element: Element): boolean => {
    const cached = excludedCache.get(element);
    if (cached !== undefined) {
      return cached;
    }
    const parent = element.parentElement;
    const result =
      isExcluded(element) || (parent ? isInsideExcluded(parent) : false);
    excludedCache.set(element, result);
    return result;
  };

  const visibleText = (node: Node): string => {
    if (!isElement(node)) {
      return node.nodeType === 3 ? (node.textContent ?? "") : "";
    }
    if (isInsideExcluded(node)) {
      return "";
    }
    return Array.from(node.childNodes, visibleText).join("");
  };
  const visibleLength = (element: Element): number => {
    let length = 0;
    let pendingSpace = false;
    for (const char of visibleText(element)) {
      if (char.trim() === "") {
        pendingSpace = length > 0;
        continue;
      }
      length += pendingSpace ? char.length + 1 : char.length;
      pendingSpace = false;
    }
    return length;
  };

  const longestCandidate = (selector: string): Element | undefined => {
    let longest: Element | undefined;
    let longestLength = MIN_BODY_LENGTH - 1;
    for (const element of Array.from(document.querySelectorAll(selector))) {
      if (isInsideExcluded(element)) {
        continue;
      }
      const length = visibleLength(element);
      if (length > longestLength) {
        longest = element;
        longestLength = length;
      }
    }
    return longest;
  };

  const densestParagraphParent = (): Element | undefined => {
    const scores = new Map<Element, number>();
    const addScore = (element: Element | null, score: number) => {
      if (element) {
        scores.set(element, (scores.get(element) ?? 0) + score);
      }
    };
    for (const paragraph of Array.from(
      document.body?.querySelectorAll("p") ?? []
    )) {
      if (isInsideExcluded(paragraph)) {
        continue;
      }
      const length = visibleLength(paragraph);
      if (length >= MIN_PARAGRAPH_LENGTH) {
        addScore(paragraph.parentElement, length);
        addScore(paragraph.parentElement?.parentElement ?? null, length / 2);
      }
    }
    let best: Element | undefined;
    let bestScore = 0;
    for (const [element, score] of scores) {
      if (score > bestScore) {
        best = element;
        bestScore = score;
      }
    }
    return best && visibleLength(best) >= MIN_BODY_LENGTH ? best : undefined;
  };

  const findRoot = (): Element | undefined =>
    longestCandidate('[itemprop~="articleBody"]') ??
    longestCandidate("article") ??
    longestCandidate('main, [role="main"]') ??
    densestParagraphParent();

  const root = findRoot();
  if (!root) {
    return { nodes: [], truncated: false };
  }

  let nodeCount = 0;
  let textLength = 0;
  let truncated = false;
  let stopped = false;

  const reserveNode = (): boolean => {
    if (nodeCount >= MAX_NODES) {
      truncated = true;
      stopped = true;
      return false;
    }
    nodeCount += 1;
    return true;
  };

  const fitText = (text: string): string => {
    const remaining = MAX_TEXT_LENGTH - textLength;
    if (text.length <= remaining) {
      textLength += text.length;
      return text;
    }
    truncated = true;
    stopped = true;
    const lastUnit = text.charCodeAt(remaining - 1);
    const end =
      lastUnit >= 0xd8_00 && lastUnit <= 0xdb_ff ? remaining - 1 : remaining;
    textLength += end;
    return text.slice(0, Math.max(end, 0));
  };

  const isTinyImage = (image: HTMLImageElement): boolean => {
    const width = image.naturalWidth || image.width;
    const height = image.naturalHeight || image.height;
    return (
      (width >= 1 && width < MIN_IMAGE_SIDE) ||
      (height >= 1 && height < MIN_IMAGE_SIDE)
    );
  };

  const codeLanguage = (element: Element): string | undefined => {
    const carriers = [element, ...Array.from(element.querySelectorAll("code"))];
    for (const carrier of carriers) {
      for (const name of Array.from(carrier.classList)) {
        const prefix = LANGUAGE_PREFIXES.find((candidate) =>
          name.startsWith(candidate)
        );
        if (prefix && name.length > prefix.length) {
          return name.slice(prefix.length);
        }
      }
    }
    return undefined;
  };

  const serializeText = (node: Node): string => {
    const data = node.nodeType === 3 ? (node.textContent ?? "") : "";
    return data && reserveNode() ? fitText(data) : "";
  };

  const serializeChildren = (
    parent: Node,
    depth: number
  ): NotionArticleBodyNode[] => {
    const nodes: NotionArticleBodyNode[] = [];
    for (const child of Array.from(parent.childNodes)) {
      if (stopped) {
        break;
      }
      const node = isElement(child)
        ? serializeElement(child, depth)
        : serializeText(child);
      if (node) {
        nodes.push(node);
      }
    }
    return nodes;
  };

  const serializeElement = (
    element: Element,
    depth: number
  ): NotionArticleBodyNode | undefined => {
    if (isInsideExcluded(element)) {
      return undefined;
    }
    if (depth > MAX_DEPTH) {
      truncated = true;
      return undefined;
    }
    if (isImage(element)) {
      const src = element.currentSrc || element.src;
      if (!src || isTinyImage(element) || !reserveNode()) {
        return undefined;
      }
      return { children: [], src, tag: "img" };
    }
    if (!reserveNode()) {
      return undefined;
    }
    const tag = element.localName;
    if (tag === "pre") {
      const language = codeLanguage(element);
      return {
        children: [fitText(visibleText(element))],
        ...(language && { language }),
        tag,
      };
    }
    return {
      children: serializeChildren(element, depth + 1),
      ...(isAnchor(element) &&
        element.hasAttribute("href") && { href: element.href }),
      tag,
    };
  };

  return { nodes: serializeChildren(root, 1), truncated };
}
