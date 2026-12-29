import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vite-plus/test";
import {
  appendNotionContent,
  createNotionOption,
  createNotionPage,
  discoverNotionDatabases,
  getNotionDatabaseSchema,
  listNotionDatabases,
  resolveNotionDestinations,
  testNotionConnection,
} from "@/background/notion";
import {
  readNotionDatabaseList,
  resetNotionDiscovery,
} from "@/background/notion_cached_reads";
import {
  requestNotion,
  requestNotionAs,
  resetNotionRequestState,
} from "@/background/notion_http";
import {
  NOTION_PROTOCOL_VERSION,
  type NotionCreatePageInput,
  type NotionForm,
} from "@/schemas/notion";
import { debugLog } from "@/utils/debug_log";
import { paragraph, text } from "../helpers/notionBlocks";
import {
  startNotionRequestClock,
  stubSessionStorage,
} from "../helpers/notionRequests";

vi.mock("@/utils/debug_log", () => ({
  debugLog: vi.fn(() => Promise.resolve()),
}));

const TOKEN = "ntn_dummy_rate_limit_token";
const ORIGIN = "https://api.notion.com";
const DATABASE = "00000000-0000-4000-8000-000000000001";
const SECOND_DATABASE = "00000000-0000-4000-8000-000000000007";
const SOURCE = "00000000-0000-4000-8000-000000000002";
const SECOND_SOURCE = "00000000-0000-4000-8000-000000000003";
const PAGE = "00000000-0000-4000-8000-000000000005";
const PARENT_PAGE = "00000000-0000-4000-8000-000000000009";
const BLOCK = "00000000-0000-4000-8000-000000000008";
const PAGE_URL = "https://www.notion.so/page-00000000000040008000000000000005";
const START = Date.parse("2026-12-02T00:00:00.000Z");
const DESTINATION = { databaseId: DATABASE, dataSourceId: SOURCE };
const QUEUED_SOURCES = [
  SOURCE,
  SECOND_SOURCE,
  "00000000-0000-4000-8000-000000000004",
  "00000000-0000-4000-8000-00000000000a",
];
const SEARCHED = [1, 2, 3].map((n) => ({
  databaseId: `00000000-0000-4000-8000-0000000000d${n}`,
  dataSourceId: `00000000-0000-4000-8000-0000000000c${n}`,
}));
const SEARCHED_DATABASE_REQUESTS = SEARCHED.map(
  ({ databaseId }) => `GET /v1/databases/${databaseId}`
);
const NEWER_SEARCHED = [4, 5].map((n) => ({
  databaseId: `00000000-0000-4000-8000-0000000000d${n}`,
  dataSourceId: `00000000-0000-4000-8000-0000000000c${n}`,
}));
const NEWER_DATABASE_REQUESTS = NEWER_SEARCHED.map(
  ({ databaseId }) => `GET /v1/databases/${databaseId}`
);
const FORM: NotionForm = {
  clipAction: "bookmark",
  ...DESTINATION,
  defaults: [],
  detectExistingPages: false,
  id: "00000000-0000-4000-8000-000000000006",
  revision: 1,
  schemaVersion: 2,
  urlPropertyId: "url",
};
const INPUT: NotionCreatePageInput = {
  title: "Article",
  url: "https://example.test/article",
  values: [],
};

const network = vi.fn<typeof fetch>();
let sentAt: number[];

function answerWith(...answers: (() => Response | Promise<Response>)[]): void {
  const queue = [...answers];
  network.mockImplementation(() => {
    sentAt.push(Date.now());
    const next = queue.shift();
    return next
      ? Promise.resolve(next())
      : Promise.reject(new Error("Unexpected mock request"));
  });
}

function answerByRequest(
  answer: (request: string, body: unknown) => Response | undefined
): void {
  network.mockImplementation((url, init) => {
    sentAt.push(Date.now());
    const request = `${init?.method} ${String(url).replace(ORIGIN, "")}`;
    const response = answer(request, init?.body);
    return response
      ? Promise.resolve(response)
      : Promise.reject(new Error(`Unexpected mock request: ${request}`));
  });
}

function searchedSources(nextCursor?: string, sources = SEARCHED): Response {
  return Response.json({
    has_more: nextCursor !== undefined,
    next_cursor: nextCursor ?? null,
    object: "list",
    results: sources.map(({ databaseId, dataSourceId }) => ({
      id: dataSourceId,
      in_trash: false,
      object: "data_source",
      parent: { database_id: databaseId, type: "database_id" },
      title: [],
    })),
  });
}

function answerDiscovery(
  special: (request: string, body: unknown) => Response | undefined = () =>
    undefined
): void {
  answerByRequest((request, body) => {
    const response = special(request, body);
    if (response) {
      return response;
    }
    if (request === "POST /v1/search") {
      return typeof body === "string" && body.includes("検索語")
        ? emptySearch()
        : searchedSources();
    }
    if (request === `GET /v1/data_sources/${SOURCE}`) {
      return sourceSchema();
    }
    const index = SEARCHED_DATABASE_REQUESTS.indexOf(request);
    const searched = SEARCHED[index];
    return searched
      ? childDatabase(searched.databaseId, searched.dataSourceId, {
          type: "workspace",
        })()
      : undefined;
  });
}

async function startQueuedDiscovery(): Promise<
  ReturnType<typeof discoverNotionDatabases>
> {
  const discovery = discoverNotionDatabases(TOKEN);
  await discovery.candidates;
  await vi.advanceTimersByTimeAsync(1);
  return discovery;
}

function sendIntervals(): number[] {
  return sentAt.slice(1).map((time, index) => time - sentAt[index]);
}

function requests(): string[] {
  return network.mock.calls.map(
    ([url, init]) => `${init?.method} ${String(url).replace(ORIGIN, "")}`
  );
}

function limited(
  retryAfter?: string,
  reason?: string,
  status = 429
): () => Response {
  return () =>
    Response.json(
      {
        code: status === 429 ? "rate_limited" : "service_overload",
        message: "Slow down",
        object: "error",
        status,
        ...(reason && { additional_data: { rate_limit_reason: reason } }),
      },
      { headers: retryAfter ? { "Retry-After": retryAfter } : {}, status }
    );
}

function sourceSchema(): Response {
  return Response.json({
    id: SOURCE,
    in_trash: false,
    object: "data_source",
    parent: { database_id: DATABASE, type: "database_id" },
    properties: {
      Tags: {
        id: "tags",
        multi_select: { options: [] },
        name: "Tags",
        type: "multi_select",
      },
      Title: { id: "title", name: "Title", title: {}, type: "title" },
      URL: { id: "url", name: "URL", type: "url", url: {} },
    },
  });
}

function bot(): Response {
  return Response.json({
    id: PAGE,
    name: "Dev bot",
    object: "user",
    type: "bot",
  });
}

function createdPage(): Response {
  return Response.json({
    id: PAGE,
    object: "page",
    parent: { data_source_id: SOURCE, type: "data_source_id" },
    url: PAGE_URL,
  });
}

function emptySearch(): Response {
  return Response.json({
    has_more: false,
    next_cursor: null,
    object: "list",
    results: [],
  });
}

function childDatabase(
  id: string,
  sourceId: string,
  parent: Record<string, string>
): () => Response {
  return () =>
    Response.json({
      data_sources: [{ id: sourceId, name: "" }],
      id,
      object: "database",
      parent,
      title: [{ plain_text: `Database ${id.slice(-1)}` }],
    });
}

beforeEach(() => {
  sentAt = [];
  network.mockReset();
  vi.stubGlobal("fetch", network);
  stubSessionStorage();
  startNotionRequestClock();
  vi.setSystemTime(START);
  vi.spyOn(Math, "random").mockReturnValue(0);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("Notion read retries", () => {
  it.each([
    {
      name: "schema lookup",
      read: () => getNotionDatabaseSchema(TOKEN, DESTINATION),
      recovered: sourceSchema,
    },
    {
      name: "destination search",
      read: () => listNotionDatabases(TOKEN),
      recovered: emptySearch,
    },
  ])(
    "recovers a new form's $name when the first answer is a 429 asking for 2 seconds",
    async ({ read, recovered }) => {
      answerWith(limited("2"), recovered);

      expect(await read()).toMatchObject({ type: "Success" });
      expect(sentAt).toEqual([START, START + 2000]);
    }
  );

  it("gives up after three attempts, backing off 1 second and then 2 seconds", async () => {
    answerWith(limited(), limited(), limited(), bot);

    expect(await testNotionConnection(TOKEN)).toMatchObject({
      error: { kind: "rate-limited", status: 429 },
      type: "Failure",
    });
    expect(sentAt).toEqual([START, START + 1000, START + 3000]);
  });

  it("backs off before recovering from a 429 with an invalid Retry-After", async () => {
    answerWith(bot, limited("not-a-date"), bot);

    expect(await testNotionConnection(TOKEN)).toMatchObject({
      type: "Success",
    });
    expect(await testNotionConnection(TOKEN)).toMatchObject({
      type: "Success",
    });
    expect(sentAt).toHaveLength(3);
    expect(sentAt[2] - sentAt[1]).toBeGreaterThan(sentAt[1] - sentAt[0]);
  });

  it("retries a 529 the same way", async () => {
    answerWith(limited("1", undefined, 529), bot);

    expect(await testNotionConnection(TOKEN)).toMatchObject({
      type: "Success",
    });
    expect(sentAt).toEqual([START, START + 1000]);
  });

  it("stops waiting once the waits would exceed 8 seconds in total", async () => {
    answerWith(limited("5"), limited("4"), bot);

    expect(await testNotionConnection(TOKEN)).toMatchObject({
      error: {
        kind: "rate-limited",
        retryAt: new Date(START + 9000).toISOString(),
      },
      type: "Failure",
    });
    expect(sentAt).toEqual([START, START + 5000]);
    expect(Date.now()).toBe(START + 5000);
  });

  it("does not retry a connection whose API access is blocked", async () => {
    answerWith(limited("1", "public_api_request_blocked"), bot);

    expect(await testNotionConnection(TOKEN)).toMatchObject({
      error: {
        kind: "rate-limited",
        rateLimitReason: "public_api_request_blocked",
      },
      type: "Failure",
    });
    expect(network).toHaveBeenCalledTimes(1);
  });

  it("keeps the limit that was hit on the error and in the debug log", async () => {
    answerWith(limited("60", "public_api_space_request_rate_limit"));

    expect(await getNotionDatabaseSchema(TOKEN, DESTINATION)).toMatchObject({
      error: {
        kind: "rate-limited",
        rateLimitReason: "public_api_space_request_rate_limit",
      },
      type: "Failure",
    });
    const logDetails = vi
      .mocked(debugLog)
      .mock.calls.map(([, , details]) => details);
    expect(logDetails).toContainEqual(
      expect.objectContaining({
        endpoint: "GET /v1/data_sources/:id",
        reason: "public_api_space_request_rate_limit",
      })
    );
    expect(JSON.stringify(logDetails)).not.toContain(SOURCE);
  });
});

describe("Notion connection pause", () => {
  it("answers a 60 second limit at once and sends nothing until it ends, even after the service worker restarts", async () => {
    answerWith(limited("60"), bot);
    const retryAt = new Date(START + 60_000).toISOString();

    expect(await testNotionConnection(TOKEN)).toMatchObject({
      error: { kind: "rate-limited", retryAt },
      type: "Failure",
    });
    expect(Date.now()).toBe(START);

    const refused = {
      error: { kind: "rate-limited", retryAt, status: 429 },
      type: "Failure",
    };
    expect(await getNotionDatabaseSchema(TOKEN, DESTINATION)).toEqual(refused);
    resetNotionRequestState();
    expect(await getNotionDatabaseSchema(TOKEN, DESTINATION)).toEqual(refused);
    expect(network).toHaveBeenCalledTimes(1);

    vi.setSystemTime(START + 60_000);
    expect(await testNotionConnection(TOKEN)).toMatchObject({
      type: "Success",
    });
    expect(network).toHaveBeenCalledTimes(2);
  });

  it.each(["corrupt", "unavailable"])(
    "still retries when session storage is %s",
    async (storage) => {
      vi.spyOn(chrome.storage.session, "get").mockImplementation((key) =>
        storage === "unavailable"
          ? Promise.reject(new Error("Session read failed"))
          : Promise.resolve(
              typeof key === "string" ? { [key]: { resumeAt: "invalid" } } : {}
            )
      );
      vi.spyOn(chrome.storage.session, "set").mockRejectedValue(
        new Error("Session write failed")
      );
      answerWith(limited("2"), bot);

      expect(await testNotionConnection(TOKEN)).toMatchObject({
        type: "Success",
      });
      expect(sentAt).toHaveLength(2);
      expect(sentAt[1] - sentAt[0]).toBeGreaterThanOrEqual(2000);
    }
  );

  it("waits out a short pause before sending the next request", async () => {
    answerWith(limited("3"), sourceSchema, bot);
    const connection = testNotionConnection(TOKEN);
    const schema = getNotionDatabaseSchema(TOKEN, DESTINATION);

    expect(await schema).toMatchObject({ type: "Success" });
    expect(await connection).toMatchObject({ type: "Success" });
    expect(sentAt).toEqual([START, START + 3000, START + 3400]);
  });

  it("stops waiting for queued requests once the connection has waited 8 seconds in total", async () => {
    answerWith(limited("3"), limited("3"), limited("3"), sourceSchema);

    const lookups = await Promise.all(
      QUEUED_SOURCES.map((dataSourceId) =>
        getNotionDatabaseSchema(TOKEN, { databaseId: DATABASE, dataSourceId })
      )
    );
    expect(lookups).toMatchObject(
      QUEUED_SOURCES.map(() => ({
        error: {
          kind: "rate-limited",
          retryAt: new Date(START + 9000).toISOString(),
        },
        type: "Failure",
      }))
    );
    expect(sentAt).toEqual([START, START + 3000, START + 6000]);
    expect(Date.now()).toBe(START + 6000);
  });

  it("reports when the connection resumes to a request stopped by a later, longer limit", async () => {
    answerWith(limited("1"), limited("60"));

    const [stoppedByLaterLimit, limitedItself] = await Promise.all([
      testNotionConnection(TOKEN),
      getNotionDatabaseSchema(TOKEN, DESTINATION),
    ]);
    const retryAt = new Date(START + 61_000).toISOString();
    expect(stoppedByLaterLimit).toMatchObject({
      error: { kind: "rate-limited", retryAt },
      type: "Failure",
    });
    expect(limitedItself).toMatchObject({
      error: { code: "rate_limited", kind: "rate-limited", retryAt },
      type: "Failure",
    });
    expect(sentAt).toEqual([START, START + 1000]);
  });

  it("counts the waits from zero again after a request succeeds", async () => {
    answerWith(limited("3"), limited("3"), bot, limited("3"), bot);

    expect(await testNotionConnection(TOKEN)).toMatchObject({
      type: "Success",
    });
    expect(await testNotionConnection(TOKEN)).toMatchObject({
      type: "Success",
    });
    expect(sentAt).toEqual([
      START,
      START + 3000,
      START + 6000,
      START + 6400,
      START + 9400,
    ]);
  });

  it("refuses a write during a long pause as a rate limit, not as an unknown outcome", async () => {
    answerWith(limited("60"));
    await testNotionConnection(TOKEN);

    const content = await appendNotionContent(TOKEN, PAGE, [
      paragraph([text("body")]),
    ]);
    expect(content).toMatchObject({
      error: { kind: "rate-limited" },
      saved: 0,
    });
    expect(await createNotionPage(TOKEN, FORM, INPUT)).toMatchObject({
      error: { kind: "rate-limited" },
      type: "Failure",
    });
    expect(network).toHaveBeenCalledTimes(1);
  });
});

describe("Notion writes", () => {
  it("creates the page with one POST after the schema read recovers from a 429", async () => {
    answerWith(limited("2"), sourceSchema, createdPage);

    expect(await createNotionPage(TOKEN, FORM, INPUT)).toMatchObject({
      type: "Success",
      value: { pageId: PAGE },
    });
    expect(requests()).toEqual([
      `GET /v1/data_sources/${SOURCE}`,
      `GET /v1/data_sources/${SOURCE}`,
      "POST /v1/pages",
    ]);
  });

  it("does not send a rate limited page creation POST again", async () => {
    answerWith(sourceSchema, limited("1"), createdPage);

    expect(await createNotionPage(TOKEN, FORM, INPUT)).toMatchObject({
      error: { kind: "rate-limited" },
      type: "Failure",
    });
    expect(requests()).toEqual([
      `GET /v1/data_sources/${SOURCE}`,
      "POST /v1/pages",
    ]);
  });

  it("does not send a rate limited body append again", async () => {
    answerWith(limited("1"), () => Response.json({}));

    const content = await appendNotionContent(TOKEN, PAGE, [
      paragraph([text("body")]),
    ]);
    expect(content.error).toMatchObject({ kind: "rate-limited" });
    expect(requests()).toEqual([`PATCH /v1/blocks/${PAGE}/children`]);
  });

  it("does not send a rate limited option PATCH again", async () => {
    answerWith(sourceSchema, limited("1"), sourceSchema);

    expect(
      await createNotionOption(TOKEN, DESTINATION, "tags", "New")
    ).toMatchObject({
      error: { kind: "rate-limited" },
      type: "Failure",
    });
    expect(requests()).toEqual([
      `GET /v1/data_sources/${SOURCE}`,
      `PATCH /v1/data_sources/${SOURCE}`,
    ]);
  });
});

describe("Notion request pacing", () => {
  it("sends one request at a time, at least 400 ms apart", async () => {
    answerWith(
      () =>
        new Promise<Response>((resolve) => {
          setTimeout(() => resolve(bot()), 1000);
        }),
      sourceSchema,
      () => Response.json({})
    );

    await Promise.all([
      testNotionConnection(TOKEN),
      getNotionDatabaseSchema(TOKEN, DESTINATION),
      requestNotion(TOKEN, "/v1/pages", "{}"),
    ]);
    expect(sentAt).toEqual([START, START + 1000, START + 1400]);
  });

  it("shares one request between identical reads in flight", async () => {
    answerWith(sourceSchema, sourceSchema);

    const [first, second] = await Promise.all([
      getNotionDatabaseSchema(TOKEN, DESTINATION),
      getNotionDatabaseSchema(TOKEN, DESTINATION),
    ]);
    expect(first).toMatchObject({ type: "Success" });
    expect(second).toEqual(first);
    expect(network).toHaveBeenCalledTimes(1);

    await getNotionDatabaseSchema(TOKEN, DESTINATION);
    expect(network).toHaveBeenCalledTimes(2);
  });

  it("sends identical writes separately", async () => {
    answerWith(
      () => Response.json({}),
      () => Response.json({})
    );

    await Promise.all([
      requestNotion(TOKEN, "/v1/pages", "{}"),
      requestNotion(TOKEN, "/v1/pages", "{}"),
    ]);
    expect(network).toHaveBeenCalledTimes(2);
  });
});

describe("Notion destination discovery requests", () => {
  it("reads a parent page once for databases that reach it directly and through a block", async () => {
    const page = { page_id: PARENT_PAGE, type: "page_id" };
    answerWith(
      childDatabase(DATABASE, SOURCE, page),
      childDatabase(SECOND_DATABASE, SECOND_SOURCE, {
        block_id: BLOCK,
        type: "block_id",
      }),
      () =>
        Response.json({
          id: PARENT_PAGE,
          object: "page",
          properties: {
            Name: {
              id: "title",
              title: [{ plain_text: "Home" }],
              type: "title",
            },
          },
        }),
      () => Response.json({ id: BLOCK, object: "block", parent: page })
    );

    expect(
      await resolveNotionDestinations(TOKEN, [
        { databaseId: DATABASE, dataSourceId: SOURCE },
        { databaseId: SECOND_DATABASE, dataSourceId: SECOND_SOURCE },
      ])
    ).toMatchObject({
      options: [{ parentLabel: "Home" }, { parentLabel: "Home" }],
    });
    expect(requests()).toEqual([
      `GET /v1/databases/${DATABASE}`,
      `GET /v1/databases/${SECOND_DATABASE}`,
      `GET /v1/pages/${PARENT_PAGE}`,
      `GET /v1/blocks/${BLOCK}`,
    ]);
  });
});

describe("Notion request priority", () => {
  it("sends a request the user is waiting on before a destination lookup made in the background", async () => {
    const first = Promise.withResolvers<Response>();
    network.mockImplementation((url, init) => {
      sentAt.push(Date.now());
      const request = `${init?.method} ${String(url).replace(ORIGIN, "")}`;
      if (request === "GET /v1/users/me") {
        return first.promise;
      }
      if (request === `GET /v1/data_sources/${SOURCE}`) {
        return Promise.resolve(sourceSchema());
      }
      if (request === `GET /v1/databases/${DATABASE}`) {
        return Promise.resolve(
          childDatabase(DATABASE, SOURCE, { type: "workspace" })()
        );
      }
      return Promise.reject(new Error(`Unexpected mock request: ${request}`));
    });
    const connection = testNotionConnection(TOKEN);
    await vi.advanceTimersByTimeAsync(1);

    const lookup = resolveNotionDestinations(
      TOKEN,
      [DESTINATION],
      "background"
    );
    const schema = getNotionDatabaseSchema(TOKEN, DESTINATION);
    first.resolve(bot());
    await vi.advanceTimersByTimeAsync(2000);

    expect(await connection).toMatchObject({ type: "Success" });
    expect(await schema).toMatchObject({ type: "Success" });
    expect(await lookup).toMatchObject({
      options: [{ databaseId: DATABASE }],
    });
    expect(requests()).toEqual([
      "GET /v1/users/me",
      `GET /v1/data_sources/${SOURCE}`,
      `GET /v1/databases/${DATABASE}`,
    ]);
  });

  it("sends a request the user is waiting on before the next search page of a destination search", async () => {
    const nextCursor = "cursor-2";
    answerDiscovery((request, body) => {
      if (request !== "POST /v1/search" || typeof body !== "string") {
        return;
      }
      return body.includes("start_cursor")
        ? emptySearch()
        : searchedSources(nextCursor);
    });
    const discovery = await startQueuedDiscovery();

    expect(await getNotionDatabaseSchema(TOKEN, DESTINATION)).toMatchObject({
      type: "Success",
    });
    expect(await discovery.settled).toMatchObject({ type: "Success" });

    expect(requests()).toEqual([
      "POST /v1/search",
      `GET /v1/data_sources/${SOURCE}`,
      "POST /v1/search",
      ...SEARCHED_DATABASE_REQUESTS,
    ]);
    expect(network.mock.calls[2]?.[1]?.body).toContain(nextCursor);
    expect(Math.min(...sendIntervals())).toBeGreaterThanOrEqual(400);
  });

  it("sends a request the user is waiting on before the queued follow-up reads of a destination search", async () => {
    answerDiscovery();
    const discovery = await startQueuedDiscovery();

    expect(await getNotionDatabaseSchema(TOKEN, DESTINATION)).toMatchObject({
      type: "Success",
    });
    await discovery.settled;

    expect(requests()).toEqual([
      "POST /v1/search",
      `GET /v1/data_sources/${SOURCE}`,
      ...SEARCHED_DATABASE_REQUESTS,
    ]);
    expect(Math.min(...sendIntervals())).toBeGreaterThanOrEqual(400);
  });

  it("resumes the queued follow-up reads and finishes the destination search once the user's request is done", async () => {
    answerDiscovery();
    const discovery = await startQueuedDiscovery();

    const schema = getNotionDatabaseSchema(TOKEN, DESTINATION);
    const settled = await discovery.settled;

    expect(await schema).toMatchObject({ type: "Success" });
    expect(settled).toMatchObject({
      type: "Success",
      value: {
        incomplete: false,
        options: SEARCHED.map(({ databaseId, dataSourceId }) => ({
          databaseId,
          dataSourceId,
        })),
      },
    });
  });

  it("sends the first search page of a new destination search before the queued follow-up reads of an earlier one", async () => {
    answerDiscovery();
    const earlier = await startQueuedDiscovery();

    const later = discoverNotionDatabases(TOKEN, "検索語");
    expect(await later.settled).toMatchObject({ type: "Success" });
    await earlier.settled;

    expect(requests()).toEqual([
      "POST /v1/search",
      "POST /v1/search",
      ...SEARCHED_DATABASE_REQUESTS,
    ]);
    expect(Math.min(...sendIntervals())).toBeGreaterThanOrEqual(400);
  });

  it("applies a 429 pause to the user's request as well, and sends it first once the pause ends", async () => {
    let limitedOnce = false;
    answerDiscovery((request) => {
      if (request === SEARCHED_DATABASE_REQUESTS[0] && !limitedOnce) {
        limitedOnce = true;
        return limited("2")();
      }
    });
    const discovery = discoverNotionDatabases(TOKEN);
    await discovery.candidates;
    await vi.advanceTimersByTimeAsync(500);
    expect(network).toHaveBeenCalledTimes(2);

    const schema = getNotionDatabaseSchema(TOKEN, DESTINATION);
    await Promise.all([schema, discovery.settled]);

    expect(requests()).toEqual([
      "POST /v1/search",
      SEARCHED_DATABASE_REQUESTS[0],
      `GET /v1/data_sources/${SOURCE}`,
      SEARCHED_DATABASE_REQUESTS[1],
      SEARCHED_DATABASE_REQUESTS[2],
      SEARCHED_DATABASE_REQUESTS[0],
    ]);
    expect(sentAt[2]).toBeGreaterThanOrEqual(START + 2000);
    expect(Math.min(...sendIntervals())).toBeGreaterThanOrEqual(400);
  });

  it("answers both the waiting follow-up reads and a new user request at once during a 60 second pause", async () => {
    answerDiscovery((request) =>
      request === SEARCHED_DATABASE_REQUESTS[0] ? limited("60")() : undefined
    );
    const discovery = discoverNotionDatabases(TOKEN);
    await discovery.candidates;
    await vi.advanceTimersByTimeAsync(500);
    const now = Date.now();

    expect(await getNotionDatabaseSchema(TOKEN, DESTINATION)).toMatchObject({
      error: { kind: "rate-limited" },
      type: "Failure",
    });
    expect(await discovery.settled).toMatchObject({
      type: "Success",
      value: { failure: { kind: "rate-limited" } },
    });
    expect(Date.now()).toBe(now);
    expect(requests()).toEqual([
      "POST /v1/search",
      SEARCHED_DATABASE_REQUESTS[0],
    ]);
  });

  it("sends a queued follow-up read only once when the user asks for the same read", async () => {
    answerDiscovery();
    const discovery = await startQueuedDiscovery();

    const resolved = await resolveNotionDestinations(TOKEN, [SEARCHED[2]]);
    await discovery.settled;

    expect(resolved.options).toMatchObject([
      { databaseId: SEARCHED[2].databaseId },
    ]);
    expect(requests()).toEqual([
      "POST /v1/search",
      SEARCHED_DATABASE_REQUESTS[2],
      SEARCHED_DATABASE_REQUESTS[0],
      SEARCHED_DATABASE_REQUESTS[1],
    ]);
  });
});

describe("Notion search term changes", () => {
  function listFor(query: string, settle?: true) {
    return readNotionDatabaseList(TOKEN, {
      action: "notionListDatabases",
      query,
      version: NOTION_PROTOCOL_VERSION,
      ...(settle && { settle }),
    });
  }

  function answerSearchTerms(newer = NEWER_SEARCHED): void {
    answerDiscovery((request, body) => {
      if (
        request === "POST /v1/search" &&
        typeof body === "string" &&
        body.includes("新しい語")
      ) {
        return searchedSources(undefined, newer);
      }
      const found = NEWER_SEARCHED.find(
        ({ databaseId }) => request === `GET /v1/databases/${databaseId}`
      );
      return (
        found &&
        childDatabase(found.databaseId, found.dataSourceId, {
          type: "workspace",
        })()
      );
    });
  }

  async function searchFor(query: string) {
    await listFor(query);
    return listFor(query, true);
  }

  async function startQueuedSearch(): Promise<void> {
    await listFor("古い語");
    await vi.advanceTimersByTimeAsync(1);
  }

  beforeEach(() => {
    resetNotionDiscovery();
  });

  it("does not send the queued follow-up reads of an earlier search term once the term changes", async () => {
    answerSearchTerms();
    await startQueuedSearch();

    await searchFor("新しい語");
    await vi.advanceTimersByTimeAsync(10_000);

    expect(requests()).toEqual([
      "POST /v1/search",
      "POST /v1/search",
      ...NEWER_DATABASE_REQUESTS,
    ]);
    expect(Math.min(...sendIntervals())).toBeGreaterThanOrEqual(400);
  });

  it("settles the new search term without waiting behind the earlier term's follow-up reads", async () => {
    answerSearchTerms();
    await startQueuedSearch();
    const changedAt = Date.now();

    const fresh = await searchFor("新しい語");

    expect(fresh).toMatchObject({
      type: "Success",
      value: {
        incomplete: false,
        options: NEWER_SEARCHED.map(({ databaseId, dataSourceId }) => ({
          databaseId,
          dataSourceId,
        })),
      },
    });
    expect(Date.now() - changedAt).toBeLessThanOrEqual(
      (1 + NEWER_SEARCHED.length) * 400
    );
    expect(requests()).toEqual([
      "POST /v1/search",
      "POST /v1/search",
      ...NEWER_DATABASE_REQUESTS,
    ]);
  });

  it("answers a screen that was still waiting for the earlier search term", async () => {
    answerSearchTerms();
    await startQueuedSearch();
    const stale = listFor("古い語", true);

    await searchFor("新しい語");
    await vi.advanceTimersByTimeAsync(10_000);

    await expect(
      Promise.race([stale, Promise.resolve("pending")])
    ).resolves.not.toBe("pending");
  });

  it("keeps the new search term when the earlier term's screen asks to settle after the change", async () => {
    answerSearchTerms();
    await startQueuedSearch();

    const fresh = searchFor("新しい語");
    const stale = await listFor("古い語", true);

    expect(stale).toMatchObject({
      error: { kind: "superseded" },
      type: "Failure",
    });
    expect(await fresh).toMatchObject({
      type: "Success",
      value: {
        incomplete: false,
        options: NEWER_SEARCHED.map(({ databaseId }) => ({ databaseId })),
      },
    });
    expect(requests()).toEqual([
      "POST /v1/search",
      "POST /v1/search",
      ...NEWER_DATABASE_REQUESTS,
    ]);
  });

  it("keeps the finished search of the new term when the earlier term's screen asks to settle late", async () => {
    answerSearchTerms();
    await startQueuedSearch();
    await listFor("新しい語");
    await vi.advanceTimersByTimeAsync(10_000);
    const sent = requests();

    expect(await listFor("古い語", true)).toMatchObject({ type: "Success" });
    expect(await listFor("新しい語", true)).toMatchObject({
      type: "Success",
      value: {
        incomplete: false,
        options: NEWER_SEARCHED.map(({ databaseId }) => ({ databaseId })),
      },
    });
    expect(requests()).toEqual([
      ...sent,
      "POST /v1/search",
      ...SEARCHED_DATABASE_REQUESTS,
    ]);
  });

  it("drops a search restarted by a late settle request once the term changes again", async () => {
    answerSearchTerms();
    await startQueuedSearch();
    await listFor("新しい語");
    await vi.advanceTimersByTimeAsync(10_000);
    const sent = requests();

    const restarted = listFor("古い語", true);
    const latest = await searchFor("検索語");
    await vi.advanceTimersByTimeAsync(10_000);

    expect(await restarted).toMatchObject({
      error: { kind: "superseded" },
      type: "Failure",
    });
    expect(latest).toMatchObject({ type: "Success" });
    expect(requests()).toEqual([...sent, "POST /v1/search"]);
    expect(network.mock.lastCall?.[1]?.body).toContain("検索語");
  });

  it("does not count a pause that only a dropped read waited out toward the 8 second limit", async () => {
    const changed = new AbortController();
    answerWith(
      () => {
        setTimeout(() => changed.abort(), 1000);
        return limited("5")();
      },
      limited("4"),
      bot
    );
    const dropped = requestNotionAs(
      "background",
      TOKEN,
      `/v1/databases/${DATABASE}`,
      undefined,
      changed.signal
    );

    expect(await dropped).toMatchObject({
      error: { kind: "superseded" },
      type: "Failure",
    });
    expect(await testNotionConnection(TOKEN)).toMatchObject({
      type: "Success",
    });
    expect(sentAt).toEqual([START, START + 5000, START + 9000]);
  });

  it("sends a follow-up read once when the new search term needs the same read", async () => {
    answerSearchTerms([SEARCHED[2], NEWER_SEARCHED[0]]);
    await startQueuedSearch();

    const fresh = await searchFor("新しい語");

    expect(fresh).toMatchObject({
      type: "Success",
      value: {
        options: [
          { databaseId: SEARCHED[2].databaseId },
          { databaseId: NEWER_SEARCHED[0].databaseId },
        ],
      },
    });
    expect(requests()).toEqual([
      "POST /v1/search",
      "POST /v1/search",
      SEARCHED_DATABASE_REQUESTS[2],
      NEWER_DATABASE_REQUESTS[0],
    ]);
    expect(Math.min(...sendIntervals())).toBeGreaterThanOrEqual(400);
  });

  it("sends a follow-up read of the earlier search term when the user asks for the same read", async () => {
    answerSearchTerms();
    await startQueuedSearch();

    const fresh = searchFor("新しい語");
    const resolved = await resolveNotionDestinations(TOKEN, [SEARCHED[2]]);
    await fresh;

    expect(resolved.options).toMatchObject([
      { databaseId: SEARCHED[2].databaseId },
    ]);
    expect(requests()).toEqual([
      "POST /v1/search",
      SEARCHED_DATABASE_REQUESTS[2],
      "POST /v1/search",
      ...NEWER_DATABASE_REQUESTS,
    ]);
    expect(Math.min(...sendIntervals())).toBeGreaterThanOrEqual(400);
  });

  it("answers a read of a search term that already changed without sending it", async () => {
    expect(
      await requestNotionAs(
        "background",
        TOKEN,
        `/v1/databases/${DATABASE}`,
        undefined,
        AbortSignal.abort()
      )
    ).toMatchObject({ error: { kind: "superseded" }, type: "Failure" });
    expect(network).not.toHaveBeenCalled();
  });

  it("does not send the earlier search term's reads when the pause from a 429 ends", async () => {
    let limitedOnce = false;
    answerDiscovery((request, body) => {
      if (request === SEARCHED_DATABASE_REQUESTS[0] && !limitedOnce) {
        limitedOnce = true;
        return limited("2")();
      }
      if (
        request === "POST /v1/search" &&
        typeof body === "string" &&
        body.includes("新しい語")
      ) {
        return emptySearch();
      }
    });
    await listFor("古い語");
    await vi.advanceTimersByTimeAsync(500);
    expect(network).toHaveBeenCalledTimes(2);

    await searchFor("新しい語");
    await vi.advanceTimersByTimeAsync(10_000);

    expect(requests()).toEqual([
      "POST /v1/search",
      SEARCHED_DATABASE_REQUESTS[0],
      "POST /v1/search",
    ]);
    expect(sentAt[2]).toBeGreaterThanOrEqual(START + 2000);
    expect(Math.min(...sendIntervals())).toBeGreaterThanOrEqual(400);
  });
});
