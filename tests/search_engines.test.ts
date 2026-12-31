import { describe, expect, it } from "vite-plus/test";
import {
  MAX_SEARCH_ENGINE_GROUPS,
  normalizeSearchEngineGroups,
  resolveGroupSearchEngines,
} from "@/search_engine_groups";
import {
  BUILTIN_SEARCH_ENGINE_IDS,
  buildEngineSearchUrl,
  buildSearchUrl,
  DEFAULT_SEARCH_ENGINES,
  MAX_SEARCH_ENGINES,
  normalizeSearchEngines,
} from "@/search_engines";

describe("search engines", () => {
  it("builds a search URL with page metadata placeholders", () => {
    expect(
      buildSearchUrl(
        "https://example.com/research?q={query}&url={url}&title={title}",
        {
          query: "Gemini Web 調査",
          title: "Browser Toolkit",
          url: "https://example.com/page?a=1",
        }
      )
    ).toBe(
      "https://example.com/research?q=Gemini%20Web%20%E8%AA%BF%E6%9F%BB&url=https%3A%2F%2Fexample.com%2Fpage%3Fa%3D1&title=Browser%20Toolkit"
    );
  });

  it("builds the Kakaku search URL with the Shift_JIS encoded query", () => {
    const kakaku = DEFAULT_SEARCH_ENGINES.find(
      (engine) => engine.id === BUILTIN_SEARCH_ENGINE_IDS.KAKAKU
    );

    expect(kakaku).toBeDefined();
    if (!kakaku) {
      return;
    }

    expect(buildSearchUrl(kakaku.urlTemplate, "掃除機", kakaku.encoding)).toBe(
      "https://kakaku.com/search_results/%91%7C%8F%9C%8B%40/"
    );
  });

  it("builds an engine URL with its own encoding and the tab values", () => {
    expect(
      buildEngineSearchUrl(
        {
          enabled: true,
          encoding: "shift_jis",
          id: "engine:sjis",
          name: "Sjis",
          urlTemplate: "https://s.test/?q={query}&t={title}&u={url}",
        },
        { query: "あ", title: "T T", url: "https://p.test/" }
      )
    ).toBe("https://s.test/?q=%82%A0&t=T%20T&u=https%3A%2F%2Fp.test%2F");
  });

  it("resolves a group to its enabled engines in group order", () => {
    const engines = [
      { enabled: true, id: "a", name: "A", urlTemplate: "https://a/{query}" },
      { enabled: false, id: "b", name: "B", urlTemplate: "https://b/{query}" },
      { enabled: true, id: "c", name: "C", urlTemplate: "https://c/{query}" },
    ];

    expect(
      resolveGroupSearchEngines(
        {
          enabled: true,
          engineIds: ["c", "b", "missing", "a"],
          id: "group:x",
          name: "X",
        },
        engines
      ).map((engine) => engine.id)
    ).toEqual(["c", "a"]);
  });
});

describe("saved search configuration", () => {
  it("discards engines that cannot insert a query, keeps legacy engines enabled, and retains the first valid engines up to the limit", () => {
    const engines = Array.from(
      { length: MAX_SEARCH_ENGINES + 1 },
      (_, index) => ({
        id: String(index),
        name: `Search ${index}`,
        urlTemplate: "https://example.com/?q={query}",
      })
    );
    const invalid = {
      id: "broken",
      name: "Broken",
      urlTemplate: "https://example.com/",
    };

    const normalized = normalizeSearchEngines([invalid, ...engines]);

    expect(normalized.map(({ id }) => id)).toEqual(
      engines.slice(0, -1).map(({ id }) => id)
    );
    expect(normalized[0]?.enabled).toBe(true);
  });

  it("discards empty groups and retains the first valid groups up to the limit", () => {
    const groups = Array.from(
      { length: MAX_SEARCH_ENGINE_GROUPS + 1 },
      (_, index) => ({
        engineIds: ["custom-search"],
        id: String(index),
        name: `Group ${index}`,
      })
    );
    const empty = { engineIds: [], id: "empty", name: "Empty" };

    const normalized = normalizeSearchEngineGroups([empty, ...groups]);

    expect(normalized.map(({ id }) => id)).toEqual(
      groups.slice(0, -1).map(({ id }) => id)
    );
  });
});
