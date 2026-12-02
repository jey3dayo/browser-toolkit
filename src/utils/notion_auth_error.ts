import type { NotionError } from "@/schemas/notion";

export function isNotionAuthError({
  kind,
}: Pick<NotionError, "kind">): boolean {
  return kind === "token-missing" || kind === "unauthorized";
}
