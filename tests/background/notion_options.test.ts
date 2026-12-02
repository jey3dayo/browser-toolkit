import { Result } from "@praha/byethrow";
import { safeParse } from "valibot";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createNotionOption } from "@/background/notion";
import { requestNotion } from "@/background/notion_http";
import { registerRuntimeMessageHandlers } from "@/background/runtime";
import { sendNotionRequest } from "@/popup/panes/notion/notionRuntime";
import { createPopupTabs } from "@/popup/runtime_tabs";
import {
  NOTION_PROTOCOL_VERSION,
  NotionOptionNameSchema,
  NotionRequestSchema,
} from "@/schemas/notion";
import { createChromeStub } from "../helpers/chromeStub";
import {
  startNotionRequestClock,
  stubSessionStorage,
} from "../helpers/notionRequests";

const TOKEN = "ntn_dummy_option_token";
const DATABASE = "00000000-0000-4000-8000-000000000001";
const SOURCE = "00000000-0000-4000-8000-000000000002";
const OTHER_DATABASE = "00000000-0000-4000-8000-000000000003";
const SOURCE_PATH = `https://api.notion.com/v1/data_sources/${SOURCE}`;
const DESTINATION = { databaseId: DATABASE, dataSourceId: SOURCE };
const EXISTING = [
  { id: "a%3A", name: "Alpha" },
  { id: "b", name: "Beta" },
];

type Option = { id: string; name: string };

function selectProperty(
  type: "select" | "multi_select" | "status",
  options: readonly Option[]
) {
  return {
    id: type,
    name: type,
    [type]: { options },
    type,
  };
}

function source(
  options: readonly Option[],
  overrides: Record<string, unknown> = {}
) {
  return Response.json({
    id: SOURCE,
    in_trash: false,
    object: "data_source",
    parent: { database_id: DATABASE, type: "database_id" },
    properties: {
      Check: { checkbox: {}, id: "check", name: "Check", type: "checkbox" },
      Status: selectProperty("status", EXISTING),
      Tags: selectProperty("multi_select", options),
      Title: { id: "title", name: "Title", title: {}, type: "title" },
      Type: selectProperty("select", options),
    },
    ...overrides,
  });
}

function apiError(status: number, message: string) {
  return Response.json(
    { code: "validation_error", message, object: "error", status },
    { status }
  );
}

const network = vi.fn<typeof fetch>();

function methods() {
  return network.mock.calls.map(([, init]) => init?.method);
}

function patchBody(index: number): unknown {
  const body = network.mock.calls[index]?.[1]?.body;
  expect(typeof body).toBe("string");
  return typeof body === "string" ? JSON.parse(body) : undefined;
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

describe("createNotionOption", () => {
  it.each(["select", "multi_select"] as const)(
    "keeps every existing %s option by ID and appends the new name",
    async (type) => {
      const propertyId = type;
      const created = { id: "new", name: "Gamma" };
      network
        .mockResolvedValueOnce(source(EXISTING))
        .mockResolvedValueOnce(source([...EXISTING, created]));

      const result = await createNotionOption(
        TOKEN,
        DESTINATION,
        propertyId,
        "Gamma"
      );

      expect(methods()).toEqual(["GET", "PATCH"]);
      expect(network.mock.calls[1]?.[0]).toBe(SOURCE_PATH);
      expect(patchBody(1)).toEqual({
        properties: {
          [propertyId]: {
            [type]: {
              options: [{ id: "a%3A" }, { id: "b" }, { name: "Gamma" }],
            },
          },
        },
      });
      expect(result).toEqual(
        Result.succeed({
          optionId: "new",
          properties: expect.arrayContaining([
            expect.objectContaining({
              id: propertyId,
              options: [...EXISTING, created],
            }),
          ]),
        })
      );
    }
  );

  it("returns the refreshed properties of the whole destination", async () => {
    network
      .mockResolvedValueOnce(source(EXISTING))
      .mockResolvedValueOnce(
        source([...EXISTING, { id: "new", name: "Gamma" }])
      );

    const result = await createNotionOption(
      TOKEN,
      DESTINATION,
      "select",
      "Gamma"
    );

    expect(result).toEqual(
      Result.succeed({
        optionId: "new",
        properties: expect.arrayContaining([
          expect.objectContaining({ id: "title", type: "title" }),
          expect.objectContaining({
            id: "select",
            options: [...EXISTING, { id: "new", name: "Gamma" }],
          }),
        ]),
      })
    );
  });

  it("reuses an existing option with the same name ignoring case and spaces", async () => {
    network.mockResolvedValueOnce(source(EXISTING));

    const result = await createNotionOption(
      TOKEN,
      DESTINATION,
      "select",
      " ALPHA "
    );

    expect(methods()).toEqual(["GET"]);
    expect(result).toEqual(
      Result.succeed({
        optionId: "a%3A",
        properties: expect.arrayContaining([
          expect.objectContaining({ id: "select", options: EXISTING }),
        ]),
      })
    );
  });

  it.each([
    { label: "missing", propertyId: "missing" },
    { label: "status", propertyId: "status" },
    { label: "checkbox", propertyId: "check" },
  ])("rejects a $label property without writing", async ({ propertyId }) => {
    network.mockResolvedValueOnce(source(EXISTING));

    expect(
      await createNotionOption(TOKEN, DESTINATION, propertyId, "Gamma")
    ).toEqual(Result.fail({ kind: "invalid-request" }));
    expect(methods()).toEqual(["GET"]);
  });

  it.each([
    {
      label: "another database",
      overrides: {
        parent: { database_id: OTHER_DATABASE, type: "database_id" },
      },
    },
    { label: "a trashed data source", overrides: { in_trash: true } },
  ])("rejects $label without writing", async ({ overrides }) => {
    network.mockResolvedValueOnce(source(EXISTING, overrides));

    expect(
      await createNotionOption(TOKEN, DESTINATION, "select", "Gamma")
    ).toEqual(Result.fail({ kind: "unavailable-destination" }));
    expect(methods()).toEqual(["GET"]);
  });

  it("redacts the option name from a failed write", async () => {
    network
      .mockResolvedValueOnce(source(EXISTING))
      .mockResolvedValueOnce(
        apiError(400, "Option Secret Gamma is not allowed")
      );

    const result = await createNotionOption(
      TOKEN,
      DESTINATION,
      "select",
      "Secret Gamma"
    );

    expect(result).toEqual(
      Result.fail(
        expect.objectContaining({
          code: "validation_error",
          kind: "validation",
          status: 400,
        })
      )
    );
    expect(JSON.stringify(result)).not.toContain("Secret Gamma");
  });

  it("reports a write response that lacks the new option", async () => {
    network
      .mockResolvedValueOnce(source(EXISTING))
      .mockResolvedValueOnce(source(EXISTING));

    expect(
      await createNotionOption(TOKEN, DESTINATION, "select", "Gamma")
    ).toEqual(Result.fail({ kind: "invalid-response" }));
  });

  it("runs concurrent creations one after another so none deletes the other's option", async () => {
    const first = { id: "first", name: "First" };
    const second = { id: "second", name: "Second" };
    let releaseFirstPatch: () => void = () => undefined;
    const firstPatchHeld = new Promise<void>((resolve) => {
      releaseFirstPatch = resolve;
    });
    network
      .mockResolvedValueOnce(source(EXISTING))
      .mockImplementationOnce(async () => {
        await firstPatchHeld;
        return source([...EXISTING, first]);
      })
      .mockResolvedValueOnce(source([...EXISTING, first]))
      .mockResolvedValueOnce(source([...EXISTING, first, second]));

    const firstCreation = createNotionOption(
      TOKEN,
      DESTINATION,
      "select",
      "First"
    );
    const secondCreation = createNotionOption(
      TOKEN,
      DESTINATION,
      "select",
      "Second"
    );
    await vi.waitFor(() => expect(methods()).toEqual(["GET", "PATCH"]));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(methods()).toEqual(["GET", "PATCH"]);

    releaseFirstPatch();
    expect(await firstCreation).toEqual(
      Result.succeed(expect.objectContaining({ optionId: "first" }))
    );
    expect(await secondCreation).toEqual(
      Result.succeed(expect.objectContaining({ optionId: "second" }))
    );
    expect(methods()).toEqual(["GET", "PATCH", "GET", "PATCH"]);
    expect(patchBody(3)).toEqual({
      properties: {
        select: {
          select: {
            options: [
              { id: "a%3A" },
              { id: "b" },
              { id: "first" },
              { name: "Second" },
            ],
          },
        },
      },
    });
  });

  it("still runs the next creation after one fails", async () => {
    network
      .mockResolvedValueOnce(apiError(500, "boom"))
      .mockResolvedValueOnce(source(EXISTING));

    const failed = await createNotionOption(TOKEN, DESTINATION, "select", "X");
    const reused = await createNotionOption(
      TOKEN,
      DESTINATION,
      "select",
      "Alpha"
    );

    expect(Result.isFailure(failed)).toBe(true);
    expect(reused).toEqual(
      Result.succeed(expect.objectContaining({ optionId: "a%3A" }))
    );
  });
});

describe("notionCreateOption request", () => {
  const request = {
    action: "notionCreateOption",
    ...DESTINATION,
    name: "Gamma",
    propertyId: "select",
    version: NOTION_PROTOCOL_VERSION,
  };

  it("trims the name", () => {
    const parsed = safeParse(NotionRequestSchema, {
      ...request,
      name: "  Gamma  ",
    });
    expect(parsed.success && parsed.output).toEqual(request);
  });

  it.each([
    { label: "an empty name", patch: { name: "" } },
    { label: "a blank name", patch: { name: " \t " } },
    { label: "a comma in the name", patch: { name: "a,b" } },
    { label: "a 101 character name", patch: { name: "a".repeat(101) } },
    { label: "a missing version", patch: { version: undefined } },
    { label: "an empty property ID", patch: { propertyId: "" } },
  ])("rejects $label", ({ patch }) => {
    expect(
      safeParse(NotionRequestSchema, { ...request, ...patch }).success
    ).toBe(false);
  });

  it("accepts a 100 character name", () => {
    expect(safeParse(NotionOptionNameSchema, "a".repeat(100)).success).toBe(
      true
    );
  });
});

describe("requestNotion method", () => {
  beforeEach(() => {
    network.mockResolvedValue(Response.json({}));
  });

  it("keeps GET without a body and POST with a body", async () => {
    await requestNotion(TOKEN, "/v1/users/me");
    await requestNotion(TOKEN, "/v1/pages", "{}");

    expect(methods()).toEqual(["GET", "POST"]);
  });

  it("uses PATCH only when asked", async () => {
    await requestNotion(TOKEN, `/v1/data_sources/${SOURCE}`, "{}", "PATCH");

    expect(methods()).toEqual(["PATCH"]);
  });
});

describe("notionCreateOption runtime action", () => {
  const EXTENSION_ID = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
  const EXTENSION_ROOT = `chrome-extension://${EXTENSION_ID}`;
  let persisted: Record<string, unknown>;
  let listeners: Array<(...args: unknown[]) => unknown>;

  beforeEach(() => {
    listeners = [];
    persisted = { notionApiToken: TOKEN };
    const chromeStub = createChromeStub({ listeners });
    Object.assign(chromeStub.runtime, {
      getURL: (page: string) => `${EXTENSION_ROOT}/${page}`,
      id: EXTENSION_ID,
    });
    chromeStub.storage.local.get.mockImplementation(
      (keys: string[], callback: (value: unknown) => void) => {
        callback(
          Object.fromEntries(
            keys
              .filter((key) => Object.hasOwn(persisted, key))
              .map((key) => [key, persisted[key]])
          )
        );
      }
    );
    chromeStub.runtime.sendMessage.mockImplementation((message, callback) => {
      listeners[0](
        message,
        {
          id: EXTENSION_ID,
          url: `${EXTENSION_ROOT}/popup.html?entry=popup#pane-notion`,
        },
        callback
      );
    });
    vi.stubGlobal("chrome", chromeStub);
    registerRuntimeMessageHandlers();
  });

  it("creates an option for a popup request using the stored token", async () => {
    network
      .mockResolvedValueOnce(source(EXISTING))
      .mockResolvedValueOnce(
        source([...EXISTING, { id: "new", name: "Gamma" }])
      );

    const result = await sendNotionRequest(createPopupTabs(true), {
      action: "notionCreateOption",
      ...DESTINATION,
      name: " Gamma ",
      propertyId: "select",
    });

    expect(result).toEqual(
      Result.succeed(expect.objectContaining({ optionId: "new" }))
    );
    const headers = new Headers(network.mock.calls[1]?.[1]?.headers);
    expect(headers.get("Authorization")).toBe(`Bearer ${TOKEN}`);
    expect(network.mock.calls[1]?.[1]?.method).toBe("PATCH");
  });

  it("fails without a token and without calling Notion", async () => {
    persisted = {};

    const result = await sendNotionRequest(createPopupTabs(true), {
      action: "notionCreateOption",
      ...DESTINATION,
      name: "Gamma",
      propertyId: "select",
    });

    expect(result).toEqual(Result.fail({ kind: "token-missing" }));
    expect(network).not.toHaveBeenCalled();
  });
});
