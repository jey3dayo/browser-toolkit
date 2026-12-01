import {
  array,
  check,
  type GenericSchema,
  type InferOutput,
  lazy,
  literal,
  maxLength,
  minLength,
  optional,
  picklist,
  pipe,
  strictObject,
  string,
  variant,
} from "valibot";
import {
  NOTION_TEXT_LIMIT,
  NotionExternalFileUrlSchema,
  NotionWebUrlSchema,
} from "@/schemas/notion-shared";

export const NOTION_BLOCK_ARRAY_LIMIT = 100;
export const NOTION_BLOCK_NESTING_LIMIT = 2;

export const NOTION_CODE_LANGUAGES = [
  "abap",
  "arduino",
  "bash",
  "basic",
  "c",
  "clojure",
  "coffeescript",
  "c++",
  "c#",
  "css",
  "dart",
  "diff",
  "docker",
  "elixir",
  "elm",
  "erlang",
  "flow",
  "fortran",
  "f#",
  "gherkin",
  "glsl",
  "go",
  "graphql",
  "groovy",
  "haskell",
  "html",
  "java",
  "javascript",
  "json",
  "julia",
  "kotlin",
  "latex",
  "less",
  "lisp",
  "livescript",
  "lua",
  "makefile",
  "markdown",
  "markup",
  "matlab",
  "mermaid",
  "nix",
  "objective-c",
  "ocaml",
  "pascal",
  "perl",
  "php",
  "plain text",
  "powershell",
  "prolog",
  "protobuf",
  "python",
  "r",
  "reason",
  "ruby",
  "rust",
  "sass",
  "scala",
  "scheme",
  "scss",
  "shell",
  "sql",
  "swift",
  "typescript",
  "vb.net",
  "verilog",
  "vhdl",
  "visual basic",
  "webassembly",
  "xml",
  "yaml",
  "java/c/c++/c#",
] as const;

export const NotionCodeLanguageSchema = picklist(NOTION_CODE_LANGUAGES);
export type NotionCodeLanguage = InferOutput<typeof NotionCodeLanguageSchema>;

const NotionRichTextSchema = strictObject({
  annotations: optional(
    strictObject({
      bold: optional(literal(true)),
      code: optional(literal(true)),
      italic: optional(literal(true)),
      strikethrough: optional(literal(true)),
    })
  ),
  text: strictObject({
    content: pipe(string(), minLength(1), maxLength(NOTION_TEXT_LIMIT)),
    link: optional(strictObject({ url: NotionWebUrlSchema })),
  }),
  type: literal("text"),
});
export type NotionRichText = InferOutput<typeof NotionRichTextSchema>;

const RichTextArraySchema = pipe(
  array(NotionRichTextSchema),
  maxLength(NOTION_BLOCK_ARRAY_LIMIT)
);

type RichTextBody = { rich_text: NotionRichText[] };
type ContainerBody = RichTextBody & { children?: NotionBlock[] };

export type NotionBlock =
  | { type: "paragraph"; paragraph: RichTextBody }
  | { type: "heading_1"; heading_1: RichTextBody }
  | { type: "heading_2"; heading_2: RichTextBody }
  | { type: "heading_3"; heading_3: RichTextBody }
  | { type: "bulleted_list_item"; bulleted_list_item: ContainerBody }
  | { type: "numbered_list_item"; numbered_list_item: ContainerBody }
  | { type: "quote"; quote: ContainerBody }
  | { type: "code"; code: RichTextBody & { language: NotionCodeLanguage } }
  | { type: "divider"; divider: Record<string, never> }
  | { type: "bookmark"; bookmark: { url: string } }
  | {
      type: "image";
      image: {
        type: "external";
        external: { url: string };
        caption?: NotionRichText[];
      };
    };

const richTextBody = { rich_text: RichTextArraySchema };
const containerBody = lazy(() =>
  strictObject({
    ...richTextBody,
    children: optional(
      pipe(
        array(NotionBlockSchema),
        minLength(1),
        maxLength(NOTION_BLOCK_ARRAY_LIMIT)
      )
    ),
  })
);

const NotionBlockSchema: GenericSchema<NotionBlock> = lazy(() =>
  variant("type", [
    strictObject({
      paragraph: strictObject(richTextBody),
      type: literal("paragraph"),
    }),
    strictObject({
      heading_1: strictObject(richTextBody),
      type: literal("heading_1"),
    }),
    strictObject({
      heading_2: strictObject(richTextBody),
      type: literal("heading_2"),
    }),
    strictObject({
      heading_3: strictObject(richTextBody),
      type: literal("heading_3"),
    }),
    strictObject({
      bulleted_list_item: containerBody,
      type: literal("bulleted_list_item"),
    }),
    strictObject({
      numbered_list_item: containerBody,
      type: literal("numbered_list_item"),
    }),
    strictObject({ quote: containerBody, type: literal("quote") }),
    strictObject({
      code: strictObject({
        ...richTextBody,
        language: NotionCodeLanguageSchema,
      }),
      type: literal("code"),
    }),
    strictObject({ divider: strictObject({}), type: literal("divider") }),
    strictObject({
      bookmark: strictObject({ url: NotionWebUrlSchema }),
      type: literal("bookmark"),
    }),
    strictObject({
      image: strictObject({
        caption: optional(RichTextArraySchema),
        external: strictObject({ url: NotionExternalFileUrlSchema }),
        type: literal("external"),
      }),
      type: literal("image"),
    }),
  ])
);

export function notionBlockChildren(
  block: NotionBlock
): NotionBlock[] | undefined {
  switch (block.type) {
    case "bulleted_list_item":
      return block.bulleted_list_item.children;
    case "numbered_list_item":
      return block.numbered_list_item.children;
    case "quote":
      return block.quote.children;
    default:
      return undefined;
  }
}

function isWithinNestingLimit(blocks: NotionBlock[], level = 0): boolean {
  return blocks.every((block) => {
    const children = notionBlockChildren(block);
    return (
      children === undefined ||
      (level < NOTION_BLOCK_NESTING_LIMIT &&
        isWithinNestingLimit(children, level + 1))
    );
  });
}

export const NotionBlocksSchema = pipe(
  array(NotionBlockSchema),
  check((blocks) => isWithinNestingLimit(blocks))
);
