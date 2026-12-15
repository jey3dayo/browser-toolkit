import { safeParse } from "valibot";
import {
  type ContainerKind,
  collectInline,
  collectItems,
  DROPPED_TAGS,
  type Draft,
  type ElementNode,
  type HeadingKind,
  INLINE_TAGS,
  type InlineItem,
  inlineRichText,
  NO_MARKS,
  paragraphDrafts,
  plainRichText,
} from "@/popup/notion_article_inline";
import type { NotionArticleBodyNode } from "@/schemas/notion_article_body";
import {
  type NotionCodeLanguage,
  NotionCodeLanguageSchema,
} from "@/schemas/notion_blocks";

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
  const body: NotionArticleBodyNode[] = [];
  const captions: ElementNode[] = [];
  for (const child of node.children) {
    if (typeof child !== "string" && child.tag === "figcaption") {
      captions.push(child);
    } else {
      body.push(child);
    }
  }
  const drafts = convertChildren(body);
  const caption = inlineRichText(captions.flatMap((child) => child.children));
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

export function convertChildren(nodes: NotionArticleBodyNode[]): Draft[] {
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
