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
  const MAX_SCAN_NODES = 100_000;
  const MAX_SCAN_TEXT_LENGTH = 2_000_000;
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
  const COMMENT_WORDS = new Set(["comment", "comments", "disqus"]);
  const NAME_WORDS = /[A-Z]?[a-z0-9]+/gu;
  const SECTIONING =
    "article, main, section, aside, nav, blockquote, figure, li, td, th";
  const BODY_MARKERS = 'article, main, [itemprop~="articleBody"]';
  const HEADER_BODY_BLOCKS = "p, ul, ol, figure, blockquote";
  const LANGUAGE_PREFIXES = ["language-", "lang-"];

  type WalkAction = "descend" | "skip" | "stop";

  const isElement = (node: Node): node is Element => node.nodeType === 1;
  const isImage = (element: Element): element is HTMLImageElement =>
    element.localName === "img";
  const isAnchor = (element: Element): element is HTMLAnchorElement =>
    element.localName === "a";

  let chromeRules = true;
  let chromeSkipped = false;

  const isArticleHeader = (element: Element): boolean => {
    if (element.localName !== "header") {
      return false;
    }
    const owner = element.parentElement?.closest(SECTIONING);
    return (
      (owner?.localName === "article" || owner?.localName === "main") &&
      !element.querySelector(HEADER_BODY_BLOCKS)
    );
  };

  const isCommentSection = (element: Element): boolean => {
    const name = `${element.getAttribute("class") ?? ""} ${element.id}`;
    for (const word of name.match(NAME_WORDS) ?? []) {
      if (COMMENT_WORDS.has(word.toLowerCase())) {
        return !(
          element.matches(BODY_MARKERS) || element.querySelector(BODY_MARKERS)
        );
      }
    }
    return false;
  };

  const isPageChrome = (element: Element): boolean => {
    const chrome = isArticleHeader(element) || isCommentSection(element);
    chromeSkipped = chromeSkipped || chrome;
    return chrome;
  };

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
    if (chromeRules && isPageChrome(element)) {
      return true;
    }
    const style = getComputedStyle(element);
    return style.display === "none" || style.visibility === "hidden";
  };

  let truncated = false;

  const walkVisible = (
    top: Element,
    enter: (node: Node, parent: Element, depth: number) => WalkAction,
    leave: (element: Element, parent: Element) => void
  ) => {
    let parent = top;
    let depth = 1;
    let current: Node | null = top.firstChild;

    const close = (): Node | null => {
      const closed = parent;
      parent = closed.parentElement ?? top;
      depth -= 1;
      leave(closed, parent);
      return closed.nextSibling;
    };

    const step = (node: Node): "stop" | "next" | "down" => {
      const element = isElement(node) ? node : null;
      if (element && isExcluded(element)) {
        return "next";
      }
      const action = enter(node, parent, depth);
      if (action === "stop") {
        return "stop";
      }
      if (element?.firstChild && action === "descend") {
        return "down";
      }
      if (element) {
        leave(element, parent);
      }
      return "next";
    };

    while (current) {
      const move = step(current);
      if (move === "stop") {
        break;
      }
      if (move === "down" && isElement(current)) {
        parent = current;
        current = current.firstChild;
        depth += 1;
        continue;
      }
      current = current.nextSibling;
      while (!current && parent !== top) {
        current = close();
      }
    }
    while (parent !== top) {
      close();
    }
  };

  const collapsedLength = (text: string): number => {
    let length = 0;
    let pendingSpace = false;
    for (const char of text) {
      if (char.trim() === "") {
        pendingSpace = length > 0;
        continue;
      }
      length += pendingSpace ? char.length + 1 : char.length;
      pendingSpace = false;
    }
    return length;
  };

  const lengths = new Map<Element, number>();
  let scannedNodes = 0;
  let scannedText = 0;

  const addLength = (element: Element, length: number) => {
    lengths.set(element, (lengths.get(element) ?? 0) + length);
  };

  const scanNode = (node: Node, parent: Element): WalkAction => {
    if (scannedNodes >= MAX_SCAN_NODES || scannedText >= MAX_SCAN_TEXT_LENGTH) {
      truncated = true;
      return "stop";
    }
    scannedNodes += 1;
    if (isElement(node)) {
      lengths.set(node, 0);
      return "descend";
    }
    const data = node.nodeType === 3 ? (node.textContent ?? "") : "";
    const counted = data.slice(0, MAX_SCAN_TEXT_LENGTH - scannedText);
    truncated = truncated || counted.length < data.length;
    scannedText += counted.length;
    addLength(parent, collapsedLength(counted));
    return "descend";
  };

  const measureBody = () => {
    const { body } = document;
    if (!body || isExcluded(body)) {
      return;
    }
    lengths.set(body, 0);
    walkVisible(body, scanNode, (element, parent) =>
      addLength(parent, lengths.get(element) ?? 0)
    );
  };

  const longestCandidate = (selector: string): Element | undefined => {
    let longest: Element | undefined;
    let longestLength = MIN_BODY_LENGTH - 1;
    for (const element of Array.from(document.querySelectorAll(selector))) {
      const length = lengths.get(element) ?? 0;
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
      const length = lengths.get(paragraph) ?? 0;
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
    return best && (lengths.get(best) ?? 0) >= MIN_BODY_LENGTH
      ? best
      : undefined;
  };

  const findRoot = (): Element | undefined =>
    longestCandidate('[itemprop~="articleBody"]') ??
    longestCandidate("article") ??
    longestCandidate('main, [role="main"]') ??
    densestParagraphParent();

  const locateRoot = (): Element | undefined => {
    measureBody();
    return findRoot();
  };

  let root = locateRoot();
  if (!root && chromeSkipped) {
    chromeRules = false;
    chromeSkipped = false;
    lengths.clear();
    scannedNodes = 0;
    scannedText = 0;
    truncated = false;
    root = locateRoot();
  }
  if (!root) {
    return { nodes: [], truncated };
  }

  let nodeCount = 0;
  let textLength = 0;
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
    const code = element.querySelector("code");
    for (const carrier of code ? [element, code] : [element]) {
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

  const preNodeAction = (node: Node, depth: number): WalkAction => {
    if (stopped) {
      return "stop";
    }
    const element = isElement(node) ? node : null;
    if (!(element || node.nodeType === 3)) {
      return "descend";
    }
    if (element && depth > MAX_DEPTH) {
      truncated = true;
      return "skip";
    }
    return reserveNode() ? "descend" : "stop";
  };

  const preNodeText = (node: Node): string => {
    if (node.nodeType === 3) {
      return fitText(node.textContent ?? "");
    }
    return isElement(node) && node.localName === "br" ? fitText("\n") : "";
  };

  const preformattedText = (pre: Element, depth: number): string => {
    let text = "";
    walkVisible(
      pre,
      (node, _parent, relativeDepth) => {
        const action = preNodeAction(node, depth + relativeDepth);
        if (action === "descend") {
          text += preNodeText(node);
        }
        return action;
      },
      () => undefined
    );
    return text;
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
    for (
      let child = parent.firstChild;
      child && !stopped;
      child = child.nextSibling
    ) {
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
    if (isExcluded(element)) {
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
        children: [preformattedText(element, depth)],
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
