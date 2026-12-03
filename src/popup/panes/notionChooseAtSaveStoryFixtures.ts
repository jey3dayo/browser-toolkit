import type { NotionDatabaseSchema, NotionForm } from "@/schemas/notion";

const names = (prefix: string, labels: string[]) =>
  labels.map((name) => ({ id: `${prefix}-${name}`, name }));

export const RANK_LABELS = [
  "S",
  "A",
  "A-",
  "B",
  "B+",
  "B-",
  "C",
  "F",
  "unknown",
];
export const CATEGORY_LABELS = ["日本酒", "ウィスキー", "ビール"];
export const TAG_LABELS = [
  "吟醸",
  "大吟醸",
  "純米吟醸",
  "純米大吟醸",
  "シングルモルト",
  "ジャパニーズウィスキー",
  "クラフトビール",
];
export const STATUS_LABELS = ["Inbox", "Later", "In progress", "Archive"];

export const sakeProperties: NotionDatabaseSchema["properties"] = [
  { id: "title", name: "Name", type: "title" },
  {
    id: "rank",
    name: "rank",
    options: names("rank", RANK_LABELS),
    type: "select",
  },
  {
    id: "category",
    name: "カテゴリ",
    options: names("category", CATEGORY_LABELS),
    type: "select",
  },
  {
    id: "tags",
    name: "タグ",
    options: names("tag", TAG_LABELS),
    type: "multi_select",
  },
  {
    groups: [
      {
        id: "todo",
        name: "To-do",
        option_ids: ["status-Inbox", "status-Later"],
      },
      { id: "doing", name: "In progress", option_ids: ["status-In progress"] },
      { id: "done", name: "Complete", option_ids: ["status-Archive"] },
    ],
    id: "state",
    name: "ステータス",
    options: names("status", STATUS_LABELS),
    type: "status",
  },
];

export const chooseAtSaveSources = [
  { propertyId: "rank", source: "at-save", type: "select" },
  { propertyId: "category", source: "at-save", type: "select" },
  { propertyId: "tags", source: "at-save", type: "multi_select" },
  { propertyId: "state", source: "at-save", type: "status" },
] satisfies NonNullable<NotionForm["fieldSources"]>;
