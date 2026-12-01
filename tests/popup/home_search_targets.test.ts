import { describe, expect, it } from "vitest";
import { resolveSearchTargets } from "@/popup/panes/home/searchTargets";
import { DEFAULT_SEARCH_ENGINE_GROUPS } from "@/search_engine_groups";
import { DEFAULT_SEARCH_ENGINES } from "@/search_engines";

describe("home search targets", () => {
  it("falls back to the default engines and groups when nothing is stored", () => {
    const targets = resolveSearchTargets(undefined, []);

    expect(targets.engines.map((engine) => engine.id)).toEqual(
      DEFAULT_SEARCH_ENGINES.filter((engine) => engine.enabled).map(
        (engine) => engine.id
      )
    );
    expect(targets.groups.map(({ group }) => group.id)).toEqual(
      DEFAULT_SEARCH_ENGINE_GROUPS.filter((group) => group.enabled).map(
        (group) => group.id
      )
    );
  });

  it("keeps stored order, drops disabled engines and groups without an enabled engine", () => {
    const targets = resolveSearchTargets(
      [
        { enabled: true, id: "b", name: "B", urlTemplate: "https://b/{query}" },
        {
          enabled: false,
          id: "a",
          name: "A",
          urlTemplate: "https://a/{query}",
        },
        { enabled: true, id: "c", name: "C", urlTemplate: "https://c/{query}" },
        { id: "broken", name: "Broken", urlTemplate: "https://no-placeholder" },
      ],
      [
        { enabled: true, engineIds: ["c", "a", "b"], id: "g1", name: "G1" },
        { enabled: true, engineIds: ["a"], id: "g2", name: "G2" },
        { enabled: false, engineIds: ["b"], id: "g3", name: "G3" },
      ]
    );

    expect(targets.engines.map((engine) => engine.id)).toEqual(["b", "c"]);
    expect(
      targets.groups.map(({ engines, group }) => [
        group.id,
        engines.map((engine) => engine.id),
      ])
    ).toEqual([["g1", ["c", "b"]]]);
  });
});
