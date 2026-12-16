import { t } from "@/i18n";

export const NOTION_API_ORIGIN = "https://api.notion.com";

export const ALLOWED_API_ORIGINS = [
  "https://api.openai.com",
  "https://api.anthropic.com",
  "https://api.z.ai",
  "https://auth.openai.com",
  NOTION_API_ORIGIN,
] as const;

type AllowedApiOrigin = (typeof ALLOWED_API_ORIGINS)[number];

export function isAllowedApiOrigin(url: string): boolean {
  try {
    const { origin } = new URL(url);
    return ALLOWED_API_ORIGINS.includes(origin as AllowedApiOrigin);
  } catch {
    return false;
  }
}

export function describeDisallowedApiEndpoint(url: string): string {
  const origin = URL.canParse(url)
    ? new URL(url).origin
    : t("background.api.invalidUrl");
  return t("background.api.disallowedEndpoint", { origin });
}
