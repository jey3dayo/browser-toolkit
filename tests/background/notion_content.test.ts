import { parse, strictObject } from "valibot";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vite-plus/test";
import { appendNotionContent } from "@/background/notion_content";
import {
  type NotionBlock,
  NotionBlocksSchema,
  notionBlockChildren,
} from "@/schemas/notion_blocks";
import { paragraph, text } from "../helpers/notionBlocks";
import {
  startNotionRequestClock,
  stubSessionStorage,
} from "../helpers/notionRequests";

const TOKEN = "ntn_dummy_content_token";
const PAGE = "00000000-0000-4000-8000-000000000005";
const CHILDREN_URL = `https://api.notion.com/v1/blocks/${PAGE}/children`;
const NOTION_REQUEST_BYTE_LIMIT = 500_000;
const NOTION_REQUEST_BLOCK_LIMIT = 1000;
const BodySchema = strictObject({ children: NotionBlocksSchema });

const network = vi.fn<typeof fetch>();

beforeEach(() => {
  network.mockReset();
  network.mockRejectedValue(new Error("Unexpected mock request"));
  vi.stubGlobal("fetch", network);
  stubSessionStorage();
  startNotionRequestClock();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function ok() {
  return Response.json({ object: "list", results: [] });
}

function apiError(status: number, code: string) {
  return Response.json(
    { code, message: "本文の断片 secret text", object: "error", status },
    { headers: { "Retry-After": "7" }, status }
  );
}

function numbered(count: number): NotionBlock[] {
  return Array.from({ length: count }, (_, index) =>
    paragraph(text(`block ${index}`))
  );
}

function sentBodies(): string[] {
  return network.mock.calls.map(([, init]) => String(init?.body));
}

function sentBatches(): NotionBlock[][] {
  return sentBodies().map(
    (body) => parse(BodySchema, JSON.parse(body)).children
  );
}

function countBlocks(blocks: NotionBlock[]): number {
  return blocks.reduce(
    (sum, block) => sum + 1 + countBlocks(notionBlockChildren(block) ?? []),
    0
  );
}

function bulletWith(children: NotionBlock[]): NotionBlock {
  return {
    bulleted_list_item: { children, rich_text: [text("item")] },
    type: "bulleted_list_item",
  };
}

function bulletWithChildren(count: number): NotionBlock {
  return bulletWith(numbered(count));
}

describe("appendNotionContent request splitting (Notion request limits)", () => {
  it("sends 250 top-level blocks as PATCH requests of 100, 100 and 50 in order", async () => {
    network.mockImplementation(() => Promise.resolve(ok()));
    const blocks = numbered(250);

    expect(await appendNotionContent(TOKEN, PAGE, blocks)).toEqual({
      saved: 250,
      total: 250,
    });

    expect(
      network.mock.calls.map(([url, init]) => [url, init?.method])
    ).toEqual(Array.from({ length: 3 }, () => [CHILDREN_URL, "PATCH"]));
    const batches = sentBatches();
    expect(batches.map((batch) => batch.length)).toEqual([100, 100, 50]);
    expect(batches.flat()).toEqual(blocks);
  });

  it("keeps every request within 1,000 blocks including nested children", async () => {
    network.mockImplementation(() => Promise.resolve(ok()));
    const blocks = Array.from({ length: 25 }, () => bulletWithChildren(100));

    expect(await appendNotionContent(TOKEN, PAGE, blocks)).toEqual({
      saved: 25,
      total: 25,
    });

    const batches = sentBatches();
    expect(batches.length).toBeGreaterThan(1);
    for (const batch of batches) {
      expect(countBlocks(batch)).toBeLessThanOrEqual(
        NOTION_REQUEST_BLOCK_LIMIT
      );
    }
    expect(batches.flat()).toEqual(blocks);
  });

  it("keeps every request body within 500,000 UTF-8 bytes", async () => {
    network.mockImplementation(() => Promise.resolve(ok()));
    const blocks = Array.from({ length: 100 }, () =>
      paragraph(text("あ".repeat(2000)))
    );

    expect(await appendNotionContent(TOKEN, PAGE, blocks)).toEqual({
      saved: 100,
      total: 100,
    });

    const bodies = sentBodies();
    expect(bodies.length).toBeGreaterThan(1);
    for (const body of bodies) {
      expect(new TextEncoder().encode(body).byteLength).toBeLessThanOrEqual(
        NOTION_REQUEST_BYTE_LIMIT
      );
    }
    expect(sentBatches().flat()).toEqual(blocks);
  });
});

describe("appendNotionContent block that cannot fit in any request", () => {
  const nestedTooMany = bulletWith(
    Array.from({ length: 11 }, () => bulletWithChildren(100))
  );
  const tooLarge = paragraph(
    ...Array.from({ length: 100 }, () => text("あ".repeat(2000)))
  );

  it.each([
    { block: nestedTooMany, name: "more than 1,000 blocks" },
    { block: tooLarge, name: "more than 500,000 bytes" },
  ])(
    "stops before a single block of $name and keeps the earlier blocks saved",
    async ({ block }) => {
      network.mockImplementation(() => Promise.resolve(ok()));
      const blocks = [...numbered(3), block, ...numbered(2)];

      expect(await appendNotionContent(TOKEN, PAGE, blocks)).toEqual({
        error: { kind: "validation" },
        saved: 3,
        total: 6,
      });

      expect(sentBatches()).toEqual([blocks.slice(0, 3)]);
    }
  );

  it("sends nothing when the first block cannot fit", async () => {
    expect(
      await appendNotionContent(TOKEN, PAGE, [nestedTooMany, ...numbered(2)])
    ).toEqual({
      error: { kind: "validation" },
      saved: 0,
      total: 3,
    });
    expect(network).not.toHaveBeenCalled();
  });
});

describe("appendNotionContent failure in the middle (never resend, never recreate)", () => {
  it.each([
    { code: "validation_error", kind: "validation", status: 400 },
    { code: "restricted_resource", kind: "forbidden", status: 403 },
    { code: "rate_limited", kind: "rate-limited", status: 429 },
    { code: "service_unavailable", kind: "overloaded", status: 529 },
  ])(
    "reports a confirmed $status as $kind without a message and stops after 100 saved",
    async ({ code, kind, status }) => {
      network
        .mockResolvedValueOnce(ok())
        .mockResolvedValueOnce(apiError(status, code));

      const result = await appendNotionContent(TOKEN, PAGE, numbered(250));

      expect(result).toMatchObject({
        error: { kind, status },
        saved: 100,
        total: 250,
      });
      expect(result.error).not.toHaveProperty("message");
      expect(network).toHaveBeenCalledTimes(2);
    }
  );

  it("keeps the retry time of a rate limit", async () => {
    network
      .mockResolvedValueOnce(ok())
      .mockResolvedValueOnce(apiError(429, "rate_limited"));

    const result = await appendNotionContent(TOKEN, PAGE, numbered(250));

    expect(result.error?.retryAt).toEqual(expect.any(String));
  });

  it.each([
    { name: "HTTP 500", respond: () => apiError(500, "internal_server_error") },
    { name: "HTTP 503", respond: () => apiError(503, "service_unavailable") },
  ])(
    "treats $name as an unknown outcome and does not resend",
    async ({ respond }) => {
      network.mockResolvedValueOnce(ok()).mockResolvedValueOnce(respond());

      const result = await appendNotionContent(TOKEN, PAGE, numbered(250));

      expect(result).toMatchObject({
        error: { kind: "unknown-outcome" },
        saved: 100,
        total: 250,
      });
      expect(result.error).not.toHaveProperty("message");
      expect(network).toHaveBeenCalledTimes(2);
    }
  );

  it("treats a dropped connection as an unknown outcome and does not resend", async () => {
    network
      .mockResolvedValueOnce(ok())
      .mockRejectedValueOnce(new TypeError("Connection dropped"));

    expect(await appendNotionContent(TOKEN, PAGE, numbered(250))).toEqual({
      error: { kind: "unknown-outcome" },
      saved: 100,
      total: 250,
    });
    expect(network).toHaveBeenCalledTimes(2);
  });
});
