import { is } from "valibot";
import {
  NOTION_TEXT_LIMIT,
  NotionExternalFileUrlSchema,
  NotionWebUrlSchema,
} from "@/schemas/notion";
import type { NotionArticleBodyNode } from "@/schemas/notion_article_body";
import type {
  NotionBlock,
  NotionCodeLanguage,
  NotionRichText,
} from "@/schemas/notion_blocks";

export type NotionArticleContent = {
  blocks: NotionBlock[];
  truncated: boolean;
};

export type ElementNode = Exclude<NotionArticleBodyNode, string>;
export type HeadingKind = "heading_1" | "heading_2" | "heading_3";

export const INLINE_TAGS = new Set([
  "a",
  "abbr",
  "b",
  "bdi",
  "bdo",
  "big",
  "br",
  "cite",
  "code",
  "data",
  "del",
  "dfn",
  "em",
  "font",
  "i",
  "img",
  "ins",
  "kbd",
  "label",
  "mark",
  "nobr",
  "picture",
  "q",
  "rb",
  "ruby",
  "s",
  "samp",
  "small",
  "span",
  "strike",
  "strong",
  "sub",
  "sup",
  "time",
  "tt",
  "u",
  "var",
  "wbr",
]);
export const DROPPED_TAGS = new Set(["rt", "rp"]);
const BOLD_TAGS = new Set(["b", "strong"]);
const ITALIC_TAGS = new Set(["i", "em", "cite"]);
const STRIKETHROUGH_TAGS = new Set(["s", "del", "strike"]);
const CODE_TAGS = new Set(["code", "kbd", "samp", "tt"]);
const LEADING_SPACE = /^ /u;
const TRAILING_SPACE = / $/u;
const COLLAPSIBLE_WHITESPACE = /[ \t\r\n\f]+/gu;

export type ContainerKind =
  | "bulleted_list_item"
  | "numbered_list_item"
  | "quote";

type Marks = {
  bold: boolean;
  code: boolean;
  italic: boolean;
  link?: string;
  strikethrough: boolean;
};

type TextItem = {
  kind: "text";
  lineBreak: boolean;
  marks: Marks;
  text: string;
};
export type InlineItem = TextItem | { kind: "image"; url: string };

export type Draft =
  | { kind: "paragraph" | HeadingKind; richText: NotionRichText[] }
  | { kind: ContainerKind; richText: NotionRichText[]; children: Draft[] }
  | { kind: "code"; language: NotionCodeLanguage; richText: NotionRichText[] }
  | { kind: "divider" }
  | { kind: "image"; caption: NotionRichText[]; url: string };

export const NO_MARKS: Marks = {
  bold: false,
  code: false,
  italic: false,
  strikethrough: false,
};

function marksFor(tag: string, href: string | undefined, marks: Marks): Marks {
  const link =
    href !== undefined && is(NotionWebUrlSchema, href) ? href : marks.link;
  return {
    bold: marks.bold || BOLD_TAGS.has(tag),
    code: marks.code || CODE_TAGS.has(tag),
    italic: marks.italic || ITALIC_TAGS.has(tag),
    ...(link !== undefined && { link }),
    strikethrough: marks.strikethrough || STRIKETHROUGH_TAGS.has(tag),
  };
}

function isSameMarks(left: Marks, right: Marks): boolean {
  return (
    left.bold === right.bold &&
    left.code === right.code &&
    left.italic === right.italic &&
    left.link === right.link &&
    left.strikethrough === right.strikethrough
  );
}

function pushBreak(items: InlineItem[], marks: Marks, soft: boolean) {
  const last = items.at(-1);
  if (soft && last?.kind === "text" && last.lineBreak) {
    return;
  }
  items.push({ kind: "text", lineBreak: true, marks, text: "\n" });
}

function pushImage(items: InlineItem[], node: ElementNode) {
  if (node.src !== undefined && is(NotionExternalFileUrlSchema, node.src)) {
    items.push({ kind: "image", url: node.src });
  }
}

export function collectInline(
  node: NotionArticleBodyNode,
  marks: Marks,
  items: InlineItem[]
) {
  if (typeof node === "string") {
    items.push({ kind: "text", lineBreak: false, marks, text: node });
    return;
  }
  if (DROPPED_TAGS.has(node.tag)) {
    return;
  }
  if (node.tag === "br") {
    pushBreak(items, marks, false);
    return;
  }
  if (node.tag === "img") {
    pushImage(items, node);
    return;
  }
  const inner = marksFor(node.tag, node.href, marks);
  const isBlock = !INLINE_TAGS.has(node.tag);
  if (isBlock) {
    pushBreak(items, marks, true);
  }
  for (const child of node.children) {
    collectInline(child, inner, items);
  }
  if (isBlock) {
    pushBreak(items, marks, true);
  }
}

function trimTrailingSpaces(fragments: TextItem[]) {
  for (
    let last = fragments.at(-1);
    last && !last.lineBreak;
    last = fragments.at(-1)
  ) {
    last.text = last.text.replace(TRAILING_SPACE, "");
    if (last.text !== "") {
      return;
    }
    fragments.pop();
  }
}

function normalizeFragments(items: TextItem[]): TextItem[] {
  const fragments: TextItem[] = [];
  let atBoundary = true;
  for (const item of items) {
    if (item.lineBreak) {
      trimTrailingSpaces(fragments);
      if (fragments.length > 0) {
        fragments.push(item);
      }
      atBoundary = true;
      continue;
    }
    const collapsed = item.text.replace(COLLAPSIBLE_WHITESPACE, " ");
    const text: string = atBoundary
      ? collapsed.replace(LEADING_SPACE, "")
      : collapsed;
    if (text === "") {
      continue;
    }
    fragments.push({ ...item, text });
    atBoundary = text.endsWith(" ");
  }
  while (fragments.at(-1)?.lineBreak) {
    fragments.pop();
  }
  trimTrailingSpaces(fragments);
  return fragments;
}

function mergeFragments(fragments: TextItem[]): TextItem[] {
  const merged: TextItem[] = [];
  for (const fragment of fragments) {
    const last = merged.at(-1);
    if (last && isSameMarks(last.marks, fragment.marks)) {
      last.text += fragment.text;
    } else {
      merged.push({ ...fragment });
    }
  }
  return merged;
}

function splitText(text: string): string[] {
  const parts: string[] = [];
  let rest = text;
  while (rest.length > NOTION_TEXT_LIMIT) {
    const lastUnit = rest.charCodeAt(NOTION_TEXT_LIMIT - 1);
    const end =
      lastUnit >= 0xd8_00 && lastUnit <= 0xdb_ff
        ? NOTION_TEXT_LIMIT - 1
        : NOTION_TEXT_LIMIT;
    parts.push(rest.slice(0, end));
    rest = rest.slice(end);
  }
  parts.push(rest);
  return parts;
}

function richTextPart(content: string, marks: Marks): NotionRichText {
  const { bold, code, italic, link, strikethrough } = marks;
  const hasAnnotations = bold || code || italic || strikethrough;
  return {
    ...(hasAnnotations && {
      annotations: {
        ...(bold && { bold: true as const }),
        ...(code && { code: true as const }),
        ...(italic && { italic: true as const }),
        ...(strikethrough && { strikethrough: true as const }),
      },
    }),
    text: { content, ...(link !== undefined && { link: { url: link } }) },
    type: "text",
  };
}

function toRichText(items: TextItem[]): NotionRichText[] {
  return mergeFragments(normalizeFragments(items)).flatMap(({ marks, text }) =>
    splitText(text).map((part) => richTextPart(part, marks))
  );
}

export function plainRichText(text: string): NotionRichText[] {
  return splitText(text).map((part) => richTextPart(part, NO_MARKS));
}

export function collectItems(nodes: NotionArticleBodyNode[]): InlineItem[] {
  const items: InlineItem[] = [];
  for (const node of nodes) {
    collectInline(node, NO_MARKS, items);
  }
  return items;
}

export function inlineRichText(
  nodes: NotionArticleBodyNode[]
): NotionRichText[] {
  return toRichText(collectItems(nodes).filter((item) => item.kind === "text"));
}

export function paragraphDrafts(items: InlineItem[]): Draft[] {
  const drafts: Draft[] = [];
  let segment: TextItem[] = [];
  const flush = () => {
    const richText = toRichText(segment);
    if (richText.length > 0) {
      drafts.push({ kind: "paragraph", richText });
    }
    segment = [];
  };
  for (const item of items) {
    if (item.kind === "text") {
      segment.push(item);
      continue;
    }
    flush();
    drafts.push({ caption: [], kind: "image", url: item.url });
  }
  flush();
  return drafts;
}
