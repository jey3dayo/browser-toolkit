import { Result } from "@praha/byethrow";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vite-plus/test";
import {
  createNotionPage,
  discoverNotionDatabases,
  getNotionDatabaseSchema,
  listNotionDatabases,
  overwriteNotionPage,
  testNotionConnection,
} from "@/background/notion";
import { initializeDiscoveryDebugMode } from "@/background/notion_destination_diagnostics";
import type { NotionCreatePageInput, NotionForm } from "@/schemas/notion";
import {
  startNotionRequestClock,
  stubSessionStorage,
} from "../helpers/notionRequests";

const TOKEN = "ntn_dummy_test_token";
const ORIGIN = "https://api.notion.com";
const DATABASE = "00000000-0000-4000-8000-000000000001";
const SECOND_DATABASE = "00000000-0000-4000-8000-000000000007";
const SOURCE = "00000000-0000-4000-8000-000000000002";
const SECOND_SOURCE = "00000000-0000-4000-8000-000000000003";
const THIRD_SOURCE = "00000000-0000-4000-8000-000000000004";
const PAGE = "00000000-0000-4000-8000-000000000005";
const FORM = "00000000-0000-4000-8000-000000000006";
const PAGE_URL = "https://www.notion.so/page-00000000000040008000000000000005";
const SOURCE_URL = "https://example.test/article";
const OPTION = { id: "on%2B", name: "Existing" };
const FORM_DATA: NotionForm = {
  clipAction: "bookmark",
  databaseId: DATABASE,
  dataSourceId: SOURCE,
  defaults: [],
  detectExistingPages: false,
  id: FORM,
  revision: 1,
  schemaVersion: 2,
  urlPropertyId: "url%3A",
};
const INPUT: NotionCreatePageInput = {
  title: "Article",
  url: SOURCE_URL,
  values: [],
};

const properties = {
  "Another URL": {
    id: "optional-url",
    name: "Another URL",
    type: "url",
    url: {},
  },
  Check: { checkbox: {}, id: "check", name: "Check", type: "checkbox" },
  Count: {
    id: "count",
    name: "Count",
    number: { format: "number" },
    type: "number",
  },
  Date: { date: {}, id: "date", name: "Date", type: "date" },
  Email: { email: {}, id: "email", name: "Email", type: "email" },
  Formula: { formula: {}, id: "computed", name: "Formula", type: "formula" },
  Notes: { id: "notes", name: "Notes", rich_text: {}, type: "rich_text" },
  Phone: {
    id: "phone",
    name: "Phone",
    phone_number: {},
    type: "phone_number",
  },
  Select: {
    id: "select",
    name: "Select",
    select: { options: [OPTION] },
    type: "select",
  },
  Status: {
    id: "status",
    name: "Status",
    status: { options: [OPTION] },
    type: "status",
  },
  Tags: {
    id: "tags",
    multi_select: { options: [OPTION] },
    name: "Tags",
    type: "multi_select",
  },
  Title: { id: "title", name: "Title", title: {}, type: "title" },
  URL: { id: "url%3A", name: "URL", type: "url", url: {} },
};

function source(overrides: Record<string, unknown> = {}) {
  return {
    future_field: { ignored: true },
    id: SOURCE,
    in_trash: false,
    object: "data_source",
    parent: { database_id: DATABASE, type: "database_id" },
    properties,
    title: [{ plain_text: "Bookmarks" }],
    ...overrides,
  };
}

function search(
  results: unknown[],
  hasMore = false,
  cursor: string | null = null
) {
  return Response.json({
    has_more: hasMore,
    next_cursor: cursor,
    object: "list",
    results,
  });
}

function database(overrides: Record<string, unknown> = {}) {
  return Response.json({
    data_sources: [
      { id: SOURCE, name: "記事" },
      { id: SECOND_SOURCE, name: "動画" },
    ],
    id: DATABASE,
    object: "database",
    parent: { type: "workspace" },
    title: [{ plain_text: "Bookmarks" }],
    ...overrides,
  });
}

function page(overrides: Record<string, unknown> = {}) {
  return Response.json({
    id: PAGE,
    object: "page",
    parent: { data_source_id: SOURCE, type: "data_source_id" },
    url: PAGE_URL,
    ...overrides,
  });
}

function apiError(
  status: number,
  code: string,
  details: Record<string, unknown> = {}
) {
  return Response.json(
    {
      code,
      message: "An error occurred",
      object: "error",
      status,
      ...details,
    },
    { status }
  );
}

const network = vi.fn<typeof fetch>();

function requestBody(index: number): unknown {
  const body = network.mock.calls[index]?.[1]?.body;
  expect(typeof body).toBe("string");
  return typeof body === "string" ? JSON.parse(body) : undefined;
}

function requests() {
  return network.mock.calls.map(([url, init]) => [url, init?.method]);
}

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

function captureDiscoveryLogs(
  debugMode: boolean,
  initialMode = Promise.resolve({ debugMode }),
  finishSave = Promise.resolve()
) {
  const stored: Record<string, unknown> = { debugMode };
  const listeners: ((
    changes: Record<string, chrome.storage.StorageChange>,
    area: string
  ) => void)[] = [];
  vi.stubGlobal("__MBU_IS_VITEST__", false);
  vi.stubGlobal("chrome", {
    storage: {
      local: {
        get: (keys: string[], callback?: (result: object) => void) => {
          if (keys.includes("debugMode") && !callback) {
            return initialMode;
          }
          const values = Object.fromEntries(
            keys.map((key) => [key, stored[key]])
          );
          callback?.(values);
          return Promise.resolve(values);
        },
        set: (values: object, callback: () => void) => {
          finishSave.then(() => {
            Object.assign(stored, values);
            callback();
          });
        },
      },
      onChanged: {
        addListener: (listener: (typeof listeners)[number]) => {
          listeners.push(listener);
        },
      },
      session: {
        get: () => Promise.resolve({}),
        set: () => Promise.resolve(),
      },
    },
  });
  const consoleLog = vi.spyOn(console, "log").mockImplementation(() => {});
  initializeDiscoveryDebugMode();
  return {
    consoleLog,
    setDebugMode(enabled: boolean) {
      stored.debugMode = enabled;
      for (const listener of listeners) {
        listener({ debugMode: { newValue: enabled } }, "local");
      }
    },
    stored,
  };
}

describe("Notion destination discovery diagnostics", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("records a malformed later search page and candidate exclusions without changing the partial result", async () => {
    const { stored, consoleLog } = captureDiscoveryLogs(true);
    const titleSecret = "other-service-key-without-a-known-prefix";
    network
      .mockResolvedValueOnce(
        search(
          [
            source(),
            source({ id: SECOND_SOURCE }),
            source({ id: THIRD_SOURCE, title: [{ plain_text: titleSecret }] }),
          ],
          true,
          "next"
        )
      )
      .mockResolvedValueOnce(search([{ id: TOKEN }]))
      .mockResolvedValueOnce(
        database({
          data_sources: [
            { id: SOURCE, name: "Articles" },
            { id: SECOND_SOURCE, name: "Articles" },
          ],
          parent: { page_id: PAGE, type: "page_id" },
          title: [{ plain_text: `Bookmarks ${TOKEN} ${titleSecret}` }],
        })
      )
      .mockResolvedValueOnce(apiError(403, "restricted_resource"));
    expect(await listNotionDatabases(TOKEN)).toEqual(
      Result.succeed({ incomplete: true, options: [] })
    );
    await vi.waitFor(() => expect(stored.debugLogs).toBeDefined());
    expect(stored.debugLogs).toEqual([
      expect.objectContaining({
        context: "notion-destinations",
        data: {
          counts: {
            "display-name-collision": 2,
            "parent-label-unresolved": 1,
            "search-invalid-response": 1,
            "source-missing-from-database": 1,
          },
          diagnostics: expect.arrayContaining([
            { page: 2, reason: "search-invalid-response" },
            {
              databaseId: DATABASE,
              parentType: "page_id",
              reason: "parent-label-unresolved",
            },
            expect.objectContaining({
              databaseId: DATABASE,
              dataSourceId: THIRD_SOURCE,
              reason: "source-missing-from-database",
            }),
            ...[SOURCE, SECOND_SOURCE].map((dataSourceId) => ({
              collisionCount: 1,
              databaseId: DATABASE,
              dataSourceId,
              reason: "display-name-collision",
            })),
          ]),
          omittedDiagnosticCount: 0,
          optionCount: 0,
          searchedSourceCount: 3,
        },
        message: "discovery summary",
      }),
    ]);
    expect(JSON.stringify(stored.debugLogs)).not.toContain(TOKEN);
    expect(JSON.stringify(consoleLog.mock.calls)).not.toContain(TOKEN);
    expect(JSON.stringify(stored.debugLogs)).not.toContain(titleSecret);
    expect(JSON.stringify(consoleLog.mock.calls)).not.toContain(titleSecret);
    expect(JSON.stringify(stored.debugLogs)).not.toContain("Bookmarks");
  });

  it.each([
    {
      label: "missing",
      response: () => apiError(404, "object_not_found", { message: TOKEN }),
    },
    { label: "unreachable", response: () => Promise.reject(new Error(TOKEN)) },
    { label: "malformed", response: () => database({ data_sources: TOKEN }) },
    { label: "trashed", response: () => database({ in_trash: true }) },
  ])(
    "excludes a $label database and records a diagnostic",
    async ({ response }) => {
      const { stored } = captureDiscoveryLogs(true);
      network
        .mockResolvedValueOnce(search([source({ title: [] })]))
        .mockImplementationOnce(async () => response());
      expect(await listNotionDatabases(TOKEN)).toMatchObject(
        Result.succeed({ incomplete: true, options: [] })
      );
      await vi.waitFor(() =>
        expect(stored.debugLogs).toEqual([
          expect.objectContaining({
            data: expect.objectContaining({
              diagnostics: expect.arrayContaining([expect.anything()]),
            }),
          }),
        ])
      );
    }
  );

  it("starts discovery before mode is loaded and returns before debug storage saves", async () => {
    const initialMode = Promise.withResolvers<{ debugMode: boolean }>();
    const finishSave = Promise.withResolvers<void>();
    const response = Promise.withResolvers<Response>();
    const { stored } = captureDiscoveryLogs(
      true,
      initialMode.promise,
      finishSave.promise
    );
    network.mockReturnValueOnce(response.promise);

    const discovery = listNotionDatabases(TOKEN);
    await vi.waitFor(() => expect(network).toHaveBeenCalled());
    initialMode.resolve({ debugMode: true });
    response.resolve(Response.json({}));

    expect(await discovery).toEqual(Result.fail({ kind: "invalid-response" }));
    expect(stored.debugLogs).toBeUndefined();
    finishSave.resolve();
    await vi.waitFor(() => expect(stored.debugLogs).toBeDefined());
  });

  it("honors a change to disabled during discovery, even before startup storage responds", async () => {
    const initialMode = Promise.withResolvers<{ debugMode: boolean }>();
    const response = Promise.withResolvers<Response>();
    const { consoleLog, setDebugMode, stored } = captureDiscoveryLogs(
      true,
      initialMode.promise
    );
    network.mockReturnValueOnce(response.promise);
    const discovery = listNotionDatabases(TOKEN);

    setDebugMode(false);
    initialMode.resolve({ debugMode: true });
    response.resolve(Response.json({}));
    expect(await discovery).toEqual(Result.fail({ kind: "invalid-response" }));
    expect(stored.debugLogs).toBeUndefined();
    expect(consoleLog).not.toHaveBeenCalled();
  });

  it("counts each rejected source ID once and ignores IDs admitted on any page", async () => {
    const { stored } = captureDiscoveryLogs(true);
    const rejected = source({ id: SECOND_SOURCE, in_trash: true });
    network
      .mockResolvedValueOnce(
        search([source({ in_trash: true }), rejected], true, "next")
      )
      .mockResolvedValueOnce(search([source(), rejected]));

    expect(await listNotionDatabases(TOKEN)).toEqual(
      Result.succeed({
        incomplete: false,
        options: [
          {
            databaseId: DATABASE,
            dataSourceId: SOURCE,
            label: "Bookmarks",
          },
        ],
      })
    );
    await vi.waitFor(() => expect(stored.debugLogs).toBeDefined());
    expect(stored.debugLogs).toEqual([
      expect.objectContaining({
        data: expect.objectContaining({
          counts: { "search-source-in-trash": 1 },
          diagnostics: [
            {
              databaseId: DATABASE,
              dataSourceId: SECOND_SOURCE,
              page: 1,
              reason: "search-source-in-trash",
            },
          ],
        }),
      }),
    ]);
  });

  it("keeps full counts when diagnostic detail reaches its UTF-8 byte limit", async () => {
    const { stored } = captureDiscoveryLogs(true);
    const rejected = Array.from({ length: 200 }, (_, i) =>
      source({
        id: `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`,
        in_trash: true,
      })
    );
    network.mockResolvedValueOnce(search(rejected));

    expect(await listNotionDatabases(TOKEN)).toEqual(
      Result.succeed({ incomplete: false, options: [] })
    );
    await vi.waitFor(() => expect(stored.debugLogs).toBeDefined());
    const diagnosticRecord = stored.debugLogs;
    expect(diagnosticRecord).toEqual([
      expect.objectContaining({
        data: {
          counts: { "search-source-in-trash": rejected.length },
          diagnostics: expect.any(Array),
          omittedDiagnosticCount: expect.any(Number),
          optionCount: 0,
          searchedSourceCount: 0,
        },
      }),
    ]);
    const logs: readonly unknown[] = Array.isArray(diagnosticRecord)
      ? diagnosticRecord
      : [];
    const [entry] = logs;
    const data =
      entry && typeof entry === "object" && "data" in entry
        ? entry.data
        : undefined;
    if (
      !data ||
      typeof data !== "object" ||
      !("diagnostics" in data) ||
      !Array.isArray(data.diagnostics) ||
      !("omittedDiagnosticCount" in data) ||
      typeof data.omittedDiagnosticCount !== "number"
    ) {
      throw new Error("Missing discovery log details");
    }
    const { diagnostics, omittedDiagnosticCount } = data;
    expect(omittedDiagnosticCount).toBeGreaterThan(0);
    expect(diagnostics.length + omittedDiagnosticCount).toBe(rejected.length);
    expect(
      new TextEncoder().encode(JSON.stringify(diagnostics)).length
    ).toBeLessThanOrEqual(16 * 1024);
  });

  it("does not emit discovery diagnostics when debug mode is disabled", async () => {
    const { consoleLog, stored } = captureDiscoveryLogs(false);
    network.mockResolvedValueOnce(Response.json({}));
    expect(await listNotionDatabases(TOKEN)).toEqual(
      Result.fail({ kind: "invalid-response" })
    );
    expect(stored.debugLogs).toBeUndefined();
    expect(consoleLog).not.toHaveBeenCalled();
  });
});

describe("Notion API", () => {
  it("tests the current token at the fixed bot endpoint with the pinned API version", async () => {
    network.mockResolvedValueOnce(
      Response.json({
        id: FORM,
        name: "Clip Bot",
        object: "user",
        type: "bot",
        unused: "metadata",
      })
    );
    expect(await testNotionConnection(TOKEN)).toEqual({
      type: "Success",
      value: { botId: FORM, name: "Clip Bot" },
    });
    expect(requests()).toEqual([[`${ORIGIN}/v1/users/me`, "GET"]]);
    const init = network.mock.calls[0]?.[1];
    const headers = new Headers(init?.headers);
    expect(headers.get("Authorization")).toBe(`Bearer ${TOKEN}`);
    expect(headers.get("Notion-Version")).toBe("2026-03-11");
    expect(headers.has("Content-Type")).toBe(false);
    expect(init?.redirect).toBe("error");
  });

  it("follows search cursors and keeps each live source once, including sources under the same database", async () => {
    network
      .mockResolvedValueOnce(
        search(
          [
            source(),
            { id: THIRD_SOURCE, object: "data_source" },
            source({ id: THIRD_SOURCE, in_trash: true }),
          ],
          true,
          "cursor-2"
        )
      )
      .mockResolvedValueOnce(
        search(
          [
            source(),
            source({
              id: SECOND_SOURCE,
              parent: {
                data_source_id: SOURCE,
                database_id: DATABASE,
                type: "data_source_id",
              },
            }),
          ],
          false,
          "ignored-cursor"
        )
      )
      .mockResolvedValueOnce(database());

    expect(await listNotionDatabases(TOKEN)).toEqual({
      type: "Success",
      value: {
        incomplete: false,
        options: [
          {
            databaseId: DATABASE,
            dataSourceId: SOURCE,
            label: "Bookmarks",
            sourceName: "記事",
          },
          {
            databaseId: DATABASE,
            dataSourceId: SECOND_SOURCE,
            label: "Bookmarks",
            sourceName: "動画",
          },
        ],
      },
    });
    expect(requests()).toEqual([
      [`${ORIGIN}/v1/search`, "POST"],
      [`${ORIGIN}/v1/search`, "POST"],
      [`${ORIGIN}/v1/databases/${DATABASE}`, "GET"],
    ]);
    expect(requestBody(1)).toMatchObject({ start_cursor: "cursor-2" });
  });

  describe("destination discovery", () => {
    const THIRD_DATABASE = "00000000-0000-4000-8000-000000000008";
    const SECOND_PAGE = "00000000-0000-4000-8000-000000000014";

    function standalone(
      id: string,
      databaseId: string,
      title: string,
      overrides: Record<string, unknown> = {}
    ) {
      return source({
        id,
        parent: { database_id: databaseId, type: "database_id" },
        title: [{ plain_text: title }],
        ...overrides,
      });
    }

    function pageAnswer(id: string, label: string) {
      return Response.json({
        id,
        object: "page",
        properties: { Name: { title: [{ plain_text: label }], type: "title" } },
      });
    }

    function answerByPath(
      routes: Map<string, () => Response | Promise<Response>>
    ) {
      network.mockImplementation(
        async (url) =>
          routes.get(String(url).slice(ORIGIN.length))?.() ??
          apiError(404, "object_not_found")
      );
    }

    function settledState(
      discovery: ReturnType<typeof discoverNotionDatabases>
    ) {
      const state = { done: false };
      discovery.settled.then(() => {
        state.done = true;
      });
      return state;
    }

    it("answers a workspace of standalone data sources from the search alone", async () => {
      network.mockResolvedValueOnce(
        search([
          standalone(SOURCE, DATABASE, "Bookmarks", {
            icon: { emoji: "📌", type: "emoji" },
          }),
          standalone(SECOND_SOURCE, SECOND_DATABASE, "Videos", {
            icon: {
              external: { url: "https://cdn.example.com/icon.png" },
              type: "external",
            },
          }),
        ])
      );
      const discovery = discoverNotionDatabases(TOKEN);
      const options = [
        {
          databaseId: DATABASE,
          dataSourceId: SOURCE,
          icon: { emoji: "📌", type: "emoji" },
          label: "Bookmarks",
        },
        {
          databaseId: SECOND_DATABASE,
          dataSourceId: SECOND_SOURCE,
          icon: { type: "external", url: "https://cdn.example.com/icon.png" },
          label: "Videos",
        },
      ];

      expect(await discovery.candidates).toEqual(
        Result.succeed({ incomplete: false, options, resolving: false })
      );
      expect(await discovery.settled).toEqual(
        Result.succeed({ incomplete: false, options })
      );
      expect(requests()).toEqual([[`${ORIGIN}/v1/search`, "POST"]]);
    });

    it("uses the cursor from each search page to request the next page", async () => {
      network
        .mockResolvedValueOnce(search([source()], true, "cursor-2"))
        .mockResolvedValueOnce(search([], true, "cursor-3"))
        .mockResolvedValueOnce(search([]));

      await listNotionDatabases(TOKEN);

      expect(requestBody(0)).not.toHaveProperty("start_cursor");
      expect(requestBody(1)).toHaveProperty("start_cursor", "cursor-2");
      expect(requestBody(2)).toHaveProperty("start_cursor", "cursor-3");
    });

    it("returns the first page's candidates before the later search pages arrive", async () => {
      const laterPage = Promise.withResolvers<Response>();
      network
        .mockResolvedValueOnce(
          search([standalone(SOURCE, DATABASE, "Bookmarks")], true, "cursor-2")
        )
        .mockReturnValueOnce(laterPage.promise);
      const discovery = discoverNotionDatabases(TOKEN);
      const state = settledState(discovery);

      expect(await discovery.candidates).toEqual(
        Result.succeed({
          incomplete: false,
          options: [
            { databaseId: DATABASE, dataSourceId: SOURCE, label: "Bookmarks" },
          ],
          resolving: true,
        })
      );
      expect(state.done).toBe(false);

      laterPage.resolve(
        search([standalone(SECOND_SOURCE, SECOND_DATABASE, "Videos")])
      );
      expect(await discovery.settled).toEqual(
        Result.succeed({
          incomplete: false,
          options: [
            { databaseId: DATABASE, dataSourceId: SOURCE, label: "Bookmarks" },
            {
              databaseId: SECOND_DATABASE,
              dataSourceId: SECOND_SOURCE,
              label: "Videos",
            },
          ],
        })
      );
    });

    it("returns the standalone candidates before the database lookup for shared databases finishes", async () => {
      const databaseLookup = Promise.withResolvers<Response>();
      answerByPath(
        new Map([
          [
            "/v1/search",
            () =>
              search([
                standalone(SOURCE, DATABASE, "Bookmarks"),
                standalone(SECOND_SOURCE, SECOND_DATABASE, "Videos"),
                standalone(THIRD_SOURCE, SECOND_DATABASE, "Clips"),
              ]),
          ],
          [`/v1/databases/${SECOND_DATABASE}`, () => databaseLookup.promise],
        ])
      );
      const discovery = discoverNotionDatabases(TOKEN);
      const state = settledState(discovery);

      expect(await discovery.candidates).toEqual(
        Result.succeed({
          incomplete: false,
          options: [
            { databaseId: DATABASE, dataSourceId: SOURCE, label: "Bookmarks" },
          ],
          resolving: true,
        })
      );
      await vi.waitFor(() =>
        expect(requests()).toContainEqual([
          `${ORIGIN}/v1/databases/${SECOND_DATABASE}`,
          "GET",
        ])
      );
      expect(state.done).toBe(false);

      databaseLookup.resolve(
        database({
          data_sources: [
            { id: SECOND_SOURCE, name: "Movies" },
            { id: THIRD_SOURCE, name: "Short clips" },
          ],
          id: SECOND_DATABASE,
          title: [{ plain_text: "Library" }],
        })
      );
      expect(await discovery.settled).toEqual(
        Result.succeed({
          incomplete: false,
          options: [
            { databaseId: DATABASE, dataSourceId: SOURCE, label: "Bookmarks" },
            {
              databaseId: SECOND_DATABASE,
              dataSourceId: SECOND_SOURCE,
              label: "Library",
              sourceName: "Movies",
            },
            {
              databaseId: SECOND_DATABASE,
              dataSourceId: THIRD_SOURCE,
              label: "Library",
              sourceName: "Short clips",
            },
          ],
        })
      );
    });

    it("tells apart standalone sources with the same name by the page that holds their database, reading only that page", async () => {
      answerByPath(
        new Map([
          [
            "/v1/search",
            () =>
              search([
                standalone(SOURCE, DATABASE, "Bookmarks", {
                  database_parent: { page_id: PAGE, type: "page_id" },
                }),
                standalone(SECOND_SOURCE, SECOND_DATABASE, "Bookmarks", {
                  database_parent: { page_id: SECOND_PAGE, type: "page_id" },
                }),
                standalone(THIRD_SOURCE, THIRD_DATABASE, "Notes", {
                  database_parent: { page_id: PAGE, type: "page_id" },
                }),
              ]),
          ],
          [`/v1/pages/${PAGE}`, () => pageAnswer(PAGE, "Personal")],
          [`/v1/pages/${SECOND_PAGE}`, () => pageAnswer(SECOND_PAGE, "Work")],
        ])
      );

      expect(await discoverNotionDatabases(TOKEN).settled).toEqual(
        Result.succeed({
          incomplete: false,
          options: [
            {
              databaseId: DATABASE,
              dataSourceId: SOURCE,
              label: "Bookmarks",
              parentLabel: "Personal",
            },
            {
              databaseId: SECOND_DATABASE,
              dataSourceId: SECOND_SOURCE,
              label: "Bookmarks",
              parentLabel: "Work",
            },
            {
              databaseId: THIRD_DATABASE,
              dataSourceId: THIRD_SOURCE,
              label: "Notes",
            },
          ],
        })
      );
      expect(requests()).toEqual([
        [`${ORIGIN}/v1/search`, "POST"],
        [`${ORIGIN}/v1/pages/${PAGE}`, "GET"],
        [`${ORIGIN}/v1/pages/${SECOND_PAGE}`, "GET"],
      ]);
    });

    it("looks up the database of a standalone source only for its parent when the search did not report one", async () => {
      answerByPath(
        new Map([
          [
            "/v1/search",
            () =>
              search([
                standalone(SOURCE, DATABASE, "Bookmarks", {
                  database_parent: { type: "workspace" },
                }),
                standalone(SECOND_SOURCE, SECOND_DATABASE, "Bookmarks", {
                  database_parent: { future: true },
                }),
              ]),
          ],
          [
            `/v1/databases/${SECOND_DATABASE}`,
            () =>
              database({
                id: SECOND_DATABASE,
                parent: { page_id: SECOND_PAGE, type: "page_id" },
              }),
          ],
          [`/v1/pages/${SECOND_PAGE}`, () => pageAnswer(SECOND_PAGE, "Work")],
        ])
      );

      expect(await discoverNotionDatabases(TOKEN).settled).toEqual(
        Result.succeed({
          incomplete: false,
          options: [
            { databaseId: DATABASE, dataSourceId: SOURCE, label: "Bookmarks" },
            {
              databaseId: SECOND_DATABASE,
              dataSourceId: SECOND_SOURCE,
              label: "Bookmarks",
              parentLabel: "Work",
            },
          ],
        })
      );
      expect(requests()).toEqual([
        [`${ORIGIN}/v1/search`, "POST"],
        [`${ORIGIN}/v1/databases/${SECOND_DATABASE}`, "GET"],
        [`${ORIGIN}/v1/pages/${SECOND_PAGE}`, "GET"],
      ]);
    });

    it.each([
      { code: "restricted_resource", status: 403 },
      { code: "service_unavailable", status: 503 },
    ])(
      "keeps the first page's candidates and flags the list incomplete after a later $status",
      async ({ code, status }) => {
        network
          .mockResolvedValueOnce(
            search(
              [standalone(SOURCE, DATABASE, "Bookmarks")],
              true,
              "cursor-2"
            )
          )
          .mockResolvedValueOnce(apiError(status, code));
        const discovery = discoverNotionDatabases(TOKEN);

        expect(await discovery.candidates).toMatchObject(
          Result.succeed({ incomplete: false, resolving: true })
        );
        expect(await discovery.settled).toEqual(
          Result.succeed({
            incomplete: true,
            options: [
              {
                databaseId: DATABASE,
                dataSourceId: SOURCE,
                label: "Bookmarks",
              },
            ],
          })
        );
      }
    );

    it("fails both stages when the first search page fails", async () => {
      network.mockResolvedValueOnce(apiError(403, "restricted_resource"));
      const discovery = discoverNotionDatabases(TOKEN);

      const candidates = await discovery.candidates;
      expect(Result.isFailure(candidates)).toBe(true);
      expect(await discovery.settled).toEqual(candidates);
    });
  });

  it("uses the parent database title when the data source title is empty", async () => {
    network
      .mockResolvedValueOnce(search([source({ title: [] })]))
      .mockResolvedValueOnce(
        database({
          data_sources: [{ id: SOURCE, name: "" }],
          title: [{ plain_text: "Web Clips" }],
        })
      );

    expect(await listNotionDatabases(TOKEN)).toEqual({
      type: "Success",
      value: {
        incomplete: false,
        options: [
          {
            databaseId: DATABASE,
            dataSourceId: SOURCE,
            label: "Web Clips",
          },
        ],
      },
    });
  });

  it("identifies same-titled databases by visible source names", async () => {
    network
      .mockResolvedValueOnce(
        search([
          source({ title: [] }),
          source({
            id: SECOND_SOURCE,
            parent: { database_id: SECOND_DATABASE, type: "database_id" },
            title: [],
          }),
        ])
      )
      .mockResolvedValueOnce(
        database({
          data_sources: [{ id: SOURCE, name: "Articles" }],
          title: [{ plain_text: "Web Clips" }],
        })
      )
      .mockResolvedValueOnce(
        database({
          data_sources: [{ id: SECOND_SOURCE, name: "Videos" }],
          id: SECOND_DATABASE,
          title: [{ plain_text: "Web Clips" }],
        })
      );

    expect(await listNotionDatabases(TOKEN)).toEqual({
      type: "Success",
      value: {
        incomplete: false,
        options: [
          {
            databaseId: DATABASE,
            dataSourceId: SOURCE,
            label: "Web Clips",
            sourceName: "Articles",
          },
          {
            databaseId: SECOND_DATABASE,
            dataSourceId: SECOND_SOURCE,
            label: "Web Clips",
            sourceName: "Videos",
          },
        ],
      },
    });
  });

  it("keeps distinguishing supplemental names that are substrings of the database title", async () => {
    network
      .mockResolvedValueOnce(
        search([
          source({ title: [] }),
          source({
            id: SECOND_SOURCE,
            parent: { database_id: SECOND_DATABASE, type: "database_id" },
            title: [],
          }),
        ])
      )
      .mockResolvedValueOnce(
        database({
          data_sources: [{ id: SOURCE, name: "Clips" }],
          title: [{ plain_text: "Web Clips" }],
        })
      )
      .mockResolvedValueOnce(
        database({
          data_sources: [{ id: SECOND_SOURCE, name: "Web" }],
          id: SECOND_DATABASE,
          title: [{ plain_text: "Web Clips" }],
        })
      );

    const result = await listNotionDatabases(TOKEN);
    expect(Result.isSuccess(result)).toBe(true);
    if (Result.isSuccess(result)) {
      expect(result.value.options.map(({ sourceName }) => sourceName)).toEqual([
        "Clips",
        "Web",
      ]);
    }
  });

  it.each([
    {
      expected: "https://app.notion.com/p/web-clips",
      url: "https://app.notion.com/p/web-clips",
    },
    {
      expected: undefined,
      url: "https://www.notion.so.example.test/web-clips",
    },
  ])(
    "only gives the picker a URL from a verified Notion host",
    async ({ url, expected }) => {
      network
        .mockResolvedValueOnce(search([source({ title: [] })]))
        .mockResolvedValueOnce(database({ url }));
      const result = await listNotionDatabases(TOKEN);
      expect(Result.isSuccess(result)).toBe(true);
      if (Result.isSuccess(result)) {
        expect(result.value.options[0]?.url).toBe(expected);
      }
    }
  );

  it("omits sources whose parent database cannot be read and marks the results incomplete", async () => {
    network
      .mockResolvedValueOnce(
        search([source(), source({ id: SECOND_SOURCE, title: [] })])
      )
      .mockResolvedValueOnce(apiError(403, "restricted_resource"));

    expect(await listNotionDatabases(TOKEN)).toEqual(
      Result.succeed({ incomplete: true, options: [] })
    );
  });

  it("omits same-database sources with indistinguishable names", async () => {
    network
      .mockResolvedValueOnce(
        search([
          source({ title: [] }),
          source({ id: SECOND_SOURCE, title: [] }),
        ])
      )
      .mockResolvedValueOnce(
        database({ data_sources: [{ id: SOURCE }, { id: SECOND_SOURCE }] })
      );

    expect(await listNotionDatabases(TOKEN)).toEqual(
      Result.succeed({ incomplete: false, options: [] })
    );
  });

  it("reads the parent page title as the parent label of same-named databases", async () => {
    const secondPage = "00000000-0000-4000-8000-000000000014";
    function parentPage(id: string, label: string) {
      return Response.json({
        id,
        object: "page",
        properties: { Name: { title: [{ plain_text: label }], type: "title" } },
      });
    }
    const routes = new Map([
      [
        "/v1/search",
        search([
          source({ title: [] }),
          source({
            id: SECOND_SOURCE,
            parent: { database_id: SECOND_DATABASE, type: "database_id" },
            title: [],
          }),
        ]),
      ],
      [
        `/v1/databases/${DATABASE}`,
        database({
          data_sources: [{ id: SOURCE, name: "" }],
          parent: { page_id: PAGE, type: "page_id" },
          title: [{ plain_text: "Web Clips" }],
        }),
      ],
      [
        `/v1/databases/${SECOND_DATABASE}`,
        database({
          data_sources: [{ id: SECOND_SOURCE, name: "" }],
          id: SECOND_DATABASE,
          parent: { page_id: secondPage, type: "page_id" },
          title: [{ plain_text: "Web Clips" }],
        }),
      ],
      [`/v1/pages/${PAGE}`, parentPage(PAGE, "Personal Home")],
      [`/v1/pages/${secondPage}`, parentPage(secondPage, "Work Home")],
    ]);
    network.mockImplementation(
      async (url) =>
        routes.get(String(url).slice(ORIGIN.length)) ??
        apiError(404, "object_not_found")
    );

    expect(await listNotionDatabases(TOKEN)).toEqual({
      type: "Success",
      value: {
        incomplete: false,
        options: [
          {
            databaseId: DATABASE,
            dataSourceId: SOURCE,
            label: "Web Clips",
            parentLabel: "Personal Home",
          },
          {
            databaseId: SECOND_DATABASE,
            dataSourceId: SECOND_SOURCE,
            label: "Web Clips",
            parentLabel: "Work Home",
          },
        ],
      },
    });
    expect(requests()).toEqual([
      [`${ORIGIN}/v1/search`, "POST"],
      [`${ORIGIN}/v1/databases/${DATABASE}`, "GET"],
      [`${ORIGIN}/v1/databases/${SECOND_DATABASE}`, "GET"],
      [`${ORIGIN}/v1/pages/${PAGE}`, "GET"],
      [`${ORIGIN}/v1/pages/${secondPage}`, "GET"],
    ]);
  });

  it("distinguishes same-titled databases inside blocks by their containing pages", async () => {
    const firstBlock = "00000000-0000-4000-8000-000000000011";
    const secondBlock = "00000000-0000-4000-8000-000000000012";
    const nestedBlock = "00000000-0000-4000-8000-000000000013";
    const secondPage = "00000000-0000-4000-8000-000000000014";
    function containingPage(id: string, label: string) {
      return Response.json({
        id,
        object: "page",
        properties: { Name: { title: [{ plain_text: label }], type: "title" } },
      });
    }
    const routes = new Map([
      [
        "/v1/search",
        search([
          source(),
          source({
            id: SECOND_SOURCE,
            parent: { database_id: SECOND_DATABASE, type: "database_id" },
          }),
        ]),
      ],
      [
        `/v1/databases/${DATABASE}`,
        database({
          data_sources: [{ id: SOURCE, name: "Articles" }],
          parent: { block_id: firstBlock, type: "block_id" },
        }),
      ],
      [
        `/v1/databases/${SECOND_DATABASE}`,
        database({
          data_sources: [{ id: SECOND_SOURCE, name: "Articles" }],
          id: SECOND_DATABASE,
          parent: { block_id: secondBlock, type: "block_id" },
        }),
      ],
      [
        `/v1/blocks/${firstBlock}`,
        Response.json({
          id: firstBlock,
          object: "block",
          parent: { page_id: PAGE, type: "page_id" },
        }),
      ],
      [
        `/v1/blocks/${secondBlock}`,
        Response.json({
          id: secondBlock,
          object: "block",
          parent: { block_id: nestedBlock, type: "block_id" },
        }),
      ],
      [
        `/v1/blocks/${nestedBlock}`,
        Response.json({
          id: nestedBlock,
          object: "block",
          parent: { page_id: secondPage, type: "page_id" },
        }),
      ],
      [`/v1/pages/${PAGE}`, containingPage(PAGE, "Editorial")],
      [`/v1/pages/${secondPage}`, containingPage(secondPage, "Research")],
    ]);
    network.mockImplementation(
      async (url) =>
        routes.get(String(url).slice(ORIGIN.length)) ??
        apiError(404, "object_not_found")
    );
    expect(await listNotionDatabases(TOKEN)).toEqual(
      Result.succeed({
        incomplete: false,
        options: [
          {
            databaseId: DATABASE,
            dataSourceId: SOURCE,
            label: "Bookmarks",
            parentLabel: "Editorial",
          },
          {
            databaseId: SECOND_DATABASE,
            dataSourceId: SECOND_SOURCE,
            label: "Bookmarks",
            parentLabel: "Research",
          },
        ],
      })
    );
  });

  it.each([
    { label: "inaccessible", parent: "inaccessible" },
    { label: "cyclic", parent: "cyclic" },
    { label: "trashed", parent: "trashed" },
    { label: "too deep", parent: "deep" },
  ])(
    "signals incomplete discovery if a containing block is $label",
    async ({ parent }) => {
      const secondPage = "00000000-0000-4000-8000-000000000014";
      const sameNamedSources = [
        source({
          database_parent: { block_id: PAGE, type: "block_id" },
        }),
        source({
          database_parent: { page_id: secondPage, type: "page_id" },
          id: SECOND_SOURCE,
          parent: { database_id: SECOND_DATABASE, type: "database_id" },
        }),
      ];
      const routes = new Map([
        ["/v1/search", search(sameNamedSources)],
        [
          `/v1/pages/${secondPage}`,
          Response.json({
            id: secondPage,
            object: "page",
            properties: {
              Name: { title: [{ plain_text: "Research" }], type: "title" },
            },
          }),
        ],
      ]);
      const chain = [
        PAGE,
        ...Array.from(
          { length: 16 },
          (_, index) =>
            `00000000-0000-4000-8000-${String(index + 100).padStart(12, "0")}`
        ),
      ];
      const hiddenPage = "00000000-0000-4000-8000-000000000099";
      const firstBlockPath = `/v1/blocks/${PAGE}`;
      const forbiddenPath =
        parent === "deep"
          ? `/v1/blocks/${chain.at(-1)}`
          : `/v1/pages/${hiddenPage}`;

      if (parent === "inaccessible") {
        routes.set(firstBlockPath, apiError(403, "restricted_resource"));
      } else if (parent === "deep") {
        for (const [index, id] of chain.entries()) {
          routes.set(
            `/v1/blocks/${id}`,
            Response.json({
              id,
              object: "block",
              parent:
                index < chain.length - 1
                  ? { block_id: chain[index + 1], type: "block_id" }
                  : { page_id: hiddenPage, type: "page_id" },
            })
          );
        }
      } else {
        routes.set(
          firstBlockPath,
          Response.json({
            id: PAGE,
            in_trash: parent === "trashed",
            object: "block",
            parent:
              parent === "cyclic"
                ? { block_id: PAGE, type: "block_id" }
                : { page_id: hiddenPage, type: "page_id" },
          })
        );
      }
      network.mockImplementation(
        async (url) =>
          routes.get(String(url).slice(ORIGIN.length)) ??
          apiError(404, "object_not_found")
      );
      expect(await listNotionDatabases(TOKEN)).toEqual(
        Result.succeed({
          incomplete: true,
          options: [
            {
              databaseId: DATABASE,
              dataSourceId: SOURCE,
              label: "Bookmarks",
            },
            {
              databaseId: SECOND_DATABASE,
              dataSourceId: SECOND_SOURCE,
              label: "Bookmarks",
              parentLabel: "Research",
            },
          ],
        })
      );
      expect(
        requests().filter(([url]) => url === `${ORIGIN}${firstBlockPath}`)
      ).toHaveLength(1);
      expect(requests().map(([url]) => url)).not.toContain(
        `${ORIGIN}${forbiddenPath}`
      );
    }
  );

  it.each([
    { cases: [search([], true)], label: "missing cursor" },
    {
      cases: [search([], true, "repeat"), search([], true, "repeat")],
      label: "repeated cursor",
    },
  ])("rejects $label", async ({ cases }) => {
    for (const response of cases) {
      network.mockResolvedValueOnce(response);
    }
    expect(await listNotionDatabases(TOKEN)).toEqual({
      error: { kind: "invalid-response" },
      type: "Failure",
    });
    expect(network).toHaveBeenCalledTimes(cases.length);
  });

  it.each([
    {
      matches: true,
      name: "verified Notion URL",
      url: "https://www.notion.so/bookmarks",
    },
    {
      matches: false,
      name: "external URL",
      url: "https://example.test/bookmarks",
    },
  ])("supplies status groups and filters a $name", async ({ url, matches }) => {
    network
      .mockResolvedValueOnce(
        Response.json(
          source({
            properties: {
              ...properties,
              Status: {
                ...properties.Status,
                status: {
                  ...properties.Status.status,
                  groups: [
                    { id: "pending", name: "Pending", option_ids: ["on%2B"] },
                  ],
                },
              },
            },
          })
        )
      )
      .mockResolvedValueOnce(database({ url }));

    const result = await getNotionDatabaseSchema(TOKEN, FORM_DATA, true);
    if (Result.isFailure(result)) {
      throw new Error(result.error.kind);
    }
    expect(
      result.value.properties.find(({ id }) => id === "status")
    ).toMatchObject({
      groups: [{ name: "Pending", option_ids: ["on%2B"] }],
    });
    expect(result.value.databaseUrl).toBe(matches ? url : undefined);
  });

  it("returns typed writable properties and preserves encoded IDs and existing option IDs", async () => {
    network.mockResolvedValueOnce(Response.json(source()));
    expect(await getNotionDatabaseSchema(TOKEN, FORM_DATA)).toEqual({
      type: "Success",
      value: {
        databaseId: DATABASE,
        dataSourceId: SOURCE,
        properties: [
          { id: "optional-url", name: "Another URL", type: "url" },
          { id: "check", name: "Check", type: "checkbox" },
          { id: "count", name: "Count", type: "number" },
          { id: "date", name: "Date", type: "date" },
          { id: "email", name: "Email", type: "email" },
          { id: "notes", name: "Notes", type: "rich_text" },
          { id: "phone", name: "Phone", type: "phone_number" },
          { id: "select", name: "Select", options: [OPTION], type: "select" },
          { id: "status", name: "Status", options: [OPTION], type: "status" },
          { id: "tags", name: "Tags", options: [OPTION], type: "multi_select" },
          { id: "title", name: "Title", type: "title" },
          { id: "url%3A", name: "URL", type: "url" },
        ],
      },
    });
  });

  it.each([
    {
      kind: "unavailable-destination",
      overrides: {
        parent: { database_id: SECOND_SOURCE, type: "database_id" },
      },
    },
    { kind: "unavailable-destination", overrides: { in_trash: true } },
    {
      kind: "unavailable-destination",
      overrides: { properties: { Formula: properties.Formula } },
    },
    {
      kind: "invalid-response",
      overrides: {
        properties: {
          ...properties,
          Status: { id: "status", name: "Status", type: "status" },
        },
      },
    },
    {
      kind: "invalid-response",
      overrides: {
        properties: {
          ...properties,
          Title: { ...properties.Title, title: [] },
        },
      },
    },
  ])(
    "fails before POST with $kind for an unusable schema",
    async ({ kind, overrides }) => {
      network.mockResolvedValueOnce(Response.json(source(overrides)));
      expect(await createNotionPage(TOKEN, FORM_DATA, INPUT)).toEqual({
        error: { kind },
        type: "Failure",
      });
      expect(requests()).toEqual([
        [`${ORIGIN}/v1/data_sources/${SOURCE}`, "GET"],
      ]);
    }
  );

  it("validates destination IDs before any external request", async () => {
    expect(
      await getNotionDatabaseSchema(TOKEN, {
        databaseId: DATABASE,
        dataSourceId: "../../users/me",
      })
    ).toEqual({ error: { kind: "invalid-request" }, type: "Failure" });
    expect(network).not.toHaveBeenCalled();
  });

  it("writes exactly eleven supported types, omits blanks and an unchecked checkbox", async () => {
    network
      .mockResolvedValueOnce(Response.json(source()))
      .mockResolvedValueOnce(page());
    const values: NotionCreatePageInput["values"] = [
      { propertyId: "notes", type: "rich_text", value: "Plain text" },
      { propertyId: "select", type: "select", value: OPTION.id },
      { propertyId: "tags", type: "multi_select", value: [OPTION.id] },
      { propertyId: "status", type: "status", value: OPTION.id },
      { propertyId: "check", type: "checkbox", value: false },
      { propertyId: "date", type: "date", value: "2028-02-29" },
      { propertyId: "count", type: "number", value: " 12.5 " },
      { propertyId: "email", type: "email", value: "  me@example.test " },
      { propertyId: "phone", type: "phone_number", value: " +81 3-1234-5678 " },
      { propertyId: "optional-url", type: "url", value: "" },
    ];

    expect(
      await createNotionPage(TOKEN, FORM_DATA, { ...INPUT, values })
    ).toEqual({
      type: "Success",
      value: { pageId: PAGE, url: PAGE_URL },
    });
    expect(requests()).toEqual([
      [`${ORIGIN}/v1/data_sources/${SOURCE}`, "GET"],
      [`${ORIGIN}/v1/pages`, "POST"],
    ]);
    expect(requestBody(1)).toEqual({
      parent: { data_source_id: SOURCE, type: "data_source_id" },
      properties: {
        count: { number: 12.5 },
        date: { date: { start: "2028-02-29" } },
        email: { email: "me@example.test" },
        notes: {
          rich_text: [{ text: { content: "Plain text" }, type: "text" }],
        },
        phone: { phone_number: "+81 3-1234-5678" },
        select: { select: { id: "on%2B" } },
        status: { status: { id: "on%2B" } },
        tags: { multi_select: [{ id: "on%2B" }] },
        title: { title: [{ text: { content: "Article" }, type: "text" }] },
        "url%3A": { url: SOURCE_URL },
      },
    });
    const init = network.mock.calls[1]?.[1];
    expect(new Headers(init?.headers).get("Content-Type")).toBe(
      "application/json"
    );
    expect(init?.redirect).toBe("error");
  });

  it("writes a checked checkbox as true", async () => {
    network
      .mockResolvedValueOnce(Response.json(source()))
      .mockResolvedValueOnce(page());
    const values: NotionCreatePageInput["values"] = [
      { propertyId: "check", type: "checkbox", value: true },
    ];
    await createNotionPage(TOKEN, FORM_DATA, { ...INPUT, values });
    expect(requestBody(1)).toMatchObject({
      properties: { check: { checkbox: true } },
    });
  });

  it.each([
    { input: "-3", written: -3 },
    { input: "+7", written: 7 },
    { input: ".5", written: 0.5 },
    { input: "0012", written: 12 },
  ])(
    "writes the number $input as the JSON number $written",
    async ({ input, written }) => {
      network
        .mockResolvedValueOnce(Response.json(source()))
        .mockResolvedValueOnce(page());
      const values: NotionCreatePageInput["values"] = [
        { propertyId: "count", type: "number", value: input },
      ];
      await createNotionPage(TOKEN, FORM_DATA, { ...INPUT, values });
      const body = requestBody(1);
      expect(body).toMatchObject({
        properties: { count: { number: written } },
      });
    }
  );

  it.each([
    { propertyId: "count", type: "number", value: "abc" },
    { propertyId: "count", type: "number", value: "1e3" },
    { propertyId: "count", type: "number", value: "0x10" },
    { propertyId: "count", type: "number", value: "1,000" },
    { propertyId: "count", type: "number", value: "１２" },
    { propertyId: "count", type: "number", value: "   " },
    { propertyId: "count", type: "number", value: `1${"0".repeat(400)}` },
    { propertyId: "email", type: "email", value: "a".repeat(201) },
    { propertyId: "email", type: "email", value: "a@example.test\nb" },
    { propertyId: "email", type: "email", value: "   " },
    { propertyId: "phone", type: "phone_number", value: "1".repeat(201) },
    { propertyId: "phone", type: "phone_number", value: "03\r1234" },
  ] satisfies NotionCreatePageInput["values"])(
    "fails with validation and no POST for the invalid $type value",
    async (entry) => {
      network.mockResolvedValueOnce(Response.json(source()));
      expect(
        await createNotionPage(TOKEN, FORM_DATA, { ...INPUT, values: [entry] })
      ).toEqual({
        error: { kind: "validation", propertyId: entry.propertyId },
        type: "Failure",
      });
      expect(requests()).toEqual([
        [`${ORIGIN}/v1/data_sources/${SOURCE}`, "GET"],
      ]);
    }
  );

  it("accepts an email and a phone number of exactly 200 characters", async () => {
    network
      .mockResolvedValueOnce(Response.json(source()))
      .mockResolvedValueOnce(page());
    const email = "a".repeat(200);
    const phone = "1".repeat(200);
    const values: NotionCreatePageInput["values"] = [
      { propertyId: "email", type: "email", value: email },
      { propertyId: "phone", type: "phone_number", value: phone },
    ];
    await createNotionPage(TOKEN, FORM_DATA, { ...INPUT, values });
    expect(requestBody(1)).toMatchObject({
      properties: { email: { email }, phone: { phone_number: phone } },
    });
  });

  describe("files columns", () => {
    const withFiles = () =>
      Response.json(
        source({
          properties: {
            ...properties,
            Files: { files: {}, id: "files", name: "Files", type: "files" },
          },
        })
      );

    it.each([
      {
        name: "the last path segment",
        url: "https://cdn.example.com/img/photo.png?size=2#top",
        written: "photo.png",
      },
      {
        name: "the decoded last path segment",
        url: "https://cdn.example.com/img/%E7%94%BB%E5%83%8F.png",
        written: "画像.png",
      },
      {
        name: "the raw segment when it cannot be decoded",
        url: "https://cdn.example.com/img/100%25%.png",
        written: "100%25%.png",
      },
      {
        name: "the last non-empty segment for a trailing slash",
        url: "https://cdn.example.com/img/icons/",
        written: "icons",
      },
      {
        name: "the host name when the path has no segment",
        url: "https://cdn.example.com/",
        written: "cdn.example.com",
      },
    ])(
      "writes an external file named after $name",
      async ({ url, written }) => {
        network
          .mockResolvedValueOnce(withFiles())
          .mockResolvedValueOnce(page());
        const values: NotionCreatePageInput["values"] = [
          { propertyId: "files", type: "files", value: url },
        ];
        await createNotionPage(TOKEN, FORM_DATA, { ...INPUT, values });
        expect(requestBody(1)).toMatchObject({
          properties: {
            files: {
              files: [{ external: { url }, name: written, type: "external" }],
            },
          },
        });
      }
    );

    it("limits the file name to 100 UTF-16 code units without leaving a lone surrogate", async () => {
      network.mockResolvedValueOnce(withFiles()).mockResolvedValueOnce(page());
      const segment = `${"a".repeat(99)}😀tail`;
      const values: NotionCreatePageInput["values"] = [
        {
          propertyId: "files",
          type: "files",
          value: `https://cdn.example.com/${encodeURIComponent(segment)}`,
        },
      ];
      await createNotionPage(TOKEN, FORM_DATA, { ...INPUT, values });
      expect(requestBody(1)).toMatchObject({
        properties: {
          files: { files: [{ name: "a".repeat(99), type: "external" }] },
        },
      });
    });

    it.each([
      "http://cdn.example.com/a.png",
      "https://localhost/a.png",
      "https://10.0.0.1/a.png",
      "data:image/png;base64,AAAA",
      "not a url",
    ])("fails with validation and no POST for %s", async (value) => {
      network.mockResolvedValueOnce(withFiles());
      expect(
        await createNotionPage(TOKEN, FORM_DATA, {
          ...INPUT,
          values: [{ propertyId: "files", type: "files", value }],
        })
      ).toEqual({
        error: { kind: "validation", propertyId: "files" },
        type: "Failure",
      });
      expect(requests()).toEqual([
        [`${ORIGIN}/v1/data_sources/${SOURCE}`, "GET"],
      ]);
    });

    it("does not write an empty files value", async () => {
      network.mockResolvedValueOnce(withFiles()).mockResolvedValueOnce(page());
      await createNotionPage(TOKEN, FORM_DATA, {
        ...INPUT,
        values: [{ propertyId: "files", type: "files", value: "" }],
      });
      expect(requestBody(1)).not.toMatchObject({
        properties: { files: expect.anything() },
      });
    });

    it("writes the cover and a files column together", async () => {
      network.mockResolvedValueOnce(withFiles()).mockResolvedValueOnce(page());
      const coverUrl = "https://cdn.example.com/cover.jpg";
      const iconUrl = "https://cdn.example.com/favicon.ico";
      await createNotionPage(
        TOKEN,
        { ...FORM_DATA, coverSource: "site-icon" },
        {
          ...INPUT,
          coverUrl,
          values: [{ propertyId: "files", type: "files", value: iconUrl }],
        }
      );
      expect(requestBody(1)).toMatchObject({
        cover: { external: { url: coverUrl }, type: "external" },
        properties: {
          files: {
            files: [
              {
                external: { url: iconUrl },
                name: "favicon.ico",
                type: "external",
              },
            ],
          },
        },
      });
    });
  });

  it("links the title to the source URL when the database has no URL property", async () => {
    network
      .mockResolvedValueOnce(
        Response.json(source({ properties: { Title: properties.Title } }))
      )
      .mockResolvedValueOnce(page());
    expect(
      await createNotionPage(
        TOKEN,
        { ...FORM_DATA, urlPropertyId: undefined },
        INPUT
      )
    ).toMatchObject({ type: "Success" });
    expect(requestBody(1)).toEqual({
      parent: { data_source_id: SOURCE, type: "data_source_id" },
      properties: {
        title: {
          title: [
            {
              text: { content: "Article", link: { url: SOURCE_URL } },
              type: "text",
            },
          ],
        },
      },
    });
  });

  it("writes a Bookmark cover to the page without filling an identically named database column or adding content", async () => {
    network
      .mockResolvedValueOnce(
        Response.json(
          source({
            properties: {
              Cover: {
                files: {},
                id: "cover-column",
                name: "Cover",
                type: "files",
              },
              Title: properties.Title,
            },
          })
        )
      )
      .mockResolvedValueOnce(page());
    const coverUrl = "https://images.example.com/cover.jpg";
    const input = { ...INPUT, coverUrl, titlePropertyId: "title" };
    const form: NotionForm = {
      ...FORM_DATA,
      coverSource: "main-image",
      urlPropertyId: undefined,
    };

    expect(await createNotionPage(TOKEN, form, input)).toMatchObject({
      type: "Success",
    });
    expect(requestBody(1)).toEqual({
      cover: { external: { url: coverUrl }, type: "external" },
      parent: { data_source_id: SOURCE, type: "data_source_id" },
      properties: {
        title: {
          title: [
            {
              text: { content: INPUT.title, link: { url: SOURCE_URL } },
              type: "text",
            },
          ],
        },
      },
    });
  });

  it.each([
    { coverSource: "main-image", url: "http://images.example.com/cover.jpg" },
    { coverSource: "main-image", url: "https://192.168.1.2/cover.jpg" },
    { coverSource: "main-image", url: "https://0xc0000201/cover.jpg" },
    { coverSource: "main-image", url: "https://198.51.100.1/cover.jpg" },
    { coverSource: "main-image", url: "https://203.0.113.1/cover.jpg" },
    { coverSource: "main-image", url: "https://240.0.0.1/cover.jpg" },
    { coverSource: "main-image", url: "https://[2001:db8::1]/cover.jpg" },
    { coverSource: undefined, url: "https://images.example.com/cover.jpg" },
  ] as const)(
    "rejects a cover outside the form or public HTTPS contract ($url)",
    async ({ coverSource, url }) => {
      network.mockResolvedValueOnce(Response.json(source()));
      expect(
        await createNotionPage(
          TOKEN,
          { ...FORM_DATA, coverSource },
          { ...INPUT, coverUrl: url }
        )
      ).toEqual({
        error: { code: "invalid_cover", kind: "validation" },
        type: "Failure",
      });
      expect(requests()).toEqual([
        [`${ORIGIN}/v1/data_sources/${SOURCE}`, "GET"],
      ]);
    }
  );

  it("refuses to silently move a previewed title to a different column", async () => {
    network.mockResolvedValueOnce(
      Response.json(
        source({
          properties: {
            ...properties,
            Title: { ...properties.Title, id: "new-title" },
          },
        })
      )
    );
    expect(
      await createNotionPage(TOKEN, FORM_DATA, {
        ...INPUT,
        titlePropertyId: "title",
      })
    ).toEqual({
      error: { kind: "validation", propertyId: "title" },
      type: "Failure",
    });
    expect(requests()).toEqual([
      [`${ORIGIN}/v1/data_sources/${SOURCE}`, "GET"],
    ]);
  });

  describe("required fields", () => {
    const requiredForm: NotionForm = {
      ...FORM_DATA,
      defaults: [{ propertyId: "notes", type: "rich_text", value: "固定" }],
      fieldSettings: [
        { propertyId: "tags", required: true },
        { propertyId: "notes", required: true },
        { propertyId: "check", required: true },
      ],
    };

    it.each([
      { name: "has no entry", propertyId: "tags", values: [] },
      {
        name: "is an empty list",
        propertyId: "tags",
        values: [{ propertyId: "tags", type: "multi_select", value: [] }],
      },
      {
        name: "is only whitespace",
        propertyId: "notes",
        values: [
          { propertyId: "tags", type: "multi_select", value: [OPTION.id] },
          { propertyId: "notes", type: "rich_text", value: " \n\t" },
        ],
      },
    ] satisfies {
      name: string;
      propertyId: string;
      values: NotionCreatePageInput["values"];
    }[])(
      "fails with validation and no POST when a required value $name",
      async ({ propertyId, values }) => {
        network.mockResolvedValueOnce(Response.json(source()));
        expect(
          await createNotionPage(TOKEN, requiredForm, { ...INPUT, values })
        ).toEqual({
          error: { kind: "validation", propertyId },
          type: "Failure",
        });
        expect(requests()).toEqual([
          [`${ORIGIN}/v1/data_sources/${SOURCE}`, "GET"],
        ]);
      }
    );

    describe("number, email and phone number", () => {
      const contactForm: NotionForm = {
        ...FORM_DATA,
        fieldSettings: [
          { propertyId: "count", required: true },
          { propertyId: "email", required: true },
          { propertyId: "phone", required: true },
        ],
      };
      const filled: NotionCreatePageInput["values"] = [
        { propertyId: "count", type: "number", value: "0" },
        { propertyId: "email", type: "email", value: "me@example.test" },
        { propertyId: "phone", type: "phone_number", value: "0312345678" },
      ];

      it.each([
        { name: "number", propertyId: "count", value: "" },
        { name: "number", propertyId: "count", value: "  " },
        { name: "email", propertyId: "email", value: "" },
        { name: "email", propertyId: "email", value: "  " },
        { name: "phone number", propertyId: "phone", value: "" },
        { name: "phone number", propertyId: "phone", value: "  " },
      ])(
        "fails with validation and no POST when the required $name is $value",
        async ({ propertyId, value }) => {
          network.mockResolvedValueOnce(Response.json(source()));
          const values = filled.map((entry) =>
            entry.propertyId === propertyId ? { ...entry, value } : entry
          );
          expect(
            await createNotionPage(TOKEN, contactForm, { ...INPUT, values })
          ).toEqual({
            error: { kind: "validation", propertyId },
            type: "Failure",
          });
          expect(requests()).toEqual([
            [`${ORIGIN}/v1/data_sources/${SOURCE}`, "GET"],
          ]);
        }
      );

      it("writes a required zero instead of treating it as missing", async () => {
        network
          .mockResolvedValueOnce(Response.json(source()))
          .mockResolvedValueOnce(page());
        await createNotionPage(TOKEN, contactForm, {
          ...INPUT,
          values: filled,
        });
        expect(requestBody(1)).toMatchObject({
          properties: {
            count: { number: 0 },
            email: { email: "me@example.test" },
            phone: { phone_number: "0312345678" },
          },
        });
      });
    });

    it("writes the page when every required value is present and treats a required checkbox as satisfied", async () => {
      network
        .mockResolvedValueOnce(Response.json(source()))
        .mockResolvedValueOnce(page());
      const values: NotionCreatePageInput["values"] = [
        { propertyId: "tags", type: "multi_select", value: [OPTION.id] },
        { propertyId: "notes", type: "rich_text", value: "本文" },
      ];
      expect(
        await createNotionPage(TOKEN, requiredForm, { ...INPUT, values })
      ).toEqual({
        type: "Success",
        value: { pageId: PAGE, url: PAGE_URL },
      });
      expect(requests()).toEqual([
        [`${ORIGIN}/v1/data_sources/${SOURCE}`, "GET"],
        [`${ORIGIN}/v1/pages`, "POST"],
      ]);
    });

    it("saves without a value for a required column that no longer exists in the schema", async () => {
      const { Tags: _removed, ...remaining } = properties;
      network
        .mockResolvedValueOnce(Response.json(source({ properties: remaining })))
        .mockResolvedValueOnce(page());
      const values: NotionCreatePageInput["values"] = [
        { propertyId: "notes", type: "rich_text", value: "本文" },
      ];
      expect(
        await createNotionPage(TOKEN, requiredForm, { ...INPUT, values })
      ).toEqual({
        type: "Success",
        value: { pageId: PAGE, url: PAGE_URL },
      });
      expect(requests()).toContainEqual([`${ORIGIN}/v1/pages`, "POST"]);
    });
  });

  it("rejects a form whose selected original URL column was removed", async () => {
    network.mockResolvedValueOnce(
      Response.json(source({ properties: { Title: properties.Title } }))
    );
    expect(await createNotionPage(TOKEN, FORM_DATA, INPUT)).toEqual({
      error: { kind: "unavailable-destination", propertyId: "url%3A" },
      type: "Failure",
    });
    expect(network).toHaveBeenCalledTimes(1);
  });

  it.each([
    { input: { title: "a".repeat(2001) }, propertyId: "title" },
    { input: { url: "javascript:alert(1)" }, propertyId: "url%3A" },
    {
      input: {
        values: [{ propertyId: "title", type: "title", value: "Duplicate" }],
      },
      propertyId: "title",
    },
    {
      input: {
        values: [{ propertyId: "url%3A", type: "url", value: SOURCE_URL }],
      },
      propertyId: "url%3A",
    },
    {
      input: {
        values: [{ propertyId: "computed", type: "rich_text", value: "" }],
      },
      propertyId: "computed",
    },
    {
      input: {
        values: [{ propertyId: "notes", type: "url", value: SOURCE_URL }],
      },
      propertyId: "notes",
    },
    {
      input: {
        values: [{ propertyId: "status", type: "status", value: "removed" }],
      },
      propertyId: "status",
    },
    {
      input: {
        values: [{ propertyId: "date", type: "date", value: "2026-02-29" }],
      },
      propertyId: "date",
    },
    {
      input: {
        values: [
          {
            propertyId: "tags",
            type: "multi_select",
            value: Array.from({ length: 101 }, (_, index) => `id-${index}`),
          },
        ],
      },
      propertyId: "tags",
    },
  ] satisfies { input: Partial<NotionCreatePageInput>; propertyId: string }[])(
    "rejects invalid or repeated $propertyId values without writing",
    async ({ input, propertyId }) => {
      network.mockResolvedValueOnce(Response.json(source()));
      expect(
        await createNotionPage(TOKEN, FORM_DATA, { ...INPUT, ...input })
      ).toEqual({
        error: { kind: "validation", propertyId },
        type: "Failure",
      });
      expect(network).toHaveBeenCalledTimes(1);
    }
  );

  it("rejects a request exceeding 500 KB of encoded UTF-8 JSON", async () => {
    const notes = Array.from({ length: 85 }, (_, index) => `notes-${index}`);
    const extraProperties = Object.fromEntries(
      notes.map((id) => [
        id,
        { id, name: id, rich_text: {}, type: "rich_text" },
      ])
    );
    network.mockResolvedValueOnce(
      Response.json(
        source({ properties: { ...properties, ...extraProperties } })
      )
    );
    const values: NotionCreatePageInput["values"] = notes.map((propertyId) => ({
      propertyId,
      type: "rich_text",
      value: "字".repeat(2000),
    }));
    expect(
      await createNotionPage(TOKEN, FORM_DATA, { ...INPUT, values })
    ).toEqual({
      error: { kind: "validation" },
      type: "Failure",
    });
    expect(network).toHaveBeenCalledTimes(1);
  });

  it.each([
    { kind: "unauthorized", status: 401 },
    { kind: "forbidden", status: 403 },
    { kind: "not-found", status: 404 },
    { kind: "conflict", status: 409 },
  ])(
    "classifies HTTP $status with a non-JSON body",
    async ({ kind, status }) => {
      network.mockResolvedValueOnce(new Response("upstream text", { status }));
      expect(await testNotionConnection(TOKEN)).toEqual({
        error: { kind, status },
        type: "Failure",
      });
    }
  );

  it("returns Retry-After seconds and filters credentials from the 429 diagnostic", async () => {
    vi.setSystemTime(new Date("2026-11-30T00:00:00Z"));
    network.mockResolvedValueOnce(
      Response.json(
        {
          code: "rate_limited",
          message: `Slow down, ${TOKEN} Bearer another-token https://example.test/secret`,
          object: "error",
          status: 429,
        },
        { headers: { "Retry-After": "15" }, status: 429 }
      )
    );
    expect(await testNotionConnection(TOKEN)).toEqual({
      error: {
        code: "rate_limited",
        kind: "rate-limited",
        message: "Slow down, [伏字] [伏字] [伏字]",
        retryAt: "2026-11-30T00:00:15.000Z",
        status: 429,
      },
      type: "Failure",
    });
  });

  it("redacts private title and notes echoed by a page creation error", async () => {
    const title = "Private reading list";
    const notes = "Personal feedback for author";
    network
      .mockResolvedValueOnce(Response.json(source()))
      .mockResolvedValueOnce(
        apiError(400, "validation_error", {
          message: `Invalid input: ${title} and ${notes}`,
        })
      );
    const result = await createNotionPage(TOKEN, FORM_DATA, {
      ...INPUT,
      title,
      values: [{ propertyId: "notes", type: "rich_text", value: notes }],
    });
    expect(result).toMatchObject({
      error: {
        kind: "validation",
        message: expect.stringContaining("Invalid input"),
      },
      type: "Failure",
    });
    expect(JSON.stringify(result)).not.toContain(title);
    expect(JSON.stringify(result)).not.toContain(notes);
  });

  it("treats 529 as an explicit refusal and returns a Retry-After date", async () => {
    network
      .mockResolvedValueOnce(Response.json(source()))
      .mockResolvedValueOnce(
        new Response(null, {
          headers: { "Retry-After": "Mon, 30 Nov 2026 01:00:00 GMT" },
          status: 529,
        })
      );
    expect(await createNotionPage(TOKEN, FORM_DATA, INPUT)).toEqual({
      error: {
        kind: "overloaded",
        retryAt: "2026-11-30T01:00:00.000Z",
        status: 529,
      },
      type: "Failure",
    });
    expect(network).toHaveBeenCalledTimes(2);
  });

  it("looks up a committed page once with the same token after a 503", async () => {
    network
      .mockResolvedValueOnce(Response.json(source()))
      .mockResolvedValueOnce(
        apiError(503, "service_unavailable", {
          additional_data: { committed_resource_id: PAGE },
        })
      )
      .mockResolvedValueOnce(page());
    expect(await createNotionPage(TOKEN, FORM_DATA, INPUT)).toEqual({
      type: "Success",
      value: { pageId: PAGE, url: PAGE_URL },
    });
    expect(requests()).toEqual([
      [`${ORIGIN}/v1/data_sources/${SOURCE}`, "GET"],
      [`${ORIGIN}/v1/pages`, "POST"],
      [`${ORIGIN}/v1/pages/${PAGE}`, "GET"],
    ]);
    for (const [, init] of network.mock.calls) {
      expect(new Headers(init?.headers).get("Authorization")).toBe(
        `Bearer ${TOKEN}`
      );
    }
  });

  it("reports an unknown outcome if the committed page belongs to another source", async () => {
    network
      .mockResolvedValueOnce(Response.json(source()))
      .mockResolvedValueOnce(
        apiError(503, "service_unavailable", {
          additional_data: { committed_resource_id: PAGE },
        })
      )
      .mockResolvedValueOnce(
        page({
          parent: { data_source_id: SECOND_SOURCE, type: "data_source_id" },
        })
      );
    expect(await createNotionPage(TOKEN, FORM_DATA, INPUT)).toMatchObject({
      error: { kind: "unknown-outcome", status: 503 },
      type: "Failure",
    });
    expect(requests()).toEqual([
      [`${ORIGIN}/v1/data_sources/${SOURCE}`, "GET"],
      [`${ORIGIN}/v1/pages`, "POST"],
      [`${ORIGIN}/v1/pages/${PAGE}`, "GET"],
    ]);
  });

  it.each([
    {
      label: "503 without a committed ID",
      response: apiError(503, "service_unavailable"),
    },
    { label: "504", response: new Response("upstream text", { status: 504 }) },
    { label: "invalid 2xx JSON", response: new Response("bad JSON") },
    {
      label: "unsafe page link",
      response: page({ url: "javascript:alert(1)" }),
    },
  ])("does not repeat the create POST after $label", async ({ response }) => {
    network
      .mockResolvedValueOnce(Response.json(source()))
      .mockResolvedValueOnce(response);
    expect(await createNotionPage(TOKEN, FORM_DATA, INPUT)).toMatchObject({
      error: { kind: "unknown-outcome" },
      type: "Failure",
    });
    expect(requests()).toEqual([
      [`${ORIGIN}/v1/data_sources/${SOURCE}`, "GET"],
      [`${ORIGIN}/v1/pages`, "POST"],
    ]);
  });

  it("reports a connection error during schema lookup without attempting to create the page", async () => {
    expect(await createNotionPage(TOKEN, FORM_DATA, INPUT)).toEqual({
      error: { kind: "network" },
      type: "Failure",
    });
    expect(requests()).toEqual([
      [`${ORIGIN}/v1/data_sources/${SOURCE}`, "GET"],
    ]);
  });

  it("does not repeat a create POST whose network connection drops", async () => {
    network
      .mockResolvedValueOnce(Response.json(source()))
      .mockRejectedValueOnce(new TypeError("Connection dropped"));
    expect(await createNotionPage(TOKEN, FORM_DATA, INPUT)).toEqual({
      error: { kind: "unknown-outcome" },
      type: "Failure",
    });
    expect(requests()).toEqual([
      [`${ORIGIN}/v1/data_sources/${SOURCE}`, "GET"],
      [`${ORIGIN}/v1/pages`, "POST"],
    ]);
  });

  it("aborts the create request at 25 seconds and returns an unknown outcome", async () => {
    let sentAt: number | undefined;
    let abortedAt: number | undefined;
    network
      .mockResolvedValueOnce(Response.json(source()))
      .mockImplementationOnce((_request, init) => {
        sentAt = Date.now();
        return new Promise((_, reject) => {
          init?.signal?.addEventListener("abort", () => {
            abortedAt = Date.now();
            reject(new Error("aborted"));
          });
        });
      });
    expect(await createNotionPage(TOKEN, FORM_DATA, INPUT)).toEqual({
      error: { kind: "unknown-outcome" },
      type: "Failure",
    });
    expect(sentAt).toBeDefined();
    expect(abortedAt).toBe((sentAt ?? Number.NaN) + 25_000);
    expect(network).toHaveBeenCalledTimes(2);
  });
});

describe("overwriteNotionPage", () => {
  const OTHER_PAGE = "00000000-0000-4000-8000-000000000008";
  const NO_PAGES: string[] = [];
  const OTHER_OPTION = { id: "off%2B", name: "Another" };
  const COVER = "https://cdn.example.com/cover.jpg";
  const QUERY = [`${ORIGIN}/v1/data_sources/${SOURCE}/query`, "POST"];
  const PATCH = [`${ORIGIN}/v1/pages/${PAGE}`, "PATCH"];
  const FIXED_STATUS = { propertyId: "status", type: "status", value: "on%2B" };
  const FIXED_TAGS = {
    propertyId: "tags",
    type: "multi_select",
    value: ["on%2B"],
  } as const;
  const OVERWRITE_FORM: NotionForm = {
    ...FORM_DATA,
    coverSource: "main-image",
    defaults: [{ ...FIXED_STATUS, type: "status" }, FIXED_TAGS],
    detectExistingPages: true,
  };

  function twoOptionSource() {
    return Response.json(
      source({
        properties: {
          ...properties,
          Tags: {
            id: "tags",
            multi_select: { options: [OPTION, OTHER_OPTION] },
            name: "Tags",
            type: "multi_select",
          },
        },
      })
    );
  }

  function foundPageList(ids: string[], hasMore = false, cursor?: string) {
    return search(
      ids.map((id) => ({
        id,
        object: "page",
        properties: {
          Title: {
            id: "title",
            title: [{ plain_text: "Saved article" }],
            type: "title",
          },
          URL: { id: "url%3A", type: "url", url: SOURCE_URL },
        },
        url: "https://www.notion.so/existing",
      })),
      hasMore,
      cursor
    );
  }

  function foundPages(...ids: string[]) {
    return foundPageList(ids);
  }

  function prepare(...patchResponses: (Response | Error)[]) {
    network
      .mockResolvedValueOnce(twoOptionSource())
      .mockResolvedValueOnce(foundPages(PAGE));
    for (const response of patchResponses) {
      if (response instanceof Error) {
        network.mockRejectedValueOnce(response);
      } else {
        network.mockResolvedValueOnce(response);
      }
    }
  }

  function overwrite(input: Partial<NotionCreatePageInput> = {}) {
    return overwriteNotionPage(
      TOKEN,
      OVERWRITE_FORM,
      { ...INPUT, ...input },
      PAGE
    );
  }

  it("updates one page with a single PATCH after re-detecting it, without the matched URL column or the body", async () => {
    prepare(page());
    expect(
      await overwrite({
        coverUrl: COVER,
        values: [{ propertyId: "notes", type: "rich_text", value: "Memo" }],
      })
    ).toEqual({
      type: "Success",
      value: { pageId: PAGE, update: "properties", url: PAGE_URL },
    });
    expect(requests()).toEqual([
      [`${ORIGIN}/v1/data_sources/${SOURCE}`, "GET"],
      QUERY,
      PATCH,
    ]);
    expect(requestBody(1)).toMatchObject({
      filter: { property: "url%3A", url: { equals: SOURCE_URL } },
    });
    expect(requestBody(2)).toEqual({
      cover: { external: { url: COVER }, type: "external" },
      properties: {
        notes: { rich_text: [{ text: { content: "Memo" }, type: "text" }] },
        title: { title: [{ text: { content: "Article" }, type: "text" }] },
      },
    });
    for (const [url] of network.mock.calls) {
      expect(String(url)).not.toContain("/blocks");
    }
    const patch = network.mock.calls[2]?.[1];
    expect(patch?.redirect).toBe("error");
    expect(new Headers(patch?.headers).get("Authorization")).toBe(
      `Bearer ${TOKEN}`
    );
  });

  it("omits the cover and blank values, and sends no parent, erase_content or template", async () => {
    prepare(page());
    await overwrite({
      values: [
        { propertyId: "notes", type: "rich_text", value: "" },
        { propertyId: "check", type: "checkbox", value: false },
      ],
    });
    expect(requestBody(2)).toEqual({
      properties: {
        title: { title: [{ text: { content: "Article" }, type: "text" }] },
      },
    });
  });

  it("does not send form fixed values, but sends a value the user changed", async () => {
    prepare(page());
    await overwrite({
      values: [
        { ...FIXED_STATUS, type: "status" },
        { ...FIXED_TAGS, value: ["on%2B"] },
        { propertyId: "select", type: "select", value: OPTION.id },
      ],
    });
    expect(requestBody(2)).toEqual({
      properties: {
        select: { select: { id: "on%2B" } },
        title: { title: [{ text: { content: "Article" }, type: "text" }] },
      },
    });
  });

  it("treats a fixed multi-select as unchanged whatever its order, and replaces it as a whole once changed", async () => {
    const form: NotionForm = {
      ...OVERWRITE_FORM,
      defaults: [
        {
          propertyId: "tags",
          type: "multi_select",
          value: [OPTION.id, OTHER_OPTION.id],
        },
      ],
    };
    network
      .mockResolvedValueOnce(twoOptionSource())
      .mockResolvedValueOnce(foundPages(PAGE))
      .mockResolvedValueOnce(page())
      .mockResolvedValueOnce(twoOptionSource())
      .mockResolvedValueOnce(foundPages(PAGE))
      .mockResolvedValueOnce(page());
    await overwriteNotionPage(
      TOKEN,
      form,
      {
        ...INPUT,
        values: [
          {
            propertyId: "tags",
            type: "multi_select",
            value: [OTHER_OPTION.id, OPTION.id],
          },
        ],
      },
      PAGE
    );
    expect(requestBody(2)).toEqual({
      properties: {
        title: { title: [{ text: { content: "Article" }, type: "text" }] },
      },
    });
    await overwriteNotionPage(
      TOKEN,
      form,
      {
        ...INPUT,
        values: [
          {
            propertyId: "tags",
            type: "multi_select",
            value: [OTHER_OPTION.id],
          },
        ],
      },
      PAGE
    );
    expect(requestBody(5)).toEqual({
      properties: {
        tags: { multi_select: [{ id: "off%2B" }] },
        title: { title: [{ text: { content: "Article" }, type: "text" }] },
      },
    });
  });

  describe("fixed title", () => {
    const TITLE_DEFAULT = {
      propertyId: "title",
      type: "title",
      value: "Fixed title",
    } as const;
    const titleForm: NotionForm = {
      ...OVERWRITE_FORM,
      defaults: [TITLE_DEFAULT],
    };

    function run(title: string, values: NotionCreatePageInput["values"]) {
      return overwriteNotionPage(
        TOKEN,
        titleForm,
        { ...INPUT, title, values },
        PAGE
      );
    }

    it("does not send a title equal to the form's fixed title", async () => {
      network
        .mockResolvedValueOnce(twoOptionSource())
        .mockResolvedValueOnce(foundPages(PAGE))
        .mockResolvedValueOnce(page());
      await run("Fixed title", [
        { propertyId: "notes", type: "rich_text", value: "Memo" },
      ]);
      expect(requestBody(2)).toEqual({
        properties: {
          notes: { rich_text: [{ text: { content: "Memo" }, type: "text" }] },
        },
      });
    });

    it("sends a title that differs from the form's fixed title", async () => {
      network
        .mockResolvedValueOnce(twoOptionSource())
        .mockResolvedValueOnce(foundPages(PAGE))
        .mockResolvedValueOnce(page());
      await run("Page title", []);
      expect(requestBody(2)).toEqual({
        properties: {
          title: { title: [{ text: { content: "Page title" }, type: "text" }] },
        },
      });
    });

    it("sends no PATCH and succeeds with the existing page when nothing is left to send", async () => {
      network
        .mockResolvedValueOnce(twoOptionSource())
        .mockResolvedValueOnce(foundPages(PAGE));
      expect(await run("Fixed title", [])).toEqual({
        type: "Success",
        value: {
          pageId: PAGE,
          update: "none",
          url: "https://www.notion.so/existing",
        },
      });
      expect(requests()).toEqual([
        [`${ORIGIN}/v1/data_sources/${SOURCE}`, "GET"],
        QUERY,
      ]);
    });

    it("still sends the cover when only the cover is left", async () => {
      network
        .mockResolvedValueOnce(twoOptionSource())
        .mockResolvedValueOnce(foundPages(PAGE))
        .mockResolvedValueOnce(page());
      expect(
        await overwriteNotionPage(
          TOKEN,
          titleForm,
          { ...INPUT, coverUrl: COVER, title: "Fixed title" },
          PAGE
        )
      ).toEqual({
        type: "Success",
        value: { pageId: PAGE, update: "cover", url: PAGE_URL },
      });
      expect(requests()).toEqual([
        [`${ORIGIN}/v1/data_sources/${SOURCE}`, "GET"],
        QUERY,
        PATCH,
      ]);
      expect(requestBody(2)).toEqual({
        cover: { external: { url: COVER }, type: "external" },
        properties: {},
      });
    });
  });

  describe("finding the target among many matches", () => {
    const manyIds = Array.from(
      { length: 6 },
      (_, index) => `00000000-0000-4000-8000-0000000002${index}0`
    );

    it("overwrites a target that ranks sixth, beyond the five pages shown to the user", async () => {
      network
        .mockResolvedValueOnce(twoOptionSource())
        .mockResolvedValueOnce(foundPageList([...manyIds.slice(0, 5), PAGE]))
        .mockResolvedValueOnce(page());
      expect(await overwrite()).toMatchObject({ type: "Success" });
      expect(requests()).toEqual([
        [`${ORIGIN}/v1/data_sources/${SOURCE}`, "GET"],
        QUERY,
        PATCH,
      ]);
    });

    it("follows next_cursor until the target appears", async () => {
      network
        .mockResolvedValueOnce(twoOptionSource())
        .mockResolvedValueOnce(foundPageList(manyIds, true, "cursor-2"))
        .mockResolvedValueOnce(foundPageList([PAGE]))
        .mockResolvedValueOnce(page());
      expect(await overwrite()).toMatchObject({ type: "Success" });
      expect(requestBody(1)).not.toHaveProperty("start_cursor");
      expect(requestBody(2)).toMatchObject({ start_cursor: "cursor-2" });
      expect(requests()).toEqual([
        [`${ORIGIN}/v1/data_sources/${SOURCE}`, "GET"],
        QUERY,
        QUERY,
        PATCH,
      ]);
    });

    it("reports page-not-found after the last page lacks the target", async () => {
      network
        .mockResolvedValueOnce(twoOptionSource())
        .mockResolvedValueOnce(foundPageList(manyIds, true, "cursor-2"))
        .mockResolvedValueOnce(foundPageList([OTHER_PAGE]));
      expect(await overwrite()).toEqual({
        error: { kind: "page-not-found" },
        type: "Failure",
      });
      expect(requests()).toEqual([
        [`${ORIGIN}/v1/data_sources/${SOURCE}`, "GET"],
        QUERY,
        QUERY,
      ]);
    });

    it("stops at five queries and refuses to overwrite when the target is still not found", async () => {
      network.mockResolvedValueOnce(twoOptionSource());
      for (let index = 0; index < 5; index += 1) {
        network.mockResolvedValueOnce(
          foundPageList(manyIds, true, `cursor-${index + 2}`)
        );
      }
      expect(await overwrite()).toMatchObject({
        error: { kind: "invalid-response", step: "existing-pages" },
        type: "Failure",
      });
      expect(requests()).toHaveLength(6);
    });

    it("refuses to overwrite when more results exist but no cursor is given", async () => {
      network
        .mockResolvedValueOnce(twoOptionSource())
        .mockResolvedValueOnce(foundPageList(manyIds, true));
      expect(await overwrite()).toMatchObject({
        error: { kind: "invalid-response", step: "existing-pages" },
        type: "Failure",
      });
      expect(requests()).toHaveLength(2);
    });
  });

  it.each([
    { ids: NO_PAGES, label: "does not appear in the results" },
    { ids: [OTHER_PAGE], label: "was replaced by another page" },
  ])(
    "returns page-not-found without a PATCH when the target $label",
    async ({ ids }) => {
      network
        .mockResolvedValueOnce(twoOptionSource())
        .mockResolvedValueOnce(foundPages(...ids));
      expect(await overwrite()).toEqual({
        error: { kind: "page-not-found" },
        type: "Failure",
      });
      expect(requests()).toEqual([
        [`${ORIGIN}/v1/data_sources/${SOURCE}`, "GET"],
        QUERY,
      ]);
    }
  );

  it("overwrites the chosen page even when other pages match too", async () => {
    network
      .mockResolvedValueOnce(twoOptionSource())
      .mockResolvedValueOnce(foundPages(OTHER_PAGE, PAGE))
      .mockResolvedValueOnce(page());
    expect(await overwrite()).toMatchObject({ type: "Success" });
    expect(requests()[2]).toEqual(PATCH);
  });

  it("reports a failed re-detection as an existing-page lookup failure without a PATCH", async () => {
    network
      .mockResolvedValueOnce(twoOptionSource())
      .mockResolvedValueOnce(apiError(500, "internal_server_error"))
      .mockResolvedValueOnce(apiError(500, "internal_server_error"))
      .mockResolvedValueOnce(apiError(500, "internal_server_error"));
    expect(await overwrite()).toMatchObject({
      error: { step: "existing-pages" },
      type: "Failure",
    });
    expect(requests().some(([, method]) => method === "PATCH")).toBe(false);
  });

  it.each([
    { code: "restricted_resource", kind: "update-forbidden", status: 403 },
    { code: "object_not_found", kind: "page-not-found", status: 404 },
    { code: "conflict_error", kind: "conflict", status: 409 },
    { code: "rate_limited", kind: "rate-limited", status: 429 },
    { code: "validation_error", kind: "validation", status: 400 },
    { code: "unauthorized", kind: "unauthorized", status: 401 },
    { code: "service_unavailable", kind: "overloaded", status: 529 },
  ])(
    "maps a $status from the PATCH to $kind without repeating it",
    async ({ code, kind, status }) => {
      prepare(apiError(status, code));
      expect(await overwrite()).toMatchObject({
        error: { kind, status },
        type: "Failure",
      });
      expect(
        requests().filter(([, method]) => method === "PATCH")
      ).toHaveLength(1);
    }
  );

  it.each([
    { label: "500", response: apiError(500, "internal_server_error") },
    { label: "503", response: apiError(503, "service_unavailable") },
    { label: "504", response: new Response("upstream", { status: 504 }) },
    { label: "invalid 2xx JSON", response: new Response("bad JSON") },
    {
      label: "a page of another data source",
      response: page({
        parent: { data_source_id: SECOND_SOURCE, type: "data_source_id" },
      }),
    },
    { label: "another page", response: page({ id: OTHER_PAGE }) },
    {
      label: "a page without a parent",
      response: Response.json({ id: PAGE, object: "page", url: PAGE_URL }),
    },
  ])(
    "reports an unknown outcome and does not repeat the PATCH after $label",
    async ({ response }) => {
      prepare(response);
      expect(await overwrite()).toMatchObject({
        error: { kind: "unknown-outcome" },
        type: "Failure",
      });
      expect(requests()).toEqual([
        [`${ORIGIN}/v1/data_sources/${SOURCE}`, "GET"],
        QUERY,
        PATCH,
      ]);
    }
  );

  it("redacts private title and notes echoed by a page overwrite error", async () => {
    const title = "Private reading list";
    const notes = "Personal feedback for author";
    prepare(
      apiError(400, "validation_error", {
        message: `Invalid input: ${title} and ${notes}`,
      })
    );
    const result = await overwrite({
      title,
      values: [{ propertyId: "notes", type: "rich_text", value: notes }],
    });
    expect(result).toMatchObject({
      error: {
        kind: "validation",
        message: expect.stringContaining("Invalid input"),
      },
      type: "Failure",
    });
    expect(JSON.stringify(result)).not.toContain(title);
    expect(JSON.stringify(result)).not.toContain(notes);
  });

  it("reports an unknown outcome when the PATCH connection drops", async () => {
    prepare(new TypeError("Connection dropped"));
    expect(await overwrite()).toEqual({
      error: { kind: "unknown-outcome" },
      type: "Failure",
    });
    expect(requests()).toHaveLength(3);
  });

  it("keeps the 403 of a lost destination apart from a missing update permission", async () => {
    network.mockResolvedValueOnce(apiError(403, "restricted_resource"));
    expect(await overwrite()).toMatchObject({
      error: { kind: "forbidden", status: 403 },
      type: "Failure",
    });
    expect(requests()).toHaveLength(1);
  });

  it.each([
    {
      form: { ...OVERWRITE_FORM, urlPropertyId: undefined },
      input: INPUT,
      label: "a form without an original URL column",
    },
    {
      form: OVERWRITE_FORM,
      input: { ...INPUT, title: "" },
      label: "an invalid title",
    },
  ])("rejects $label before any PATCH", async ({ form, input }) => {
    network.mockResolvedValueOnce(twoOptionSource());
    const result = await overwriteNotionPage(TOKEN, form, input, PAGE);
    expect(result).toMatchObject({ type: "Failure" });
    expect(requests().some(([, method]) => method === "PATCH")).toBe(false);
  });

  it("validates a required column over the whole input, not only what is sent", async () => {
    network.mockResolvedValueOnce(twoOptionSource());
    const result = await overwriteNotionPage(
      TOKEN,
      {
        ...OVERWRITE_FORM,
        fieldSettings: [{ propertyId: "notes", required: true }],
      },
      INPUT,
      PAGE
    );
    expect(result).toEqual({
      error: { kind: "validation", propertyId: "notes" },
      type: "Failure",
    });
    expect(requests()).toHaveLength(1);
  });
});
