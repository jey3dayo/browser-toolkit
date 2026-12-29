import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vite-plus/test";
import { discardNotionCacheOnConnectionChange } from "@/background/notion_cache";
import { resetNotionDiscovery } from "@/background/notion_cached_reads";
import { notionDigest } from "@/background/notion_digest";
import { registerRuntimeMessageHandlers } from "@/background/runtime";
import { NOTION_PROTOCOL_VERSION } from "@/schemas/notion";
import { NOTION_CACHE_KEY } from "@/schemas/notion_cache";
import { notionDestinationId } from "@/utils/notion_destination";
import { type ChromeStub, createChromeStub } from "../helpers/chromeStub";
import { startNotionRequestClock } from "../helpers/notionRequests";

const EXTENSION_ID = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const POPUP = {
  id: EXTENSION_ID,
  url: `chrome-extension://${EXTENSION_ID}/options.html#pane-notion`,
};
const ORIGIN = "https://api.notion.com";
const TOKEN = "ntn_dummy_cache_token";
const OTHER_TOKEN = "ntn_dummy_other_cache_token";
const DATABASE = "00000000-0000-4000-8000-000000000001";
const SOURCE = "00000000-0000-4000-8000-000000000002";
const SECOND_DATABASE = "00000000-0000-4000-8000-000000000003";
const SECOND_SOURCE = "00000000-0000-4000-8000-000000000004";
const START = Date.parse("2026-12-02T00:00:00.000Z");
const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;

const DESTINATION = { databaseId: DATABASE, dataSourceId: SOURCE };
const SECOND_DESTINATION = {
  databaseId: SECOND_DATABASE,
  dataSourceId: SECOND_SOURCE,
};
const NAMES = {
  action: "notionResolveDestinations",
  destinations: [DESTINATION],
};
const SCHEMA = { action: "notionGetDatabaseSchema", ...DESTINATION };
const CANDIDATES = { action: "notionListDatabases" };
const EDITING = { allowStale: true };
const GET_DATABASE = `GET /v1/databases/${DATABASE}`;
const GET_SECOND_DATABASE = `GET /v1/databases/${SECOND_DATABASE}`;
const GET_SOURCE = `GET /v1/data_sources/${SOURCE}`;
const PATCH_SOURCE = `PATCH /v1/data_sources/${SOURCE}`;
const SEARCH = "POST /v1/search";

type Answer = () => Response | Promise<Response>;

const network = vi.fn<typeof fetch>();
let chromeStub: ChromeStub;
let listeners: Array<(...args: unknown[]) => unknown>;
let persisted: Record<string, unknown>;
let answers: Record<string, Answer>;

function database(
  id = DATABASE,
  sourceId = SOURCE,
  title = "Bookmarks",
  icon?: unknown,
  sourceIcon?: unknown
) {
  return () =>
    Response.json({
      data_sources: [{ icon: sourceIcon, id: sourceId, name: "Articles" }],
      icon,
      id,
      object: "database",
      title: [{ plain_text: title }],
    });
}

function source(tags: string[] = [], inTrash = false): Answer {
  return () =>
    Response.json({
      id: SOURCE,
      in_trash: inTrash,
      object: "data_source",
      parent: { database_id: DATABASE, type: "database_id" },
      properties: {
        Tags: {
          id: "tags",
          multi_select: {
            options: tags.map((name) => ({ id: name, name })),
          },
          name: "Tags",
          type: "multi_select",
        },
        Title: { id: "title", name: "Title", title: {}, type: "title" },
      },
    });
}

function search(icon?: unknown): Response {
  return Response.json({
    has_more: false,
    next_cursor: null,
    object: "list",
    results: [
      {
        icon,
        id: SOURCE,
        in_trash: false,
        object: "data_source",
        parent: { database_id: DATABASE, type: "database_id" },
        title: [],
      },
    ],
  });
}

function apiError(status: number, code: string, retryAfter?: string): Answer {
  return () =>
    Response.json(
      { code, message: "refused", object: "error", status },
      { headers: retryAfter ? { "Retry-After": retryAfter } : {}, status }
    );
}

const limited = apiError(429, "rate_limited", "60");

function reachable(): Record<string, Answer> {
  return {
    [GET_DATABASE]: database(),
    [GET_SOURCE]: source(),
    [SEARCH]: search,
  };
}

function limitEverything(): void {
  answers = Object.fromEntries(
    [GET_DATABASE, GET_SECOND_DATABASE, GET_SOURCE, PATCH_SOURCE, SEARCH].map(
      (request) => [request, limited]
    )
  );
}

function sent(): string[] {
  return network.mock.calls.map(
    ([url, init]) => `${init?.method} ${String(url).replace(ORIGIN, "")}`
  );
}

function send(request: Record<string, unknown>): Promise<unknown> {
  return new Promise((resolve) => {
    listeners[0](
      { version: NOTION_PROTOCOL_VERSION, ...request },
      POPUP,
      resolve
    );
  });
}

function isResolving(response: unknown): boolean {
  return (
    typeof response === "object" &&
    response !== null &&
    "value" in response &&
    typeof response.value === "object" &&
    response.value !== null &&
    "resolving" in response.value &&
    response.value.resolving === true
  );
}

async function sendCandidates(
  extra: Record<string, unknown> = {}
): Promise<unknown> {
  const request = { ...CANDIDATES, ...extra };
  const first = await send(request);
  return isResolving(first) ? send({ ...request, settle: true }) : first;
}

function changeToken(token: string | undefined): void {
  if (token === undefined) {
    Reflect.deleteProperty(persisted, "notionApiToken");
  } else {
    persisted.notionApiToken = token;
  }
  for (const [listener] of chromeStub.storage.onChanged.addListener.mock
    .calls) {
    listener({ notionApiToken: {} }, "local");
  }
}

function isoTime(time: number): string {
  return new Date(time).toISOString();
}

function failed(kind: string) {
  return { error: { kind }, type: "Failure" };
}

async function expectLimitWithoutLastAnswers(): Promise<void> {
  const limit = failed("rate-limited");
  expect(await send({ ...NAMES, ...EDITING })).toMatchObject(limit);
  expect(await send({ ...SCHEMA, ...EDITING })).toMatchObject(limit);
  expect(await sendCandidates(EDITING)).toMatchObject(limit);
}

beforeEach(() => {
  listeners = [];
  persisted = { notionApiToken: TOKEN };
  answers = reachable();
  chromeStub = createChromeStub({ listeners });
  Object.assign(chromeStub.runtime, {
    getURL: (page: string) => `chrome-extension://${EXTENSION_ID}/${page}`,
    id: EXTENSION_ID,
  });
  chromeStub.storage.local.get.mockImplementation(
    (keys: string[], callback: (value: unknown) => void) => {
      callback(
        Object.fromEntries(
          keys
            .filter((key) => Object.hasOwn(persisted, key))
            .map((key) => [key, structuredClone(persisted[key])])
        )
      );
    }
  );
  chromeStub.storage.local.set.mockImplementation(
    (items: Record<string, unknown>, callback: () => void) => {
      Object.assign(persisted, structuredClone(items));
      callback();
    }
  );
  chromeStub.storage.local.remove.mockImplementation(
    (key: string, callback: () => void) => {
      Reflect.deleteProperty(persisted, key);
      callback();
    }
  );
  network.mockReset();
  network.mockImplementation((url, init) => {
    const answer =
      answers[`${init?.method} ${String(url).replace(ORIGIN, "")}`];
    return answer
      ? Promise.resolve(answer())
      : Promise.reject(new Error("Unexpected network request"));
  });
  vi.stubGlobal("fetch", network);
  vi.stubGlobal("chrome", chromeStub);
  startNotionRequestClock();
  resetNotionDiscovery();
  vi.setSystemTime(START);
  vi.spyOn(Math, "random").mockReturnValue(0);
  registerRuntimeMessageHandlers();
  discardNotionCacheOnConnectionChange();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("Notion form editing during a rate limit", () => {
  it("reopens a form from the last answers without sending anything while Retry-After: 60 lasts", async () => {
    await send({ ...NAMES, ...EDITING });
    const namesFetchedAt = isoTime(Date.now());
    await send({ ...SCHEMA, ...EDITING });
    const schemaFetchedAt = isoTime(Date.now());
    vi.setSystemTime(START + 2 * HOUR);
    limitEverything();
    network.mockClear();

    const limit = {
      kind: "rate-limited",
      retryAt: isoTime(START + 2 * HOUR + MINUTE),
    };
    expect(await send({ ...SCHEMA, ...EDITING })).toMatchObject({
      type: "Success",
      value: {
        properties: [{ id: "tags" }, { id: "title" }],
        stale: { error: limit, fetchedAt: schemaFetchedAt },
      },
    });
    expect(sent()).toEqual([GET_SOURCE]);

    network.mockClear();
    vi.setSystemTime(START + 2 * HOUR + 30 * 1000);
    expect(await send({ ...NAMES, ...EDITING })).toMatchObject({
      type: "Success",
      value: [{ fetchedAt: namesFetchedAt, label: "Bookmarks" }],
    });
    expect(await send({ ...SCHEMA, ...EDITING })).toMatchObject({
      type: "Success",
      value: { stale: { error: limit, fetchedAt: schemaFetchedAt } },
    });
    expect(network).not.toHaveBeenCalled();
  });

  it("gives the limit, not the last answers, to a screen that is about to save a page", async () => {
    await send(NAMES);
    await send(SCHEMA);
    vi.setSystemTime(START + 2 * HOUR);
    limitEverything();

    expect(await send(SCHEMA)).toMatchObject(failed("rate-limited"));
    expect(await send(NAMES)).toMatchObject(failed("rate-limited"));
  });

  it("asks Notion again once the limit ends and stops marking the answer as old", async () => {
    await send({ ...SCHEMA, ...EDITING });
    vi.setSystemTime(START + HOUR);
    limitEverything();
    await send({ ...SCHEMA, ...EDITING });

    vi.setSystemTime(START + HOUR + MINUTE);
    answers = { [GET_SOURCE]: source(["New"]) };
    const latest = await send({ ...SCHEMA, ...EDITING });
    expect(latest).toMatchObject({
      type: "Success",
      value: { properties: [{ options: [{ name: "New" }] }, { id: "title" }] },
    });
    expect(latest).not.toHaveProperty("value.stale");
  });

  it("stops using the last answers 24 hours after they were fetched", async () => {
    await send({ ...NAMES, ...EDITING });
    await send({ ...SCHEMA, ...EDITING });
    await sendCandidates(EDITING);
    const fetchedAt = Date.now();
    limitEverything();

    vi.setSystemTime(fetchedAt + 24 * HOUR - MINUTE);
    expect(await sendCandidates(EDITING)).toMatchObject({
      type: "Success",
      value: { options: [{ label: "Bookmarks" }] },
    });

    vi.setSystemTime(fetchedAt + 24 * HOUR);
    await expectLimitWithoutLastAnswers();
  });
});

describe("Notion cache lifetimes", () => {
  const pin = { emoji: "📌", type: "emoji" };
  const books = { emoji: "📚", type: "emoji" };
  const externalIcon = {
    external: { url: "https://cdn.example.com/icon.png" },
    type: "external",
  };
  const externalResult = {
    type: "external",
    url: "https://cdn.example.com/icon.png",
  };
  const privateIcon = {
    external: { url: "http://192.168.0.1/icon.png" },
    type: "external",
  };
  const fileIcon = {
    file: { url: "https://cdn.example.com/signed.png" },
    type: "file",
  };

  it.each([
    { databaseIcon: undefined, expected: pin, sourceIcon: pin },
    { databaseIcon: books, expected: books, sourceIcon: undefined },
    { databaseIcon: books, expected: pin, sourceIcon: pin },
    {
      databaseIcon: undefined,
      expected: undefined,
      sourceIcon: undefined,
    },
    {
      databaseIcon: fileIcon,
      expected: externalResult,
      sourceIcon: externalIcon,
    },
    {
      databaseIcon: externalIcon,
      expected: externalResult,
      sourceIcon: fileIcon,
    },
    { databaseIcon: books, expected: externalResult, sourceIcon: externalIcon },
    { databaseIcon: books, expected: books, sourceIcon: privateIcon },
    { databaseIcon: privateIcon, expected: undefined, sourceIcon: fileIcon },
  ])(
    "prefers the saved destination source icon in the response ($sourceIcon, $databaseIcon)",
    async ({ databaseIcon, expected, sourceIcon }) => {
      answers[GET_DATABASE] = database(
        DATABASE,
        SOURCE,
        "Bookmarks",
        databaseIcon,
        sourceIcon
      );
      answers[SEARCH] = () => search(sourceIcon);
      const option = {
        ...DESTINATION,
        ...(expected && { icon: expected }),
        label: "Bookmarks",
        sourceName: "Articles",
      };
      const names = {
        type: "Success",
        value: [{ ...option, connectionId: expect.any(String) }],
      };

      expect(await send(NAMES)).toStrictEqual(names);
      expect(await send(NAMES)).toStrictEqual(names);
      expect(sent()).toEqual([GET_DATABASE]);
      expect(await sendCandidates()).toStrictEqual({
        type: "Success",
        value: { incomplete: false, options: [option] },
      });
      expect(sent()).toEqual([GET_DATABASE, SEARCH, GET_DATABASE]);
    }
  );

  it("uses a source icon from search even when the database only supplies its own icon", async () => {
    answers[GET_DATABASE] = database(DATABASE, SOURCE, "Bookmarks", books);
    answers[SEARCH] = () => search(pin);

    expect(await send(NAMES)).toMatchObject({
      type: "Success",
      value: [{ icon: books }],
    });
    expect(await sendCandidates()).toMatchObject({
      type: "Success",
      value: { options: [{ icon: pin }] },
    });
    expect(sent()).toEqual([GET_DATABASE, SEARCH, GET_DATABASE]);
  });

  it.each([
    { code: "rate_limited", status: 429 },
    { code: "overloaded", status: 529 },
  ])(
    "opens from a fresh name lookup without an icon request that could trigger $status",
    async ({ status, code }) => {
      answers[GET_DATABASE] = database(DATABASE, SOURCE, "Bookmarks", books);
      answers[GET_SOURCE] = apiError(status, code, "60");

      const names = await send(NAMES);
      expect(names).toMatchObject({
        type: "Success",
        value: [{ icon: books, label: "Bookmarks" }],
      });
      expect(await send(NAMES)).toEqual(names);
      expect(sent()).toEqual([GET_DATABASE]);

      answers[GET_SOURCE] = source();
      expect(await send(SCHEMA)).toMatchObject({
        type: "Success",
        value: { properties: [{ id: "tags" }, { id: "title" }] },
      });
      expect(sent()).toEqual([GET_DATABASE, GET_SOURCE]);
    }
  );

  it.each([
    { icon: { emoji: "📌", type: "emoji" }, kept: true },
    { icon: { emoji: "👩🏽‍💻", type: "emoji" }, kept: true },
    { icon: { emoji: "🇯🇵", type: "emoji" }, kept: true },
    { icon: { emoji: "1️⃣", type: "emoji" }, kept: true },
    { icon: { emoji: "1⃣", type: "emoji" }, kept: true },
    { icon: { emoji: "✈️", type: "emoji" }, kept: true },
    {
      icon: {
        file: { url: "https://cdn.example.com/signed.png" },
        type: "file",
      },
      kept: false,
    },
    { icon: null, kept: false },
    { icon: undefined, kept: false },
    { icon: { emoji: "📌", type: "custom_emoji" }, kept: false },
    { icon: { emoji: " \t", type: "emoji" }, kept: false },
    { icon: { emoji: "pin", type: "emoji" }, kept: false },
    { icon: { emoji: "📌\u200d📌", type: "emoji" }, kept: false },
    { icon: { emoji: "\u200d📌", type: "emoji" }, kept: false },
    { icon: { emoji: "📌\u200d", type: "emoji" }, kept: false },
    { icon: { emoji: "📌\u200d\u200d📌", type: "emoji" }, kept: false },
    { icon: { emoji: "📌\u200dA", type: "emoji" }, kept: false },
    { icon: { emoji: "📌📌", type: "emoji" }, kept: false },
    { icon: { emoji: " 📌 ", type: "emoji" }, kept: false },
    {
      icon: { emoji: `📌${"\u200d📌".repeat(16)}`, type: "emoji" },
      kept: false,
    },
  ])(
    "preserves only a valid destination emoji through a cache hit ($icon)",
    async ({ icon, kept }) => {
      answers[GET_DATABASE] = database(DATABASE, SOURCE, "Bookmarks", icon);
      const result = {
        type: "Success",
        value: [
          {
            ...DESTINATION,
            connectionId: expect.any(String),
            ...(kept && { icon }),
            label: "Bookmarks",
            sourceName: "Articles",
          },
        ],
      };

      expect(await send(NAMES)).toStrictEqual(result);
      expect(await send(NAMES)).toStrictEqual(result);
      expect(sent()).toEqual([GET_DATABASE]);
    }
  );

  it("keeps an external destination icon in the stored shape through a cache hit", async () => {
    answers[GET_DATABASE] = database(
      DATABASE,
      SOURCE,
      "Bookmarks",
      externalIcon
    );
    const result = {
      type: "Success",
      value: [
        {
          ...DESTINATION,
          connectionId: expect.any(String),
          icon: externalResult,
          label: "Bookmarks",
          sourceName: "Articles",
        },
      ],
    };

    expect(await send(NAMES)).toStrictEqual(result);
    expect(await send(NAMES)).toStrictEqual(result);
    expect(sent()).toEqual([GET_DATABASE]);
  });

  it("reads a cached destination created before icons were stored", async () => {
    const option = { ...DESTINATION, label: "Bookmarks" };
    persisted[NOTION_CACHE_KEY] = {
      connection: await notionDigest(["notion-cache", TOKEN]),
      destinations: {
        [notionDestinationId(DESTINATION)]: { fetchedAt: START, option },
      },
      schemas: {},
    };

    expect(await send(NAMES)).toStrictEqual({
      type: "Success",
      value: [{ ...option, connectionId: expect.any(String) }],
    });
    expect(sent()).toEqual([]);
  });

  it("answers a schema lookup from the cache for five minutes unless a refresh is asked for", async () => {
    const first = await send(SCHEMA);
    vi.setSystemTime(START + 5 * MINUTE - 1);
    expect(await send(SCHEMA)).toEqual(first);
    expect(sent()).toEqual([GET_SOURCE]);

    await send({ ...SCHEMA, refresh: true });
    expect(sent()).toEqual([GET_SOURCE, GET_SOURCE]);

    vi.setSystemTime(Date.now() + 5 * MINUTE);
    await send(SCHEMA);
    expect(sent()).toEqual([GET_SOURCE, GET_SOURCE, GET_SOURCE]);
  });

  it("answers the candidate list from the cache for an hour unless a refresh is asked for", async () => {
    const first = await sendCandidates();
    expect(first).toMatchObject({
      type: "Success",
      value: { incomplete: false, options: [{ label: "Bookmarks" }] },
    });
    vi.setSystemTime(START + HOUR - 1);
    expect(await sendCandidates()).toEqual(first);
    expect(sent()).toEqual([SEARCH, GET_DATABASE]);

    await sendCandidates({ refresh: true });
    vi.setSystemTime(Date.now() + HOUR);
    await sendCandidates();
    expect(sent()).toEqual([
      SEARCH,
      GET_DATABASE,
      SEARCH,
      GET_DATABASE,
      SEARCH,
      GET_DATABASE,
    ]);
  });

  describe("staged candidate list", () => {
    const THIRD_SOURCE = "00000000-0000-4000-8000-000000000005";

    function standalone(id: string, databaseId: string, title: string) {
      return {
        id,
        in_trash: false,
        object: "data_source",
        parent: { database_id: databaseId, type: "database_id" },
        title: [{ plain_text: title }],
      };
    }

    function searchPage(results: unknown[], nextCursor?: string): Response {
      return Response.json({
        has_more: nextCursor !== undefined,
        next_cursor: nextCursor ?? null,
        object: "list",
        results,
      });
    }

    function holdSecondSearchPage() {
      const secondPage = Promise.withResolvers<Response>();
      let searches = 0;
      answers[SEARCH] = () => {
        searches += 1;
        return searches === 1
          ? searchPage([standalone(SOURCE, DATABASE, "Bookmarks")], "cursor-2")
          : secondPage.promise;
      };
      return {
        release: () =>
          secondPage.resolve(
            searchPage([standalone(SECOND_SOURCE, SECOND_DATABASE, "Reading")])
          ),
      };
    }

    const FIRST_OPTION = {
      databaseId: DATABASE,
      dataSourceId: SOURCE,
      label: "Bookmarks",
    };
    const SECOND_OPTION = {
      databaseId: SECOND_DATABASE,
      dataSourceId: SECOND_SOURCE,
      label: "Reading",
    };

    it("resumes a picker preview only on expansion and reuses the first page's columns and database details", async () => {
      const firstSource = standalone(SOURCE, DATABASE, "");
      const nextSource = standalone(SECOND_SOURCE, SECOND_DATABASE, "Reading");
      answers[SEARCH] = () =>
        sent().filter((request) => request === SEARCH).length === 1
          ? searchPage(
              [
                {
                  ...firstSource,
                  properties: {
                    Title: {
                      id: "title",
                      name: "Preview title",
                      title: {},
                      type: "title",
                    },
                  },
                },
              ],
              "next"
            )
          : searchPage([nextSource]);

      const preview = { preview: true };
      const first = await sendCandidates(preview);
      expect(sent()).toEqual([SEARCH, GET_DATABASE]);
      expect(first).toMatchObject({
        type: "Success",
        value: { hasMore: true, options: [{ label: "Bookmarks" }] },
      });
      expect(await sendCandidates(preview)).toEqual(first);
      expect(await send(SCHEMA)).toMatchObject({
        value: { properties: [{ name: "Preview title" }] },
      });
      expect(sent()).toEqual([SEARCH, GET_DATABASE]);

      expect(await sendCandidates()).toMatchObject({
        value: { options: [{ label: "Bookmarks" }, { label: "Reading" }] },
      });
      expect(sent()).toEqual([SEARCH, GET_DATABASE, SEARCH]);
      expect(
        JSON.parse(String(network.mock.calls.at(-1)?.[1]?.body))
      ).toMatchObject({
        start_cursor: "next",
      });
      expect(await send({ ...SCHEMA, refresh: true })).toMatchObject({
        value: { properties: [{ name: "Tags" }, { name: "Title" }] },
      });
      expect(sent().at(-1)).toBe(GET_SOURCE);
    });

    it.each(["schema lookup", "search preview"])(
      "fetches a database URL even when a %s already cached its columns",
      async (origin) => {
        const databaseUrl =
          "https://www.notion.so/Bookmarks-00000000000040008000000000000001";
        answers[GET_DATABASE] = () =>
          Response.json({
            data_sources: [{ id: SOURCE, name: "Articles" }],
            id: DATABASE,
            object: "database",
            title: [{ plain_text: "Bookmarks" }],
            url: databaseUrl,
          });
        if (origin === "search preview") {
          const sourceObject = await (await source()()).json();
          answers[SEARCH] = () => searchPage([sourceObject]);
          await sendCandidates({ preview: true });
          expect(sent()).not.toContain(GET_SOURCE);
        } else {
          const schema = await send(SCHEMA);
          expect(schema).toMatchObject({ type: "Success" });
          expect(schema).not.toHaveProperty("value.databaseUrl");
        }

        network.mockClear();
        expect(
          await send({ ...SCHEMA, includeDatabaseUrl: true })
        ).toMatchObject({
          type: "Success",
          value: { databaseUrl },
        });
        expect(sent()).toContain(GET_DATABASE);
        expect(sent()).toContain(GET_SOURCE);
      }
    );

    it("drops columns learned from search when a refresh finds the source is gone", async () => {
      const sourceObject = await (await source()()).json();
      answers[SEARCH] = () => searchPage([sourceObject]);
      await sendCandidates({ preview: true });
      expect(await send(SCHEMA)).toMatchObject({ type: "Success" });
      answers[GET_SOURCE] = apiError(404, "object_not_found");
      network.mockClear();
      expect(await send({ ...SCHEMA, refresh: true })).toMatchObject(
        failed("not-found")
      );
      expect(await send(SCHEMA)).toMatchObject(failed("not-found"));
      expect(sent()).toEqual([GET_SOURCE, GET_SOURCE]);
    });

    it("answers with the first search page while the rest is pending, then gives the whole list to the settle request without searching again", async () => {
      const { release } = holdSecondSearchPage();

      expect(await send(CANDIDATES)).toEqual({
        type: "Success",
        value: { incomplete: false, options: [FIRST_OPTION], resolving: true },
      });
      release();
      expect(await send({ ...CANDIDATES, settle: true })).toEqual({
        type: "Success",
        value: { incomplete: false, options: [FIRST_OPTION, SECOND_OPTION] },
      });
      expect(sent()).toEqual([SEARCH, SEARCH]);
    });

    it("answers with the standalone sources while a shared database is still being read", async () => {
      const databaseLookup = Promise.withResolvers<Response>();
      answers[SEARCH] = () =>
        searchPage([
          standalone(SOURCE, DATABASE, "Bookmarks"),
          standalone(SECOND_SOURCE, SECOND_DATABASE, "Videos"),
          standalone(THIRD_SOURCE, SECOND_DATABASE, "Clips"),
        ]);
      answers[GET_SECOND_DATABASE] = () => databaseLookup.promise;

      expect(await send(CANDIDATES)).toEqual({
        type: "Success",
        value: { incomplete: false, options: [FIRST_OPTION], resolving: true },
      });
      databaseLookup.resolve(
        Response.json({
          data_sources: [
            { id: SECOND_SOURCE, name: "Movies" },
            { id: THIRD_SOURCE, name: "Short clips" },
          ],
          id: SECOND_DATABASE,
          object: "database",
          title: [{ plain_text: "Library" }],
        })
      );
      expect(await send({ ...CANDIDATES, settle: true })).toMatchObject({
        type: "Success",
        value: {
          incomplete: false,
          options: [
            FIRST_OPTION,
            { dataSourceId: SECOND_SOURCE, label: "Library" },
            { dataSourceId: THIRD_SOURCE, label: "Library" },
          ],
        },
      });
      expect(sent()).toEqual([SEARCH, GET_SECOND_DATABASE]);
    });

    it("caches the whole list once the search ends even if no settle request follows", async () => {
      const { release } = holdSecondSearchPage();
      await send(CANDIDATES);
      release();

      await vi.waitFor(async () =>
        expect(await send(CANDIDATES)).toEqual({
          type: "Success",
          value: { incomplete: false, options: [FIRST_OPTION, SECOND_OPTION] },
        })
      );
      expect(sent()).toEqual([SEARCH, SEARCH]);
    });
  });

  it("keeps the last complete candidate list when a search is cut short by a limit", async () => {
    await sendCandidates();
    const fetchedAt = isoTime(Date.now());
    vi.setSystemTime(START + 2 * HOUR);
    answers = { ...reachable(), [GET_DATABASE]: limited };

    expect(await sendCandidates()).toEqual({
      type: "Success",
      value: { incomplete: true, options: [] },
    });
    expect(await sendCandidates(EDITING)).toMatchObject({
      type: "Success",
      value: {
        incomplete: false,
        options: [{ fetchedAt, label: "Bookmarks" }],
        stale: { error: { kind: "rate-limited" }, fetchedAt },
      },
    });
  });

  it("asks Notion only for the destinations it has no fresh name for", async () => {
    answers[GET_SECOND_DATABASE] = database(
      SECOND_DATABASE,
      SECOND_SOURCE,
      "Reading"
    );
    await send(NAMES);

    expect(
      await send({ ...NAMES, destinations: [DESTINATION, SECOND_DESTINATION] })
    ).toMatchObject({
      type: "Success",
      value: [{ label: "Bookmarks" }, { label: "Reading" }],
    });
    expect(sent()).toEqual([GET_DATABASE, GET_SECOND_DATABASE]);
  });

  it("omits destinations that share a name even when one name comes from the cache", async () => {
    answers[GET_SECOND_DATABASE] = database(SECOND_DATABASE, SECOND_SOURCE);
    await send(NAMES);

    expect(
      await send({ ...NAMES, destinations: [DESTINATION, SECOND_DESTINATION] })
    ).toEqual({
      type: "Success",
      value: [],
    });
    expect(await send(NAMES)).toMatchObject({
      type: "Success",
      value: [{ label: "Bookmarks" }],
    });
  });

  it("answers later schema lookups with the columns an option addition returned", async () => {
    await send(SCHEMA);
    answers[PATCH_SOURCE] = source(["New"]);
    await send({
      action: "notionCreateOption",
      ...DESTINATION,
      name: "New",
      propertyId: "tags",
    });
    network.mockClear();

    expect(await send(SCHEMA)).toMatchObject({
      type: "Success",
      value: { properties: [{ options: [{ name: "New" }] }, { id: "title" }] },
    });
    expect(network).not.toHaveBeenCalled();
  });
});

describe("Notion destination search by text", () => {
  const SEARCH_FILTER = { property: "object", value: "data_source" };

  function standalone(id: string, databaseId: string, title: string) {
    return {
      id,
      in_trash: false,
      object: "data_source",
      parent: { database_id: databaseId, type: "database_id" },
      title: [{ plain_text: title }],
    };
  }

  function searchPage(results: unknown[], nextCursor?: string): Response {
    return Response.json({
      has_more: nextCursor !== undefined,
      next_cursor: nextCursor ?? null,
      object: "list",
      results,
    });
  }

  function searchBodies(): unknown[] {
    return network.mock.calls
      .filter(([url]) => String(url).endsWith("/v1/search"))
      .map(([, init]) => JSON.parse(String(init?.body)));
  }

  const BOOKMARKS = {
    databaseId: DATABASE,
    dataSourceId: SOURCE,
    label: "Bookmarks",
  };
  const BREWERY = {
    databaseId: SECOND_DATABASE,
    dataSourceId: SECOND_SOURCE,
    label: "酒蔵の記録",
  };

  function holdSecondSearchPage() {
    const secondPage = Promise.withResolvers<Response>();
    let searches = 0;
    answers[SEARCH] = () => {
      searches += 1;
      return searches === 1
        ? searchPage(
            [standalone(SECOND_SOURCE, SECOND_DATABASE, "酒蔵の記録")],
            "cursor-2"
          )
        : secondPage.promise;
    };
    return {
      release: () =>
        secondPage.resolve(
          searchPage([standalone(SOURCE, DATABASE, "Bookmarks")])
        ),
    };
  }

  it("sends a one-character search text to Notion with the data source filter and returns what it finds", async () => {
    answers[SEARCH] = () =>
      searchPage([standalone(SECOND_SOURCE, SECOND_DATABASE, "酒蔵の記録")]);

    expect(await sendCandidates({ query: "酒" })).toEqual({
      type: "Success",
      value: { incomplete: false, options: [BREWERY] },
    });
    expect(searchBodies()).toEqual([
      { filter: SEARCH_FILTER, page_size: 20, query: "酒" },
    ]);
  });

  it("leaves the search text out of the request when none is given", async () => {
    await sendCandidates();

    expect(searchBodies()).toEqual([{ filter: SEARCH_FILTER, page_size: 20 }]);
  });

  it("searches Notion even when the candidate list is fresh and leaves the list as it was", async () => {
    const listed = await sendCandidates();
    network.mockClear();
    answers[SEARCH] = () =>
      searchPage([standalone(SECOND_SOURCE, SECOND_DATABASE, "酒蔵の記録")]);

    expect(await sendCandidates({ query: "酒" })).toMatchObject({
      value: { options: [BREWERY] },
    });
    expect(sent()).toEqual([SEARCH]);
    network.mockClear();

    expect(await sendCandidates()).toEqual(listed);
    expect(network).not.toHaveBeenCalled();
  });

  it("answers a search text with the first page while the rest is pending, then gives the whole result to the settle request without searching again", async () => {
    const { release } = holdSecondSearchPage();
    const request = { ...CANDIDATES, query: "酒" };

    expect(await send(request)).toEqual({
      type: "Success",
      value: { incomplete: false, options: [BREWERY], resolving: true },
    });
    release();
    expect(await send({ ...request, settle: true })).toEqual({
      type: "Success",
      value: { incomplete: false, options: [BREWERY, BOOKMARKS] },
    });
    expect(searchBodies()).toEqual([
      { filter: SEARCH_FILTER, page_size: 20, query: "酒" },
      {
        filter: SEARCH_FILTER,
        page_size: 100,
        query: "酒",
        start_cursor: "cursor-2",
      },
    ]);
  });

  it("searches again for a settle request when no search for that text is held", async () => {
    answers[SEARCH] = () =>
      searchPage([standalone(SECOND_SOURCE, SECOND_DATABASE, "酒蔵の記録")]);
    await send({ ...CANDIDATES, query: "酒" });
    network.mockClear();

    await send({ ...CANDIDATES, query: "酒蔵", settle: true });
    expect(searchBodies()).toEqual([
      { filter: SEARCH_FILTER, page_size: 20, query: "酒蔵" },
    ]);

    network.mockClear();
    resetNotionDiscovery();
    await send({ ...CANDIDATES, query: "酒蔵", settle: true });
    expect(searchBodies()).toHaveLength(1);
  });

  it("keeps a held search for the plain list while a search text is looked up", async () => {
    const { release } = holdSecondSearchPage();
    expect(await send(CANDIDATES)).toMatchObject({
      value: { resolving: true },
    });
    release();
    await vi.waitFor(() => expect(searchBodies()).toHaveLength(2));
    network.mockClear();
    answers[SEARCH] = () =>
      searchPage([standalone(SECOND_SOURCE, SECOND_DATABASE, "酒蔵の記録")]);
    await send({ ...CANDIDATES, query: "酒" });

    expect(await send({ ...CANDIDATES, settle: true })).toEqual({
      type: "Success",
      value: { incomplete: false, options: [BREWERY, BOOKMARKS] },
    });
  });

  it.each([
    { name: "longer than 100 characters", query: "a".repeat(101) },
    { name: "only blanks", query: "  \t " },
    { name: "empty", query: "" },
  ])(
    "rejects a search text that is $name without asking Notion",
    async ({ query }) => {
      expect(await send({ ...CANDIDATES, query })).toEqual(
        failed("invalid-request")
      );
      expect(network).not.toHaveBeenCalled();
    }
  );
});

describe("Notion cache invalidation", () => {
  async function fillCache(): Promise<void> {
    await send({ ...NAMES, ...EDITING });
    await send({ ...SCHEMA, ...EDITING });
    await sendCandidates(EDITING);
  }

  async function expectNothingCached(): Promise<void> {
    limitEverything();
    await expectLimitWithoutLastAnswers();
  }

  it.each([
    { change: "replaced", token: OTHER_TOKEN },
    { change: "removed", token: undefined },
  ])("discards every answer when the token is $change", async ({ token }) => {
    await fillCache();
    changeToken(token);
    changeToken(TOKEN);
    vi.setSystemTime(START + 2 * HOUR);

    await expectNothingCached();
  });

  it("does not answer another connection from the cache", async () => {
    await fillCache();
    persisted.notionApiToken = OTHER_TOKEN;
    network.mockClear();

    await send(NAMES);
    await send(SCHEMA);
    await sendCandidates();
    expect(sent()).toEqual([GET_DATABASE, GET_SOURCE, SEARCH, GET_DATABASE]);
  });

  it("does not write back an answer that arrives after the token changed", async () => {
    let arrive: (response: Response) => void = () => undefined;
    answers[GET_SOURCE] = () =>
      new Promise<Response>((resolve) => {
        arrive = resolve;
      });
    const pending = send({ ...SCHEMA, ...EDITING });
    await vi.waitFor(() => expect(network).toHaveBeenCalled());
    changeToken(OTHER_TOKEN);
    await send({ ...NAMES, ...EDITING });
    arrive(await source(["Old"])());
    await pending;

    network.mockClear();
    await send(NAMES);
    expect(network).not.toHaveBeenCalled();

    changeToken(TOKEN);
    await expectNothingCached();
  });

  it("discards every answer of the connection after a 401", async () => {
    await fillCache();
    vi.setSystemTime(START + 2 * HOUR);
    answers[GET_SOURCE] = apiError(401, "unauthorized");

    expect(await send({ ...SCHEMA, ...EDITING })).toMatchObject(
      failed("unauthorized")
    );
    await expectNothingCached();
  });

  it("discards every answer of the connection when a 401 cuts a candidate search short", async () => {
    await fillCache();
    answers[GET_DATABASE] = apiError(401, "unauthorized");

    expect(await sendCandidates({ refresh: true })).toEqual({
      type: "Success",
      value: { incomplete: true, options: [] },
    });
    vi.setSystemTime(START + 2 * HOUR);
    await expectNothingCached();
  });

  it.each([
    { answer: apiError(404, "object_not_found"), kind: "not-found" },
    { answer: apiError(403, "restricted_resource"), kind: "forbidden" },
    { answer: source([], true), kind: "unavailable-destination" },
  ])(
    "drops a destination whose schema lookup ends in $kind and keeps nothing of it on screen",
    async ({ answer, kind }) => {
      await fillCache();
      vi.setSystemTime(START + 2 * HOUR);
      answers[GET_SOURCE] = answer;

      expect(await send({ ...SCHEMA, ...EDITING })).toMatchObject(failed(kind));
      limitEverything();
      expect(await send({ ...NAMES, ...EDITING })).toMatchObject(
        failed("rate-limited")
      );
      expect(await sendCandidates(EDITING)).toMatchObject({
        type: "Success",
        value: { options: [] },
      });
    }
  );

  it("drops a destination that answers 404 while another in the same lookup is limited", async () => {
    answers[GET_SECOND_DATABASE] = database(
      SECOND_DATABASE,
      SECOND_SOURCE,
      "Reading"
    );
    const both = { ...NAMES, destinations: [DESTINATION, SECOND_DESTINATION] };
    await fillCache();
    await send({ ...both, ...EDITING });
    const fetchedAt = isoTime(Date.now());
    vi.setSystemTime(START + 2 * HOUR);
    limitEverything();
    answers[GET_DATABASE] = apiError(404, "object_not_found");

    expect(await send({ ...both, ...EDITING })).toMatchObject({
      type: "Success",
      value: [{ ...SECOND_DESTINATION, fetchedAt, label: "Reading" }],
    });
    expect(await send(both)).toMatchObject(failed("rate-limited"));

    limitEverything();
    expect(await send({ ...NAMES, ...EDITING })).toMatchObject(
      failed("rate-limited")
    );
    expect(await send({ ...SCHEMA, ...EDITING })).toMatchObject(
      failed("rate-limited")
    );
    expect(await sendCandidates(EDITING)).toMatchObject({
      type: "Success",
      value: { options: [] },
    });
  });

  it("drops the schema of a destination that a name lookup no longer finds", async () => {
    await fillCache();
    answers[GET_DATABASE] = apiError(404, "object_not_found");

    expect(await send({ ...NAMES, refresh: true })).toEqual({
      type: "Success",
      value: [],
    });
    vi.setSystemTime(START + 2 * HOUR);
    limitEverything();
    expect(await send({ ...SCHEMA, ...EDITING })).toMatchObject(
      failed("rate-limited")
    );
  });
});
