import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createNotionPage } from "@/background/notion";
import type { NotionCreatePageInput, NotionForm } from "@/schemas/notion";
import {
  startNotionRequestClock,
  stubSessionStorage,
} from "../helpers/notionRequests";

const TOKEN = "ntn_dummy_test_token";
const ORIGIN = "https://api.notion.com";
const DATABASE = "00000000-0000-4000-8000-000000000001";
const SOURCE = "00000000-0000-4000-8000-000000000002";
const CREATED = "00000000-0000-4000-8000-000000000005";
const FORM = "00000000-0000-4000-8000-000000000006";
const CREATED_URL = "https://www.notion.so/created";
const SOURCE_URL = "https://example.test/article?id=1#top";
const URL_COLUMN = "url%3A";
const SCHEMA_REQUEST = [`${ORIGIN}/v1/data_sources/${SOURCE}`, "GET"];
const QUERY_REQUEST = [`${ORIGIN}/v1/data_sources/${SOURCE}/query`, "POST"];
const CREATE_REQUEST = [`${ORIGIN}/v1/pages`, "POST"];

const DETECTING_FORM: NotionForm = {
  clipAction: "bookmark",
  databaseId: DATABASE,
  dataSourceId: SOURCE,
  defaults: [],
  detectExistingPages: true,
  id: FORM,
  revision: 1,
  schemaVersion: 2,
  urlPropertyId: URL_COLUMN,
};
const INPUT: NotionCreatePageInput = {
  title: "Article",
  url: SOURCE_URL,
  values: [],
};

const network = vi.fn<typeof fetch>();

function schemaResponse() {
  return Response.json({
    id: SOURCE,
    in_trash: false,
    object: "data_source",
    parent: { database_id: DATABASE, type: "database_id" },
    properties: {
      Title: { id: "title", name: "Title", title: {}, type: "title" },
      URL: { id: URL_COLUMN, name: "URL", type: "url", url: {} },
    },
  });
}

function pageId(index: number): string {
  return `00000000-0000-4000-8000-0000000001${String(index).padStart(2, "0")}`;
}

function row(
  index: number,
  url: string | null,
  overrides: Record<string, unknown> = {}
) {
  return {
    id: pageId(index),
    object: "page",
    properties: {
      Notes: { id: "notes", rich_text: [], type: "rich_text" },
      Title: {
        id: "title",
        title: [{ plain_text: "Saved " }, { plain_text: `article ${index}` }],
        type: "title",
      },
      URL: { id: URL_COLUMN, type: "url", url },
    },
    url: `https://www.notion.so/existing-${index}`,
    ...overrides,
  };
}

function queryResponse(results: unknown[], hasMore = false) {
  return Response.json({
    has_more: hasMore,
    next_cursor: hasMore ? "cursor" : null,
    object: "list",
    results,
  });
}

function createdResponse() {
  return Response.json({
    id: CREATED,
    object: "page",
    parent: { data_source_id: SOURCE, type: "data_source_id" },
    url: CREATED_URL,
  });
}

function requests() {
  return network.mock.calls.map(([url, init]) => [url, init?.method ?? "GET"]);
}

function requestBody(index: number): unknown {
  const body = network.mock.calls[index]?.[1]?.body;
  return typeof body === "string" ? JSON.parse(body) : undefined;
}

function existing(index: number) {
  return {
    pageId: pageId(index),
    title: `Saved article ${index}`,
    url: `https://www.notion.so/existing-${index}`,
  };
}

const CREATED_PAGE = {
  type: "Success",
  value: { pageId: CREATED, url: CREATED_URL },
};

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

describe("Notion existing page detection", () => {
  it("creates the page without querying when detection is off", async () => {
    network
      .mockResolvedValueOnce(schemaResponse())
      .mockResolvedValueOnce(createdResponse());

    expect(
      await createNotionPage(
        TOKEN,
        { ...DETECTING_FORM, detectExistingPages: false },
        INPUT
      )
    ).toEqual(CREATED_PAGE);
    expect(requests()).toEqual([SCHEMA_REQUEST, CREATE_REQUEST]);
  });

  it("does not query when the form has no URL column to compare against", async () => {
    network
      .mockResolvedValueOnce(schemaResponse())
      .mockResolvedValueOnce(createdResponse());

    expect(
      await createNotionPage(
        TOKEN,
        { ...DETECTING_FORM, urlPropertyId: undefined },
        INPUT
      )
    ).toEqual(CREATED_PAGE);
    expect(requests()).toEqual([SCHEMA_REQUEST, CREATE_REQUEST]);
  });

  it("queries the destination for the unmodified URL in the assigned column and creates the page when nothing matches", async () => {
    network
      .mockResolvedValueOnce(schemaResponse())
      .mockResolvedValueOnce(queryResponse([]))
      .mockResolvedValueOnce(createdResponse());

    expect(await createNotionPage(TOKEN, DETECTING_FORM, INPUT)).toEqual(
      CREATED_PAGE
    );
    expect(requests()).toEqual([SCHEMA_REQUEST, QUERY_REQUEST, CREATE_REQUEST]);
    expect(requestBody(1)).toMatchObject({
      filter: { property: URL_COLUMN, url: { equals: SOURCE_URL } },
      result_type: "page",
    });
  });

  it("returns the matching page and does not create another one", async () => {
    network
      .mockResolvedValueOnce(schemaResponse())
      .mockResolvedValueOnce(queryResponse([row(1, SOURCE_URL)]));

    expect(await createNotionPage(TOKEN, DETECTING_FORM, INPUT)).toEqual({
      type: "Success",
      value: { existing: [existing(1)], more: false },
    });
    expect(requests()).toEqual([SCHEMA_REQUEST, QUERY_REQUEST]);
  });

  it("creates the page without querying when the user chose to save a duplicate", async () => {
    network
      .mockResolvedValueOnce(schemaResponse())
      .mockResolvedValueOnce(createdResponse());

    expect(await createNotionPage(TOKEN, DETECTING_FORM, INPUT, true)).toEqual(
      CREATED_PAGE
    );
    expect(requests()).toEqual([SCHEMA_REQUEST, CREATE_REQUEST]);
  });

  it.each([
    ["a different letter case", "https://example.test/Article?id=1#top"],
    ["a trailing slash", "https://example.test/article/?id=1#top"],
    ["no query string", "https://example.test/article#top"],
    ["no fragment", "https://example.test/article?id=1"],
    ["an empty value", null],
  ])(
    "does not treat a returned page with %s as the same URL",
    async (_case, url) => {
      network
        .mockResolvedValueOnce(schemaResponse())
        .mockResolvedValueOnce(queryResponse([row(1, url)]))
        .mockResolvedValueOnce(createdResponse());

      expect(await createNotionPage(TOKEN, DETECTING_FORM, INPUT)).toEqual(
        CREATED_PAGE
      );
    }
  );

  it("keeps only exact matches that are not in the trash", async () => {
    network
      .mockResolvedValueOnce(schemaResponse())
      .mockResolvedValueOnce(
        queryResponse([
          row(1, "https://example.test/ARTICLE?id=1#top"),
          row(2, SOURCE_URL, { in_trash: true }),
          row(3, SOURCE_URL),
        ])
      );

    expect(await createNotionPage(TOKEN, DETECTING_FORM, INPUT)).toEqual({
      type: "Success",
      value: { existing: [existing(3)], more: false },
    });
  });

  it("returns an empty title for a matching page without one", async () => {
    network.mockResolvedValueOnce(schemaResponse()).mockResolvedValueOnce(
      queryResponse([
        row(1, SOURCE_URL, {
          properties: {
            Title: { id: "title", title: [], type: "title" },
            URL: { id: URL_COLUMN, type: "url", url: SOURCE_URL },
          },
        }),
      ])
    );

    expect(await createNotionPage(TOKEN, DETECTING_FORM, INPUT)).toMatchObject({
      value: { existing: [{ title: "" }] },
    });
  });

  it("returns the first five matches and reports that more exist", async () => {
    network
      .mockResolvedValueOnce(schemaResponse())
      .mockResolvedValueOnce(
        queryResponse([1, 2, 3, 4, 5, 6].map((index) => row(index, SOURCE_URL)))
      );

    expect(await createNotionPage(TOKEN, DETECTING_FORM, INPUT)).toEqual({
      type: "Success",
      value: { existing: [1, 2, 3, 4, 5].map(existing), more: true },
    });
  });

  it("reports that more exist when Notion has further result pages", async () => {
    network
      .mockResolvedValueOnce(schemaResponse())
      .mockResolvedValueOnce(queryResponse([row(1, SOURCE_URL)], true));

    expect(await createNotionPage(TOKEN, DETECTING_FORM, INPUT)).toEqual({
      type: "Success",
      value: { existing: [existing(1)], more: true },
    });
  });

  describe("when the lookup cannot be completed", () => {
    function expectNotCreated() {
      expect(requests()).toEqual([SCHEMA_REQUEST, QUERY_REQUEST]);
    }

    it("stops before creating the page when the connection drops", async () => {
      network
        .mockResolvedValueOnce(schemaResponse())
        .mockRejectedValueOnce(new TypeError("Connection dropped"));

      expect(await createNotionPage(TOKEN, DETECTING_FORM, INPUT)).toEqual({
        error: { kind: "network", step: "existing-pages" },
        type: "Failure",
      });
      expectNotCreated();
    });

    it("stops with the API error and hides the URL from its message", async () => {
      network.mockResolvedValueOnce(schemaResponse()).mockResolvedValueOnce(
        Response.json(
          {
            code: "rate_limited",
            message: `Too many requests for ${SOURCE_URL}`,
            object: "error",
            status: 429,
          },
          { headers: { "Retry-After": "30" }, status: 429 }
        )
      );

      const result = await createNotionPage(TOKEN, DETECTING_FORM, INPUT);

      expect(result).toMatchObject({
        error: {
          code: "rate_limited",
          kind: "rate-limited",
          status: 429,
          step: "existing-pages",
        },
        type: "Failure",
      });
      expect(JSON.stringify(result)).not.toContain("example.test");
      expectNotCreated();
    });

    it("stops when the response is not a page list", async () => {
      network
        .mockResolvedValueOnce(schemaResponse())
        .mockResolvedValueOnce(Response.json({ object: "list" }));

      expect(await createNotionPage(TOKEN, DETECTING_FORM, INPUT)).toEqual({
        error: { kind: "invalid-response", step: "existing-pages" },
        type: "Failure",
      });
      expectNotCreated();
    });

    it("stops when a returned page does not carry the compared column", async () => {
      network.mockResolvedValueOnce(schemaResponse()).mockResolvedValueOnce(
        queryResponse([
          row(1, SOURCE_URL, {
            properties: {
              Title: { id: "title", title: [], type: "title" },
            },
          }),
        ])
      );

      expect(await createNotionPage(TOKEN, DETECTING_FORM, INPUT)).toEqual({
        error: { kind: "invalid-response", step: "existing-pages" },
        type: "Failure",
      });
      expectNotCreated();
    });

    it("stops when no returned page matches exactly but Notion has further result pages", async () => {
      network
        .mockResolvedValueOnce(schemaResponse())
        .mockResolvedValueOnce(
          queryResponse([row(1, "https://example.test/ARTICLE?id=1#top")], true)
        );

      expect(await createNotionPage(TOKEN, DETECTING_FORM, INPUT)).toEqual({
        error: { kind: "invalid-response", step: "existing-pages" },
        type: "Failure",
      });
      expectNotCreated();
    });
  });

  it("rejects an invalid URL before querying", async () => {
    network.mockResolvedValueOnce(schemaResponse());

    expect(
      await createNotionPage(TOKEN, DETECTING_FORM, {
        ...INPUT,
        url: "not a url",
      })
    ).toEqual({
      error: { kind: "validation", propertyId: URL_COLUMN },
      type: "Failure",
    });
    expect(requests()).toEqual([SCHEMA_REQUEST]);
  });
});
