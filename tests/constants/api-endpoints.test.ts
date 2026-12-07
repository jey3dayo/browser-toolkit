import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { array, object, parse, string } from "valibot";
import { describe, expect, it } from "vitest";
import {
  ALLOWED_API_ORIGINS,
  describeDisallowedApiEndpoint,
  isAllowedApiOrigin,
} from "@/constants/api-endpoints";

const WHITESPACE_REGEX = /\s+/;

describe("API Endpoints Whitelist", () => {
  describe("describeDisallowedApiEndpoint", () => {
    it("URL として解釈できる場合は origin だけを含める", () => {
      expect(
        describeDisallowedApiEndpoint(
          "https://user:pass@evil.com/path?token=secret"
        )
      ).toBe(
        "セキュリティエラー: 許可されていないAPIエンドポイント (https://evil.com)"
      );
    });

    it("不正な URL でも例外を投げず入力値を含めない", () => {
      expect(describeDisallowedApiEndpoint("not-a-url?token=secret")).toBe(
        "セキュリティエラー: 許可されていないAPIエンドポイント (不正なURL)"
      );
    });
  });

  describe("isAllowedApiOrigin", () => {
    it("should allow OpenAI API", () => {
      expect(
        isAllowedApiOrigin("https://api.openai.com/v1/chat/completions")
      ).toBe(true);
    });

    it("should allow Anthropic API", () => {
      expect(isAllowedApiOrigin("https://api.anthropic.com/v1/messages")).toBe(
        true
      );
    });

    it("should allow z.ai API", () => {
      expect(
        isAllowedApiOrigin("https://api.z.ai/api/paas/v4/chat/completions")
      ).toBe(true);
    });

    it("should allow the OpenAI auth origin used by Sign in with ChatGPT", () => {
      expect(
        isAllowedApiOrigin("https://auth.openai.com/api/accounts/oauth/token")
      ).toBe(true);
    });

    it("should allow Notion API", () => {
      expect(isAllowedApiOrigin("https://api.notion.com/v1/pages")).toBe(true);
      expect(isAllowedApiOrigin("http://api.notion.com/v1/pages")).toBe(false);
      expect(
        isAllowedApiOrigin("https://api.notion.com.evil.com/v1/pages")
      ).toBe(false);
    });

    it("should reject unknown API origins", () => {
      expect(isAllowedApiOrigin("https://evil.com/api")).toBe(false);
      expect(isAllowedApiOrigin("https://api.malicious.com/v1")).toBe(false);
    });

    it("should reject invalid URLs", () => {
      expect(isAllowedApiOrigin("not-a-url")).toBe(false);
      expect(isAllowedApiOrigin("javascript:alert(1)")).toBe(false);
    });

    it("should reject subdomain attacks", () => {
      expect(isAllowedApiOrigin("https://api.openai.com.evil.com/")).toBe(
        false
      );
      expect(isAllowedApiOrigin("https://evil.com/api.openai.com")).toBe(false);
    });
  });

  describe("ALLOWED_API_ORIGINS", () => {
    it("should contain only known API origins", () => {
      expect(new Set(ALLOWED_API_ORIGINS)).toEqual(
        new Set([
          "https://api.openai.com",
          "https://api.anthropic.com",
          "https://api.z.ai",
          "https://auth.openai.com",
          "https://api.notion.com",
        ])
      );
    });
  });

  describe("manifest.json content_security_policy sync", () => {
    const manifestPath = path.resolve(
      path.dirname(fileURLToPath(import.meta.url)),
      "../../manifest.json"
    );
    const manifestJson: unknown = JSON.parse(
      fs.readFileSync(manifestPath, "utf8")
    );
    const manifest = parse(
      object({
        content_security_policy: object({ extension_pages: string() }),
        host_permissions: array(string()),
      }),
      manifestJson
    );
    const connectSrcTokens =
      manifest.content_security_policy.extension_pages
        .split(";")
        .map((directive) => directive.trim())
        .find((directive) => directive.startsWith("connect-src"))
        ?.split(WHITESPACE_REGEX)
        .slice(1) ?? [];

    it("should grant the explicit Notion API host permission", () => {
      expect(manifest.host_permissions).toContain("https://api.notion.com/*");
    });

    it("restricts connect-src to extension resources and the whitelisted API origins", () => {
      expect(new Set(connectSrcTokens)).toEqual(
        new Set(["'self'", ...ALLOWED_API_ORIGINS])
      );
    });
  });
});
