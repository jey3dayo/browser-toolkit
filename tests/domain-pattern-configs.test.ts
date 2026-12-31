import { Result } from "@praha/byethrow";
import { describe, expect, it } from "vite-plus/test";
import {
  getCurrentPatternRowFilterSetting,
  normalizeDomainPatternConfigs,
} from "@/domain-pattern-configs";

describe("domain-pattern-configs", () => {
  describe("normalizeDomainPatternConfigs", () => {
    it("normalizes current domainPatternConfigs and trims empty patterns", () => {
      const result = normalizeDomainPatternConfigs({
        domainPatternConfigs: [
          { enableRowFilter: true, pattern: " example.com/* " },
          { enableRowFilter: false, pattern: "   " },
        ],
      });

      expect(Result.isSuccess(result)).toBe(true);
      if (Result.isSuccess(result)) {
        expect(result.value).toEqual([
          { enableRowFilter: true, pattern: "example.com/*" },
        ]);
      }
    });

    it("normalizes legacy domainPatterns with row filtering disabled", () => {
      const result = normalizeDomainPatternConfigs({
        domainPatterns: [" legacy.example/* ", ""],
      });

      expect(Result.isSuccess(result)).toBe(true);
      if (Result.isSuccess(result)) {
        expect(result.value).toEqual([
          { enableRowFilter: false, pattern: "legacy.example/*" },
        ]);
      }
    });

    it("loads an empty rule set when neither setting is defined", () => {
      expect(normalizeDomainPatternConfigs({})).toEqual(Result.succeed([]));
    });

    it.each([
      { domainPatternConfigs: "example.com/*" },
      { domainPatterns: "example.com/*" },
      { domainPatterns: ["example.com/*", 42] },
    ])("rejects malformed stored rules %j", (storage) => {
      expect(Result.isFailure(normalizeDomainPatternConfigs(storage))).toBe(
        true
      );
    });

    it("does not restore legacy rules after the current rule set is cleared", () => {
      const stored = {
        domainPatternConfigs: [],
        domainPatterns: ["legacy.example/*"],
      };
      expect(normalizeDomainPatternConfigs(stored)).toEqual(Result.succeed([]));
    });

    it("fails on malformed current config items", () => {
      const result = normalizeDomainPatternConfigs({
        domainPatternConfigs: [{ pattern: "example.com/*" }],
      });

      expect(Result.isFailure(result)).toBe(true);
      if (Result.isFailure(result)) {
        expect(result.error).toBe("Invalid domainPatternConfig item format");
      }
    });
  });

  describe("getCurrentPatternRowFilterSetting", () => {
    it("leaves row filtering off on sites without a matching rule", () => {
      const configs = [{ enableRowFilter: true, pattern: "example.com/*" }];
      expect(
        getCurrentPatternRowFilterSetting(configs, "https://another.example/")
      ).toEqual(Result.succeed(false));
    });

    it("uses the first matching rule even when it turns filtering off", () => {
      const configs = [
        { enableRowFilter: false, pattern: "https://example.com/private/*" },
        { enableRowFilter: true, pattern: "example.com/*" },
      ];
      expect(
        getCurrentPatternRowFilterSetting(
          configs,
          "https://example.com/private/table"
        )
      ).toEqual(Result.succeed(false));
    });

    it("matches URL patterns regardless of protocol", () => {
      const configs = [{ enableRowFilter: true, pattern: "example.com/path*" }];
      for (const url of [
        "https://example.com/path/to/page",
        "http://example.com/path/to/page",
      ]) {
        const result = getCurrentPatternRowFilterSetting(configs, url);

        expect(Result.isSuccess(result)).toBe(true);
        if (Result.isSuccess(result)) {
          expect(result.value).toBe(true);
        }
      }
    });
  });
});
