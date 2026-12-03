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
  const COMMENT_SECTION_NAMES = new Set([
    "comments",
    "commentscontainer",
    "commentsarea",
    "commentslist",
    "disqusthread",
  ]);
  const META_SELECTOR = "h1, h2, h3, h4, h5, h6, time, address, a";
  const SECTIONING =
    "article, main, section, aside, nav, blockquote, figure, li, td, th";
  const HEADER_BODY_BLOCKS = "p, ul, ol, figure, blockquote";
  const MAX_HEADER_RAW_TEXT = 2000;
  const MAX_HEADER_LOOSE_TEXT = 40;
  const MAX_HEADER_TEXT = 300;
  const NAME_SEPARATORS = /[-_]/gu;
  const LANGUAGE_PREFIXES = ["language-", "lang-"];

  type WalkAction = "descend" | "skip" | "stop";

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
  measureBody();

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

  const root = findRoot();
  if (!root) {
    return { nodes: [], truncated };
  }

  const completeScan = !truncated;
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

  const hasContentAfter = (element: Element, boundary: Element): boolean => {
    for (
      let node: Element | null = element;
      node && node !== boundary;
      node = node.parentElement
    ) {
      for (
        let sibling = node.nextSibling;
        sibling;
        sibling = sibling.nextSibling
      ) {
        const visible = isElement(sibling)
          ? !isExcluded(sibling) &&
            ((lengths.get(sibling) ?? 0) > 0 || sibling.querySelector("img"))
          : (sibling.textContent ?? "").trim() !== "";
        if (visible) {
          return true;
        }
      }
    }
    return false;
  };

  const namesCommentSection = (element: Element): boolean => {
    const names = [element.id, ...Array.from(element.classList)];
    return names.some((name) => {
      const local = name.slice(name.lastIndexOf("_") + 1);
      return [name, local].some((candidate) =>
        COMMENT_SECTION_NAMES.has(
          candidate.replace(NAME_SEPARATORS, "").toLowerCase()
        )
      );
    });
  };

  const metaTextLength = (header: Element): number => {
    let length = 0;
    for (const element of Array.from(header.querySelectorAll(META_SELECTOR))) {
      const outer = element.parentElement?.closest(META_SELECTOR);
      if (!(outer && header.contains(outer))) {
        length += collapsedLength(element.textContent ?? "");
      }
    }
    return length;
  };

  const isMetaHeader = (header: Element): boolean => {
    const owner = header.parentElement?.closest(SECTIONING);
    const raw = header.textContent ?? "";
    if (
      !(owner?.localName === "article" || owner?.localName === "main") ||
      raw.length > MAX_HEADER_RAW_TEXT ||
      !header.querySelector("time") ||
      header.querySelector(HEADER_BODY_BLOCKS)
    ) {
      return false;
    }
    const total = collapsedLength(raw);
    return (
      total <= MAX_HEADER_TEXT &&
      total - metaTextLength(header) <= MAX_HEADER_LOOSE_TEXT &&
      Array.from(header.querySelectorAll<HTMLImageElement>("img")).every(
        isTinyImage
      )
    );
  };

  const isPageChrome = (element: Element): boolean =>
    element.localName === "header"
      ? isMetaHeader(element)
      : completeScan &&
        namesCommentSection(element) &&
        !hasContentAfter(element, root);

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
    if (isExcluded(element) || isPageChrome(element)) {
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
