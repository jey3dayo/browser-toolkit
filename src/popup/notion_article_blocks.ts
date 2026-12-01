import { Result } from "@praha/byethrow";
import { is, safeParse } from "valibot";
import {
  NOTION_TEXT_LIMIT,
  NotionExternalFileUrlSchema,
  NotionWebUrlSchema,
} from "@/schemas/notion";
import {
  type NotionArticleBodyNode,
  NotionArticleBodySnapshotSchema,
} from "@/schemas/notion_article_body";
import {
  NOTION_BLOCK_ARRAY_LIMIT,
  NOTION_BLOCK_NESTING_LIMIT,
  type NotionBlock,
  type NotionCodeLanguage,
  NotionCodeLanguageSchema,
  type NotionRichText,
} from "@/schemas/notion_blocks";

export type NotionArticleContent = {
  blocks: NotionBlock[];
  truncated: boolean;
};

type ElementNode = Exclude<NotionArticleBodyNode, string>;
type HeadingKind = "heading_1" | "heading_2" | "heading_3";

const INLINE_TAGS = new Set([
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
const DROPPED_TAGS = new Set(["rt", "rp"]);
const BOLD_TAGS = new Set(["b", "strong"]);
const ITALIC_TAGS = new Set(["i", "em", "cite"]);
const STRIKETHROUGH_TAGS = new Set(["s", "del", "strike"]);
const CODE_TAGS = new Set(["code", "kbd", "samp", "tt"]);
const TABLE_SECTION_TAGS = new Set(["thead", "tbody", "tfoot"]);
const TABLE_CELL_TAGS = new Set(["td", "th"]);
const BULLETED_LIST_TAGS = new Set(["ul", "menu"]);
const CODE_LANGUAGE_ALIASES = new Map<string, NotionCodeLanguage>([
  ["js", "javascript"],
  ["jsx", "javascript"],
  ["ts", "typescript"],
  ["tsx", "typescript"],
  ["py", "python"],
  ["rb", "ruby"],
  ["sh", "shell"],
  ["zsh", "shell"],
  ["console", "shell"],
  ["yml", "yaml"],
  ["md", "markdown"],
  ["cpp", "c++"],
  ["cs", "c#"],
  ["csharp", "c#"],
  ["fs", "f#"],
  ["fsharp", "f#"],
  ["golang", "go"],
  ["rs", "rust"],
  ["kt", "kotlin"],
  ["objc", "objective-c"],
  ["dockerfile", "docker"],
  ["text", "plain text"],
  ["txt", "plain text"],
  ["plaintext", "plain text"],
  ["tex", "latex"],
  ["hs", "haskell"],
  ["ps1", "powershell"],
  ["proto", "protobuf"],
  ["make", "makefile"],
  ["wasm", "webassembly"],
]);
const HEADING_KINDS = new Map<string, HeadingKind>([
  ["h1", "heading_1"],
  ["h2", "heading_2"],
  ["h3", "heading_3"],
  ["h4", "heading_3"],
  ["h5", "heading_3"],
  ["h6", "heading_3"],
]);
const TRAILING_NEWLINES = /\n+$/u;
const LINE_ENDINGS = /\r\n?/gu;
const LEADING_SPACE = /^ /u;
const TRAILING_SPACE = / $/u;
const COLLAPSIBLE_WHITESPACE = /[ \t\r\n\f]+/gu;

type ContainerKind = "bulleted_list_item" | "numbered_list_item" | "quote";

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
type InlineItem = TextItem | { kind: "image"; url: string };

type Draft =
  | { kind: "paragraph" | HeadingKind; richText: NotionRichText[] }
  | { kind: ContainerKind; richText: NotionRichText[]; children: Draft[] }
  | { kind: "code"; language: NotionCodeLanguage; richText: NotionRichText[] }
  | { kind: "divider" }
  | { kind: "image"; caption: NotionRichText[]; url: string };

const NO_MARKS: Marks = {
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

function collectInline(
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

function plainRichText(text: string): NotionRichText[] {
  return splitText(text).map((part) => richTextPart(part, NO_MARKS));
}

function collectItems(nodes: NotionArticleBodyNode[]): InlineItem[] {
  const items: InlineItem[] = [];
  for (const node of nodes) {
    collectInline(node, NO_MARKS, items);
  }
  return items;
}

function inlineRichText(nodes: NotionArticleBodyNode[]): NotionRichText[] {
  return toRichText(collectItems(nodes).filter((item) => item.kind === "text"));
}

function paragraphDrafts(items: InlineItem[]): Draft[] {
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

function textContent(node: NotionArticleBodyNode): string {
  if (typeof node === "string") {
    return node;
  }
  if (node.tag === "br") {
    return "\n";
  }
  return node.children.map(textContent).join("");
}

function codeLanguage(language: string | undefined): NotionCodeLanguage {
  const name = language?.toLowerCase() ?? "";
  const resolved = CODE_LANGUAGE_ALIASES.get(name) ?? name;
  const parsed = safeParse(NotionCodeLanguageSchema, resolved);
  return parsed.success ? parsed.output : "plain text";
}

function codeDrafts(node: ElementNode): Draft[] {
  const code = node.children
    .map(textContent)
    .join("")
    .replace(LINE_ENDINGS, "\n")
    .replace(TRAILING_NEWLINES, "");
  if (code === "") {
    return [];
  }
  return [
    {
      kind: "code",
      language: codeLanguage(node.language),
      richText: plainRichText(code),
    },
  ];
}

function containerDraft(kind: ContainerKind, drafts: Draft[]): Draft[] {
  if (drafts.length === 0) {
    return [];
  }
  const [first, ...rest] = drafts;
  if (first.kind === "paragraph") {
    return [{ children: rest, kind, richText: first.richText }];
  }
  return [{ children: drafts, kind, richText: [] }];
}

function headingDrafts(kind: HeadingKind, drafts: Draft[]): Draft[] {
  const index = drafts.findIndex((draft) => draft.kind === "paragraph");
  const paragraph = drafts[index];
  if (paragraph?.kind !== "paragraph") {
    return drafts;
  }
  return drafts.map((draft, position) =>
    position === index ? { kind, richText: paragraph.richText } : draft
  );
}

function listDrafts(node: ElementNode): Draft[] {
  const kind: ContainerKind = BULLETED_LIST_TAGS.has(node.tag)
    ? "bulleted_list_item"
    : "numbered_list_item";
  return node.children.flatMap((child) =>
    typeof child !== "string" && child.tag === "li"
      ? containerDraft(kind, convertChildren(child.children))
      : convertChildren([child])
  );
}

function figureDrafts(node: ElementNode): Draft[] {
  const captions = node.children.filter(
    (child) => typeof child !== "string" && child.tag === "figcaption"
  );
  const drafts = convertChildren(
    node.children.filter((child) => !captions.includes(child))
  );
  const caption = inlineRichText(
    captions.flatMap((child) =>
      typeof child === "string" ? [] : child.children
    )
  );
  if (caption.length === 0) {
    return drafts;
  }
  const index = drafts.findIndex((draft) => draft.kind === "image");
  const image = drafts[index];
  if (image?.kind !== "image") {
    return [...drafts, { kind: "paragraph", richText: caption }];
  }
  return drafts.map((draft, position) =>
    position === index ? { ...image, caption } : draft
  );
}

function isLineBreak(item: InlineItem | undefined): boolean {
  return item?.kind === "text" && item.lineBreak;
}

function hasContent(items: InlineItem[]): boolean {
  return items.some((item) => item.kind === "image" || item.text.trim() !== "");
}

function tableRowDrafts(row: ElementNode): Draft[] {
  const items: InlineItem[] = [];
  for (const cell of row.children) {
    if (typeof cell === "string" || !TABLE_CELL_TAGS.has(cell.tag)) {
      continue;
    }
    const cellItems = collectItems(cell.children);
    while (isLineBreak(cellItems[0])) {
      cellItems.shift();
    }
    while (isLineBreak(cellItems.at(-1))) {
      cellItems.pop();
    }
    if (!hasContent(cellItems)) {
      continue;
    }
    if (items.length > 0) {
      items.push({
        kind: "text",
        lineBreak: false,
        marks: NO_MARKS,
        text: " | ",
      });
    }
    items.push(...cellItems);
  }
  return paragraphDrafts(items);
}

function tableDrafts(node: ElementNode): Draft[] {
  return node.children.flatMap((child): Draft[] => {
    if (typeof child === "string") {
      return [];
    }
    if (child.tag === "tr") {
      return tableRowDrafts(child);
    }
    if (TABLE_SECTION_TAGS.has(child.tag)) {
      return tableDrafts(child);
    }
    if (child.tag === "caption") {
      const richText = inlineRichText(child.children);
      return richText.length > 0 ? [{ kind: "paragraph", richText }] : [];
    }
    return [];
  });
}

function blockDrafts(node: ElementNode): Draft[] {
  const heading = HEADING_KINDS.get(node.tag);
  if (heading) {
    return headingDrafts(heading, convertChildren(node.children));
  }
  switch (node.tag) {
    case "p":
      return paragraphDrafts(collectItems(node.children));
    case "ul":
    case "ol":
    case "menu":
      return listDrafts(node);
    case "blockquote":
      return containerDraft("quote", convertChildren(node.children));
    case "pre":
      return codeDrafts(node);
    case "hr":
      return [{ kind: "divider" }];
    case "figure":
      return figureDrafts(node);
    case "table":
      return tableDrafts(node);
    default:
      return convertChildren(node.children);
  }
}

function convertChildren(nodes: NotionArticleBodyNode[]): Draft[] {
  const drafts: Draft[] = [];
  let run: InlineItem[] = [];
  const flush = () => {
    drafts.push(...paragraphDrafts(run));
    run = [];
  };
  for (const node of nodes) {
    if (
      typeof node === "string" ||
      DROPPED_TAGS.has(node.tag) ||
      INLINE_TAGS.has(node.tag)
    ) {
      collectInline(node, NO_MARKS, run);
      continue;
    }
    flush();
    drafts.push(...blockDrafts(node));
  }
  flush();
  return drafts;
}

function chunkRichText(richText: NotionRichText[]): NotionRichText[][] {
  const chunks: NotionRichText[][] = [];
  for (
    let start = 0;
    start < richText.length;
    start += NOTION_BLOCK_ARRAY_LIMIT
  ) {
    chunks.push(richText.slice(start, start + NOTION_BLOCK_ARRAY_LIMIT));
  }
  return chunks.length > 0 ? chunks : [[]];
}

function paragraphBlock(richText: NotionRichText[]): NotionBlock {
  return { paragraph: { rich_text: richText }, type: "paragraph" };
}

function headingBlock(
  kind: HeadingKind,
  richText: NotionRichText[]
): NotionBlock {
  const body = { rich_text: richText };
  switch (kind) {
    case "heading_1":
      return { heading_1: body, type: kind };
    case "heading_2":
      return { heading_2: body, type: kind };
    default:
      return { heading_3: body, type: kind };
  }
}

function containerBlock(
  kind: ContainerKind,
  richText: NotionRichText[],
  children: NotionBlock[]
): NotionBlock {
  const body = {
    ...(children.length > 0 && { children }),
    rich_text: richText,
  };
  switch (kind) {
    case "bulleted_list_item":
      return { bulleted_list_item: body, type: kind };
    case "numbered_list_item":
      return { numbered_list_item: body, type: kind };
    default:
      return { quote: body, type: kind };
  }
}

function emitContainer(
  draft: Extract<Draft, { kind: ContainerKind }>,
  level: number
): NotionBlock[] {
  const [first, ...rest] = chunkRichText(draft.richText);
  const children: Draft[] = [
    ...rest.map((richText): Draft => ({ kind: "paragraph", richText })),
    ...draft.children,
  ];
  if (level >= NOTION_BLOCK_NESTING_LIMIT) {
    return [
      ...(first.length > 0 ? [containerBlock(draft.kind, first, [])] : []),
      ...emitBlocks(children, level),
    ];
  }
  const emitted = emitBlocks(children, level + 1);
  return [
    containerBlock(
      draft.kind,
      first,
      emitted.slice(0, NOTION_BLOCK_ARRAY_LIMIT)
    ),
    ...emitted.slice(NOTION_BLOCK_ARRAY_LIMIT),
  ];
}

function emitBlock(draft: Draft, level: number): NotionBlock[] {
  switch (draft.kind) {
    case "paragraph":
      return chunkRichText(draft.richText).map(paragraphBlock);
    case "heading_1":
    case "heading_2":
    case "heading_3": {
      const [first, ...rest] = chunkRichText(draft.richText);
      return [headingBlock(draft.kind, first), ...rest.map(paragraphBlock)];
    }
    case "code":
      return chunkRichText(draft.richText).map((richText) => ({
        code: { language: draft.language, rich_text: richText },
        type: "code",
      }));
    case "divider":
      return [{ divider: {}, type: "divider" }];
    case "image":
      return [
        {
          image: {
            ...(draft.caption.length > 0 && {
              caption: draft.caption.slice(0, NOTION_BLOCK_ARRAY_LIMIT),
            }),
            external: { url: draft.url },
            type: "external",
          },
          type: "image",
        },
      ];
    default:
      return emitContainer(draft, level);
  }
}

function emitBlocks(drafts: Draft[], level: number): NotionBlock[] {
  return drafts.flatMap((draft) => emitBlock(draft, level));
}

export function readNotionArticleBlocks(
  snapshot: unknown
): Result.Result<NotionArticleContent, "unavailable" | "empty"> {
  const parsed = safeParse(NotionArticleBodySnapshotSchema, snapshot);
  if (!parsed.success) {
    return Result.fail("unavailable");
  }
  const blocks = emitBlocks(convertChildren(parsed.output.nodes), 0);
  if (blocks.length === 0) {
    return Result.fail("empty");
  }
  return Result.succeed({ blocks, truncated: parsed.output.truncated });
}
