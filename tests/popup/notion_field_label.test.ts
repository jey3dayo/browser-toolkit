import { describe, expect, it } from "vite-plus/test";
import { splitTail } from "@/popup/panes/notion/NotionFieldLabel";

describe("splitTail", () => {
  it.each([
    ["閲覧数のランキング", "閲覧数の", "ランキング"],
    ["読んだ後の感想メモ", "読んだ後の感想", "メモ"],
    ["読書の数", "読書", "の数"],
    ["ID", "", "ID"],
  ])("keeps the last word of %s with the mark", (name, head, tail) => {
    expect(splitTail(name)).toEqual([head, tail]);
  });

  it("keeps two characters of a word longer than six", () => {
    expect(splitTail(`ID ${"W".repeat(80)}`)).toEqual([
      `ID ${"W".repeat(78)}`,
      "WW",
    ]);
  });

  it("falls back to two characters when the name ends in a symbol", () => {
    expect(splitTail("名前（任意）")).toEqual(["名前（任", "意）"]);
  });
});
