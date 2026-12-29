import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import {
  buildGeminiResearchPrompt,
  handleGeminiResearchContextMenuClick,
} from "@/background/context_menu_gemini";
import { createChromeStub } from "../helpers/chromeStub";

describe("background: Gemini context menu", () => {
  it("builds a link summary prompt for a regular page without selection", () => {
    const prompt = buildGeminiResearchPrompt({
      title: "Example Article",
      url: "https://example.com/articles/1",
    });

    expect(prompt).toContain("このリンク先の内容を要約してください。");
    expect(prompt).toContain("URL: https://example.com/articles/1");
  });

  it("builds a link summary prompt for a YouTube page without selection", () => {
    const prompt = buildGeminiResearchPrompt({
      title: "Demo video - YouTube",
      url: "https://www.youtube.com/watch?v=abc123",
    });

    expect(prompt).toContain("このYouTube動画を要約してください。");
    expect(prompt).toContain("URL: https://www.youtube.com/watch?v=abc123");
  });

  it("prioritizes selected text over YouTube link summary", () => {
    const prompt = buildGeminiResearchPrompt({
      selectionText: "この発言の背景を調べたい",
      title: "Demo video - YouTube",
      url: "https://www.youtube.com/watch?v=abc123",
    });

    expect(prompt).toContain("多角的にWeb調査してください。");
    expect(prompt).toContain("調査対象:\nこの発言の背景を調べたい");
    expect(prompt).not.toContain("このYouTube動画を要約してください。");
  });

  it.each(["https://www.youtube.com/watch", "not a URL"])(
    "uses the regular link instructions for %s",
    (url) => {
      const regular = buildGeminiResearchPrompt({ url: "https://example.com" });
      const prompt = buildGeminiResearchPrompt({ url });
      expect(prompt).toBe(regular.replace("https://example.com", url));
    }
  );
});

describe("Gemini handoff fallback", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it.each(["missing tab ID", "unavailable editor", "failed tab creation"])(
    "copies the prompt back to the originating tab after %s",
    async (failure) => {
      vi.useFakeTimers();
      const chromeStub = createChromeStub();
      const create = vi
        .fn()
        .mockResolvedValue(failure === "missing tab ID" ? {} : { id: 27 });
      if (failure === "failed tab creation") {
        create.mockRejectedValueOnce(new Error("tab creation failed"));
      }
      vi.stubGlobal("chrome", {
        ...chromeStub,
        tabs: { ...chromeStub.tabs, create },
      });

      const handoff = handleGeminiResearchContextMenuClick({
        info: { menuItemId: "gemini", selectionText: "Release planning notes" },
        tabId: 12,
      });
      await vi.runAllTimersAsync();
      await handoff;

      expect(chromeStub.tabs.sendMessage).toHaveBeenCalledWith(
        12,
        expect.objectContaining({
          action: "copyToClipboard",
          text: expect.stringContaining("Release planning notes"),
        })
      );
    }
  );
});
