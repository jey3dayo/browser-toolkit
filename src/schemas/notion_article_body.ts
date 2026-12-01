import {
  array,
  boolean,
  type GenericSchema,
  lazy,
  object,
  optional,
  string,
  union,
} from "valibot";

export type NotionArticleBodyNode =
  | string
  | {
      tag: string;
      children: NotionArticleBodyNode[];
      href?: string;
      src?: string;
      language?: string;
    };

const NotionArticleBodyNodeSchema: GenericSchema<NotionArticleBodyNode> = lazy(
  () =>
    union([
      string(),
      object({
        children: array(NotionArticleBodyNodeSchema),
        href: optional(string()),
        language: optional(string()),
        src: optional(string()),
        tag: string(),
      }),
    ])
);

export const NotionArticleBodySnapshotSchema = object({
  nodes: array(NotionArticleBodyNodeSchema),
  truncated: boolean(),
});
