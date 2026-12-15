import { generateId } from "@/utils/id_generator";

export type TextTemplate = {
  /**
   * テンプレートID (例: "template:lgtm-0023a134")
   */
  id: string;

  /**
   * コンテキストメニューに表示する名前
   */
  title: string;
  content: string;

  /**
   * コンテキストメニューで非表示にするかどうか
   */
  hidden: boolean;
};

export const DEFAULT_TEXT_TEMPLATES: TextTemplate[] = [
  {
    content: "@greptileai review",
    hidden: false,
    id: "template:greptileai-review-390917b4",
    title: "greptileai review",
  },
  {
    content: "@greptileai コードの改善は可能ですか？",
    hidden: false,
    id: "template:greptileai-improve-49248104",
    title: "greptileai improve",
  },
  {
    content: "@greptileai 許容してください",
    hidden: false,
    id: "template:greptileai-accept-56305a04",
    title: "greptileai accept",
  },
  {
    content: "@coderabbitai review",
    hidden: false,
    id: "template:coderabbit-review-0f6905e9",
    title: "coderabbitai review",
  },
  {
    content: "LGTM :+1:",
    hidden: false,
    id: "template:lgtm-0023a134",
    title: "LGTM",
  },
];

/**
 * テンプレートIDを生成
 * @param title テンプレートのタイトル
 * @returns "template:xxx" 形式のID
 *
 * タイトルの衝突を防ぐため、slugの末尾にハッシュsuffixを追加します。
 * 例: "Hello World" → "template:hello-world-a1b2c3d4"
 */
export function generateTemplateId(title: string): string {
  return generateId(title, "template");
}
