import { Result } from "@praha/byethrow";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vite-plus/test";
import { isRecord } from "@/utils/guards";
import { type ChromeStub, createChromeStub } from "../helpers/chromeStub";

function sentMessageRoles(rawBody: string): string[] {
  const parsed: unknown = JSON.parse(rawBody);
  if (!(isRecord(parsed) && Array.isArray(parsed.messages))) {
    return [];
  }
  return parsed.messages.map((message: unknown) =>
    isRecord(message) && typeof message.role === "string" ? message.role : ""
  );
}

describe("background: chat follow-up history guard", () => {
  let chromeStub: ChromeStub;

  beforeEach(() => {
    vi.resetModules();
    chromeStub = createChromeStub({ listeners: [] });
    chromeStub.storage.local.get.mockImplementation(
      (keys: string[], callback: (items: unknown) => void) => {
        chromeStub.runtime.lastError = null;
        const keyList = Array.isArray(keys) ? keys : [String(keys)];
        const items: Record<string, unknown> = {};
        if (keyList.includes("anthropicApiToken")) {
          items.anthropicApiToken = "sk-ant-test";
        }
        if (keyList.includes("aiProvider")) {
          items.aiProvider = "anthropic";
        }
        callback(items);
      }
    );
    vi.stubGlobal("chrome", chromeStub);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("rejects an empty history instead of sending a trailing assistant turn", async () => {
    // 合成した「了解しました」assistant turn が末尾に残ると prefill 扱いになり、
    // Claude 4.6 以降は 400 を返す。送信前に弾く。
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    const { chatFollowUpWithAi } = await import("@/background/ai_requests");

    const result = await chatFollowUpWithAi([], "ページの本文");

    expect(Result.isFailure(result)).toBe(true);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("rejects a history whose last turn is from the assistant", async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    const { chatFollowUpWithAi } = await import("@/background/ai_requests");

    const result = await chatFollowUpWithAi(
      [
        { content: "質問", role: "user" },
        { content: "回答", role: "assistant" },
      ],
      "ページの本文"
    );

    expect(Result.isFailure(result)).toBe(true);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("sends the request when the history ends with a user turn", async () => {
    let sentBody = "";
    const fetchSpy = vi.fn((_url: string, options?: unknown) => {
      if (isRecord(options) && typeof options.body === "string") {
        sentBody = options.body;
      }
      return Promise.resolve({
        json: () => Promise.resolve({ content: [{ text: "ok" }] }),
        ok: true,
        status: 200,
      });
    });
    vi.stubGlobal("fetch", fetchSpy);
    const { chatFollowUpWithAi } = await import("@/background/ai_requests");

    const result = await chatFollowUpWithAi(
      [{ content: "質問", role: "user" }],
      "ページの本文"
    );

    expect(Result.isSuccess(result)).toBe(true);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(sentMessageRoles(sentBody).at(-1)).toBe("user");
  });

  it("sends only the latest 20 turns and omits blank page context", async () => {
    const fetchSpy = vi.fn<typeof fetch>(async () =>
      Response.json({ content: [{ text: "ok" }] })
    );
    vi.stubGlobal("fetch", fetchSpy);
    const { chatFollowUpWithAi } = await import("@/background/ai_requests");
    const history = Array.from({ length: 23 }, (_, index) => ({
      content: `turn ${index + 1}`,
      role: index % 2 === 0 ? ("user" as const) : ("assistant" as const),
    }));

    const result = await chatFollowUpWithAi(history, " \n\t ");

    expect(Result.isSuccess(result)).toBe(true);
    const rawBody = fetchSpy.mock.lastCall?.[1]?.body;
    const body: unknown = JSON.parse(String(rawBody));
    expect(isRecord(body) && body.messages).toEqual(history.slice(3));
  });
});
