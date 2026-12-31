import { describe, expect, it } from "vite-plus/test";
import { nextTheme } from "@/ui/themeCycle";

describe("themeCycle", () => {
  it("cycles themes in a stable order", () => {
    expect(nextTheme("auto")).toBe("light");
    expect(nextTheme("light")).toBe("dark");
    expect(nextTheme("dark")).toBe("auto");
  });
});
