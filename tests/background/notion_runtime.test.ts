import { createHash } from "node:crypto";
import { Result } from "@praha/byethrow";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetNotionDiscovery } from "@/background/notion_cached_reads";
import { registerRuntimeMessageHandlers } from "@/background/runtime";
import {
  createNotionClipDraft,
  readNotionTab,
} from "@/popup/panes/notion/notionClipInput";
import { sendNotionRequest } from "@/popup/panes/notion/notionRuntime";
import { createPopupTabs } from "@/popup/runtime_tabs";
import {
  NOTION_PROTOCOL_VERSION,
  type NotionForm,
  type NotionFormInput,
  NotionRequestSchema,
} from "@/schemas/notion";
import {
  legacyReadLaterForm,
  legacyResearchForm,
  legacyTitleLinkForm,
  legacyUrlColumnForm,
  legacyWithdrawnTitleForm,
} from "../fixtures/notionLegacyForms";
import { type ChromeStub, createChromeStub } from "../helpers/chromeStub";
import { paragraph, text } from "../helpers/notionBlocks";
import { startNotionRequestClock } from "../helpers/notionRequests";

const EXTENSION_ID = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const EXTENSION_ROOT = `chrome-extension://${EXTENSION_ID}`;
const POPUP = {
  id: EXTENSION_ID,
  url: `${EXTENSION_ROOT}/popup.html?entry=popup#pane-notion`,
};
const OPTIONS = {
  id: EXTENSION_ID,
  url: `${EXTENSION_ROOT}/options.html#pane-settings?focus=notion-forms`,
};
const DATABASE = "00000000-0000-4000-8000-000000000001";
const SOURCE = "00000000-0000-4000-8000-000000000002";
const PAGE = "00000000-0000-4000-8000-000000000003";
const FORM = "00000000-0000-4000-8000-000000000004";
const SECOND_FORM = "00000000-0000-4000-8000-000000000005";
const TOKEN = "ntn_dummy_runtime_token";
const PAGE_URL = "https://www.notion.so/test-page";
const FORM_INPUT: NotionFormInput = {
  clipAction: "bookmark",
  databaseId: DATABASE,
  dataSourceId: SOURCE,
  defaults: [],
  detectExistingPages: false,
  id: FORM,
  schemaVersion: 2,
};
const STORED_FORM: NotionForm = { ...FORM_INPUT, revision: 1 };

const TEST_CONNECTION = { action: "notionTestConnection" } as const;
const READ_FORMS = { action: "notionReadForms" } as const;

const CREATE_PAGE = {
  action: "notionCreatePage",
  connectionId: "0".repeat(64),
  formId: FORM,
  revision: 1,
  title: "An article",
  url: "https://example.test/article",
  values: [],
} as const;

const network = vi.fn<typeof fetch>();
let chromeStub: ChromeStub;
let listeners: Array<(...args: unknown[]) => unknown>;
let persisted: Record<string, unknown>;

beforeEach(() => {
  listeners = [];
  persisted = {};
  chromeStub = createChromeStub({ listeners });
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
  network.mockReset();
  network.mockRejectedValue(new Error("Unexpected network request"));
  vi.stubGlobal("fetch", network);
  vi.stubGlobal("chrome", chromeStub);
  startNotionRequestClock();
  resetNotionDiscovery();
  registerRuntimeMessageHandlers();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function send(
  request: Record<string, unknown>,
  sender: Record<string, unknown> = POPUP,
  expectOpen: boolean | null = true,
  versioned = true
) {
  const [listener] = listeners;
  let returnValue: unknown;
  const response = new Promise<unknown>((resolve) => {
    returnValue = listener(
      versioned ? { version: NOTION_PROTOCOL_VERSION, ...request } : request,
      sender,
      resolve
    );
  });
  if (expectOpen !== null) {
    expect(returnValue).toBe(expectOpen);
  }
  return response;
}

async function resolveConnectionId(): Promise<string> {
  network.mockResolvedValueOnce(
    Response.json({
      data_sources: [{ id: SOURCE, name: "Articles" }],
      id: DATABASE,
      object: "database",
      title: [{ plain_text: "Bookmarks" }],
    })
  );
  chromeStub.runtime.sendMessage.mockImplementation((request, callback) => {
    listeners[0](request, POPUP, callback);
  });
  const result = await sendNotionRequest(createPopupTabs(true), {
    action: "notionResolveDestinations",
    destinations: [{ databaseId: DATABASE, dataSourceId: SOURCE }],
  });
  if (Result.isFailure(result) || !result.value[0]) {
    throw new Error("Could not resolve the destination connection");
  }
  return result.value[0].connectionId;
}

function notionTitleSource() {
  return Response.json({
    id: SOURCE,
    in_trash: false,
    object: "data_source",
    parent: { database_id: DATABASE, type: "database_id" },
    properties: {
      Title: { id: "title", name: "Title", title: {}, type: "title" },
    },
  });
}

function createForm(form: NotionFormInput) {
  return {
    action: "notionMutateForm",
    mutation: { form, operation: "create" },
  };
}

function updateForm(form: NotionForm) {
  return {
    action: "notionMutateForm",
    mutation: { form, operation: "update" },
  };
}

function reorderForms(formIds: string[]) {
  return {
    action: "notionMutateForm",
    mutation: { formIds, operation: "reorder" },
  };
}

function failure(kind: string) {
  return { error: { kind }, type: "Failure" };
}

describe("Notion runtime listener", () => {
  it.each([POPUP, OPTIONS])(
    "accepts $url from this extension",
    async (sender) => {
      persisted.notionApiToken = ` ${TOKEN} `;
      network.mockResolvedValueOnce(
        Response.json({
          id: SOURCE,
          name: "Test Bot",
          object: "user",
          type: "bot",
        })
      );

      expect(await send(TEST_CONNECTION, sender)).toEqual(
        Result.succeed({ botId: SOURCE, name: "Test Bot" })
      );
      const [url, init] = network.mock.calls[0];
      expect(url).toBe("https://api.notion.com/v1/users/me");
      expect(new Headers(init?.headers).get("Authorization")).toBe(
        `Bearer ${TOKEN}`
      );
    }
  );

  it.each([
    { id: EXTENSION_ID, url: "https://example.test/popup.html" },
    { id: EXTENSION_ID, url: `${EXTENSION_ROOT}/content.html` },
    {
      id: EXTENSION_ID,
      url: "chrome-extension://bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb/options.html",
    },
    { id: "different-extension", url: POPUP.url },
    { id: EXTENSION_ID },
    { url: OPTIONS.url },
  ])(
    "denies a sender without the matching extension page and ID",
    async (sender) => {
      expect(await send(TEST_CONNECTION, sender, false)).toEqual(
        failure("forbidden")
      );
      expect(await send(createForm(FORM_INPUT), sender, false)).toEqual(
        failure("forbidden")
      );
      expect(chromeStub.storage.local.get).not.toHaveBeenCalled();
      expect(chromeStub.storage.local.set).not.toHaveBeenCalled();
      expect(network).not.toHaveBeenCalled();
    }
  );

  it.each([
    { action: "notionTestConnection", token: "unexpected-token" },
    {
      action: "notionGetDatabaseSchema",
      databaseId: DATABASE,
      dataSourceId: "invalid",
    },
    { ...CREATE_PAGE, dataSourceId: SOURCE },
    { ...CREATE_PAGE, revision: 0 },
    {
      ...CREATE_PAGE,
      values: [{ propertyId: "check", type: "checkbox", value: "false" }],
    },
    {
      action: "notionMutateForm",
      mutation: { formId: FORM, operation: "delete" },
    },
  ])(
    "rejects invalid $action payloads before using storage or fetch",
    async (request) => {
      expect(await send(request, POPUP, false)).toEqual(
        failure("invalid-request")
      );
      expect(chromeStub.storage.local.get).not.toHaveBeenCalled();
      expect(chromeStub.storage.local.set).not.toHaveBeenCalled();
      expect(network).not.toHaveBeenCalled();
    }
  );

  it.each([
    { kind: "token-missing", token: undefined },
    { kind: "token-missing", token: " " },
    { kind: "storage", token: 123 },
  ])(
    "returns $kind for an unusable stored token without sending a request",
    async ({ kind, token }) => {
      persisted.notionApiToken = token;
      expect(await send(TEST_CONNECTION)).toEqual(failure(kind));
      expect(network).not.toHaveBeenCalled();
    }
  );

  it("distinguishes storage read errors from a missing token and drops internal error text", async () => {
    chromeStub.storage.local.get.mockImplementationOnce(
      (_, callback: (value: unknown) => void) => {
        chromeStub.runtime.lastError = { message: "internal storage detail" };
        callback({});
        chromeStub.runtime.lastError = null;
      }
    );
    expect(await send(TEST_CONNECTION)).toEqual(failure("storage"));
    expect(network).not.toHaveBeenCalled();
  });

  it("routes destination discovery and schema lookup through the listener", async () => {
    persisted.notionApiToken = TOKEN;
    const source = {
      id: SOURCE,
      in_trash: false,
      object: "data_source",
      parent: { database_id: DATABASE, type: "database_id" },
      properties: {
        Title: { id: "title", name: "Title", title: {}, type: "title" },
      },
      title: [{ plain_text: "Saved articles" }],
    };
    network
      .mockResolvedValueOnce(
        Response.json({
          has_more: false,
          next_cursor: null,
          object: "list",
          results: [source],
        })
      )
      .mockResolvedValueOnce(Response.json(source));

    expect(await send({ action: "notionListDatabases" })).toEqual(
      Result.succeed({
        incomplete: false,
        options: [
          {
            databaseId: DATABASE,
            dataSourceId: SOURCE,
            label: "Saved articles",
          },
        ],
      })
    );
    expect(
      await send({
        action: "notionGetDatabaseSchema",
        databaseId: DATABASE,
        dataSourceId: SOURCE,
      })
    ).toEqual(
      Result.succeed({
        databaseId: DATABASE,
        dataSourceId: SOURCE,
        properties: [{ id: "title", name: "Title", type: "title" }],
      })
    );
  });

  it("migrates same-destination forms offline once and edits both in original order", async () => {
    const second = { ...STORED_FORM, id: SECOND_FORM, revision: 7 };
    persisted.notionForms = [legacyReadLaterForm, legacyResearchForm];
    const reads = await Promise.all([
      send(READ_FORMS),
      send(READ_FORMS, OPTIONS),
    ]);
    expect(reads).toEqual([
      Result.succeed([STORED_FORM, second]),
      Result.succeed([STORED_FORM, second]),
    ]);
    expect(persisted.notionForms).toEqual([STORED_FORM, second]);
    expect(chromeStub.storage.local.set).toHaveBeenCalledTimes(1);
    expect(network).not.toHaveBeenCalled();

    persisted.notionApiToken = TOKEN;
    network.mockResolvedValueOnce(
      Response.json({
        data_sources: [{ id: SOURCE, name: "Web clippings" }],
        id: DATABASE,
        object: "database",
        title: [{ plain_text: "Renamed database" }],
      })
    );
    const destination = { databaseId: DATABASE, dataSourceId: SOURCE };
    expect(
      await send(
        {
          action: "notionResolveDestinations",
          destinations: [destination, destination],
        },
        OPTIONS
      )
    ).toEqual(
      Result.succeed([
        {
          ...destination,
          connectionId: expect.any(String),
          label: "Renamed database",
          sourceName: "Web clippings",
        },
      ])
    );
    expect(network).toHaveBeenCalledTimes(1);

    const firstEdit = {
      ...STORED_FORM,
      defaultUrl: "https://example.test/read-later",
    };
    const secondEdit = {
      ...second,
      defaultUrl: "https://example.test/research",
    };
    expect(await send(updateForm(secondEdit), OPTIONS)).toEqual(
      Result.succeed([STORED_FORM, { ...secondEdit, revision: 8 }])
    );
    expect(await send(updateForm(firstEdit), OPTIONS)).toEqual(
      Result.succeed([
        { ...firstEdit, revision: 2 },
        { ...secondEdit, revision: 8 },
      ])
    );
    expect(persisted.notionForms).toEqual([
      { ...firstEdit, revision: 2 },
      { ...secondEdit, revision: 8 },
    ]);
  });

  it("preserves the full legacy array when migration cannot validate or write", async () => {
    const first = legacyReadLaterForm;
    const second = legacyResearchForm;
    const invalid = [first, { ...second, revision: 0 }];
    persisted.notionForms = invalid;
    expect(await send(READ_FORMS)).toEqual(failure("storage"));
    expect(chromeStub.storage.local.set).not.toHaveBeenCalled();
    expect(persisted.notionForms).toEqual(invalid);

    const valid = [first, second];
    persisted.notionForms = valid;
    chromeStub.storage.local.set.mockImplementationOnce(
      (_, callback: () => void) => {
        chromeStub.runtime.lastError = { message: "disk write failed" };
        callback();
        chromeStub.runtime.lastError = null;
      }
    );
    expect(await send(READ_FORMS)).toEqual(failure("storage"));
    expect(persisted.notionForms).toEqual(valid);
    expect(await send(READ_FORMS)).toEqual(
      Result.succeed([
        STORED_FORM,
        { ...STORED_FORM, id: SECOND_FORM, revision: 7 },
      ])
    );
    expect(network).not.toHaveBeenCalled();
  });

  it("rejects writes from old screens before accessing storage or Notion", async () => {
    persisted.notionApiToken = TOKEN;
    const legacy = legacyReadLaterForm;
    persisted.notionForms = [legacy];
    const deleteRequest = {
      action: "notionMutateForm",
      mutation: { formId: FORM, operation: "delete", revision: 1 },
    };
    expect(await send(deleteRequest, OPTIONS, null, false)).toEqual(
      failure("stale-form")
    );
    expect(persisted.notionForms).toEqual([legacy]);
    expect(await send(READ_FORMS)).toEqual(Result.succeed([STORED_FORM]));
    chromeStub.storage.local.get.mockClear();
    chromeStub.storage.local.set.mockClear();
    expect(await send(deleteRequest, OPTIONS, false, false)).toEqual(
      failure("stale-form")
    );
    expect(await send(CREATE_PAGE, POPUP, false, false)).toEqual(
      failure("stale-form")
    );
    expect(
      await send(
        {
          action: "notionMutateForm",
          mutation: { form: legacy, operation: "update" },
        },
        OPTIONS,
        false,
        false
      )
    ).toEqual(failure("stale-form"));
    expect(
      await send(
        {
          action: "notionMutateForm",
          mutation: {
            form: { ...legacy, id: SECOND_FORM },
            operation: "create",
          },
        },
        OPTIONS,
        false,
        false
      )
    ).toEqual(failure("stale-form"));
    expect(chromeStub.storage.local.get).not.toHaveBeenCalled();
    expect(chromeStub.storage.local.set).not.toHaveBeenCalled();
    expect(network).not.toHaveBeenCalled();
    expect(persisted.notionForms).toEqual([STORED_FORM]);
  });

  it.each([
    { active: true, useUrlColumn: true },
    { active: false, useUrlColumn: true },
    { active: true, useUrlColumn: false },
    { active: false, useUrlColumn: false },
  ])(
    "sends the same Bookmark with tab availability $active and URL column $useUrlColumn",
    async ({ active, useUrlColumn }) => {
      const fallbackUrl = "https://example.test/fallback";
      const form: NotionForm = {
        ...STORED_FORM,
        defaults: [
          { propertyId: "title", type: "title", value: "Fallback title" },
          { propertyId: "check", type: "checkbox", value: false },
          { propertyId: "notes", type: "rich_text", value: "Fixed note" },
          ...(useUrlColumn
            ? [
                {
                  propertyId: "source",
                  type: "url" as const,
                  value: fallbackUrl,
                },
              ]
            : []),
        ],
        ...(useUrlColumn
          ? { urlPropertyId: "source" }
          : { defaultUrl: fallbackUrl }),
      };
      persisted.notionForms = [
        useUrlColumn ? legacyUrlColumnForm : legacyTitleLinkForm,
      ];
      expect(await send(READ_FORMS)).toEqual(Result.succeed([form]));
      persisted.notionApiToken = TOKEN;
      const connectionId = await resolveConnectionId();
      const sourceSchema = {
        id: SOURCE,
        in_trash: false,
        object: "data_source",
        parent: { database_id: DATABASE, type: "database_id" },
        properties: {
          Check: { checkbox: {}, id: "check", name: "Check", type: "checkbox" },
          Notes: {
            id: "notes",
            name: "Notes",
            rich_text: {},
            type: "rich_text",
          },
          Source: { id: "source", name: "Source", type: "url", url: {} },
          Title: { id: "title", name: "Title", title: {}, type: "title" },
          Unset: { checkbox: {}, id: "unset", name: "Unset", type: "checkbox" },
        },
      };
      network
        .mockResolvedValueOnce(Response.json(sourceSchema))
        .mockResolvedValueOnce(Response.json(sourceSchema))
        .mockResolvedValueOnce(
          Response.json({ id: PAGE, object: "page", url: PAGE_URL })
        );
      chromeStub.runtime.sendMessage.mockImplementation((request, callback) => {
        listeners[0](request, POPUP, callback);
      });
      const runtime = createPopupTabs(true);
      const stored = await sendNotionRequest(runtime, READ_FORMS);
      const schema = await sendNotionRequest(runtime, {
        action: "notionGetDatabaseSchema",
        databaseId: DATABASE,
        dataSourceId: SOURCE,
      });
      expect(Result.isSuccess(stored) && Result.isSuccess(schema)).toBe(true);
      if (Result.isFailure(stored) || Result.isFailure(schema)) {
        return;
      }
      const tab = await readNotionTab(
        {
          ...runtime,
          getActiveTab: async () =>
            active
              ? Result.succeed({
                  title: "Tab title",
                  url: "https://example.test/active",
                })
              : Result.fail("Tab unavailable"),
        },
        "popup"
      );
      const { input } = createNotionClipDraft(
        stored.value[0],
        schema.value,
        tab
      );
      expect(
        await sendNotionRequest(runtime, {
          ...input,
          action: "notionCreatePage",
          connectionId,
          formId: FORM,
          revision: 1,
        })
      ).toEqual(Result.succeed({ pageId: PAGE, url: PAGE_URL }));
      const post = network.mock.calls.find(
        ([url, init]) =>
          url === "https://api.notion.com/v1/pages" && init?.method === "POST"
      );
      const body = post?.[1]?.body;
      expect(typeof body === "string" ? JSON.parse(body) : body).toEqual({
        parent: { data_source_id: SOURCE, type: "data_source_id" },
        properties: {
          notes: {
            rich_text: [{ text: { content: "Fixed note" }, type: "text" }],
          },
          title: {
            title: [
              {
                text: {
                  content: active ? "Tab title" : "Fallback title",
                  ...(!useUrlColumn && {
                    link: {
                      url: active ? "https://example.test/active" : fallbackUrl,
                    },
                  }),
                },
                type: "text",
              },
            ],
          },
          ...(useUrlColumn && {
            source: {
              url: active ? "https://example.test/active" : fallbackUrl,
            },
          }),
        },
      });
    }
  );

  it("keeps the old title fallback tied to its original column", async () => {
    const oldTitle = {
      propertyId: "old-title",
      type: "title",
      value: "Old title",
    } as const;
    const form = { ...STORED_FORM, defaults: [oldTitle] };
    persisted.notionForms = [legacyWithdrawnTitleForm];
    expect(await send(READ_FORMS)).toEqual(Result.succeed([form]));
    chromeStub.runtime.sendMessage.mockImplementation((request, callback) => {
      listeners[0](request, POPUP, callback);
    });
    const stored = await sendNotionRequest(createPopupTabs(true), READ_FORMS);
    if (Result.isFailure(stored)) {
      throw new Error("Could not read migrated form");
    }
    const schema = {
      databaseId: DATABASE,
      dataSourceId: SOURCE,
      properties: [{ id: "new-title", name: "Title", type: "title" as const }],
    };
    const draft = createNotionClipDraft(stored.value[0], schema, {
      hint: "readFailed",
    });
    expect(draft.input.title).toBe("");
    expect(draft.review.get(oldTitle.propertyId)).toMatchObject({
      kind: "column",
    });
    expect(draft.form.defaults).toEqual([oldTitle]);
    expect(
      createNotionClipDraft(stored.value[0], schema, { title: "Current title" })
        .input.title
    ).toBe("Current title");
  });

  it("uses the stored destination and revision when creating a page", async () => {
    persisted.notionApiToken = TOKEN;
    persisted.notionForms = [STORED_FORM];
    expect(await send({ ...CREATE_PAGE, revision: 2 })).toEqual(
      failure("stale-form")
    );
    expect(network).not.toHaveBeenCalled();

    const connectionId = await resolveConnectionId();
    network.mockClear();
    network
      .mockResolvedValueOnce(notionTitleSource())
      .mockResolvedValueOnce(
        Response.json({ id: PAGE, object: "page", url: PAGE_URL })
      );

    expect(await send({ ...CREATE_PAGE, connectionId })).toEqual(
      Result.succeed({ pageId: PAGE, url: PAGE_URL })
    );
    const [[schemaUrl], [pageUrl]] = network.mock.calls;
    expect(schemaUrl).toBe(`https://api.notion.com/v1/data_sources/${SOURCE}`);
    expect(pageUrl).toBe("https://api.notion.com/v1/pages");
  });

  it("records the last used form only after a page is created, and keeps the result if the record fails", async () => {
    persisted.notionApiToken = TOKEN;
    persisted.notionForms = [STORED_FORM];
    expect(await send({ ...CREATE_PAGE, revision: 2 })).toEqual(
      failure("stale-form")
    );
    expect(persisted.notionLastFormId).toBeUndefined();

    const connectionId = await resolveConnectionId();
    const createPage = () => {
      network
        .mockResolvedValueOnce(notionTitleSource())
        .mockResolvedValueOnce(
          Response.json({ id: PAGE, object: "page", url: PAGE_URL })
        );
      return send({ ...CREATE_PAGE, connectionId });
    };
    expect(await createPage()).toEqual(
      Result.succeed({ pageId: PAGE, url: PAGE_URL })
    );
    expect(persisted.notionLastFormId).toBe(FORM);
    expect(persisted.notionSiteForms).toBeUndefined();

    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    persisted.notionLastFormId = SECOND_FORM;
    chromeStub.storage.local.set.mockImplementationOnce(() => {
      throw new Error("write failed");
    });
    expect(await createPage()).toEqual(
      Result.succeed({ pageId: PAGE, url: PAGE_URL })
    );
    expect(persisted.notionLastFormId).toBe(SECOND_FORM);
    warn.mockRestore();
  });

  describe("request priority", () => {
    const NOTION_ORIGIN = "https://api.notion.com";
    const OTHER_DATABASE = "00000000-0000-4000-8000-0000000000a1";
    const OTHER_SOURCE = "00000000-0000-4000-8000-0000000000a2";

    beforeEach(() => {
      vi.spyOn(crypto.subtle, "digest").mockImplementation((_, data) => {
        const bytes = ArrayBuffer.isView(data) ? data : new Uint8Array(data);
        return Promise.resolve(
          Uint8Array.from(createHash("sha256").update(bytes).digest()).buffer
        );
      });
    });

    afterEach(() => {
      vi.mocked(crypto.subtle.digest).mockRestore();
    });

    async function readsInOrder(
      earlier: Record<string, unknown>,
      later: Record<string, unknown>
    ) {
      persisted.notionApiToken = TOKEN;
      const first = Promise.withResolvers<Response>();
      network.mockImplementation((url) => {
        const target = String(url);
        if (target.endsWith("/v1/users/me")) {
          return first.promise;
        }
        if (target.endsWith(`/v1/data_sources/${SOURCE}`)) {
          return Promise.resolve(notionTitleSource());
        }
        if (target.endsWith(`/v1/data_sources/${OTHER_SOURCE}`)) {
          return Promise.resolve(
            Response.json({
              id: OTHER_SOURCE,
              in_trash: false,
              object: "data_source",
              parent: { database_id: OTHER_DATABASE, type: "database_id" },
              properties: {
                Title: { id: "title", name: "Title", title: {}, type: "title" },
              },
            })
          );
        }
        if (target.endsWith(`/v1/databases/${DATABASE}`)) {
          return Promise.resolve(
            Response.json({
              data_sources: [{ id: SOURCE, name: "Articles" }],
              id: DATABASE,
              object: "database",
              title: [{ plain_text: "Bookmarks" }],
            })
          );
        }
        if (target.endsWith(`/v1/databases/${OTHER_DATABASE}`)) {
          return Promise.resolve(
            Response.json({
              data_sources: [{ id: OTHER_SOURCE, name: "Other" }],
              id: OTHER_DATABASE,
              object: "database",
              title: [{ plain_text: "Other database" }],
            })
          );
        }
        return Promise.reject(new Error(`Unexpected request: ${target}`));
      });
      const connection = send(TEST_CONNECTION);
      await vi.waitFor(() => {
        expect(network.mock.calls.map(([url]) => String(url))).toContain(
          `${NOTION_ORIGIN}/v1/users/me`
        );
      });
      const queuedEarlier = send(earlier);
      await vi.advanceTimersByTimeAsync(0);
      const queuedLater = send(later);
      await vi.advanceTimersByTimeAsync(0);
      first.resolve(
        Response.json({
          id: PAGE,
          name: "Dev bot",
          object: "user",
          type: "bot",
        })
      );
      await Promise.all([connection, queuedEarlier, queuedLater]);
      return network.mock.calls.map(([url]) =>
        String(url).replace(NOTION_ORIGIN, "")
      );
    }

    const LOOKUP = {
      action: "notionResolveDestinations",
      destinations: [
        { databaseId: OTHER_DATABASE, dataSourceId: OTHER_SOURCE },
      ],
    };

    const SCHEMA = {
      action: "notionGetDatabaseSchema",
      databaseId: DATABASE,
      dataSourceId: SOURCE,
    };

    it("sends a schema read first when the destination lookup queued before it came from the background", async () => {
      expect(
        await readsInOrder({ ...LOOKUP, background: true }, SCHEMA)
      ).toEqual([
        "/v1/users/me",
        `/v1/data_sources/${SOURCE}`,
        `/v1/databases/${OTHER_DATABASE}`,
      ]);
    });

    it("sends a destination lookup first when the schema read queued before it came from the background", async () => {
      expect(
        await readsInOrder(
          {
            action: "notionGetDatabaseSchema",
            background: true,
            databaseId: OTHER_DATABASE,
            dataSourceId: OTHER_SOURCE,
          },
          {
            ...LOOKUP,
            destinations: [{ databaseId: DATABASE, dataSourceId: SOURCE }],
          }
        )
      ).toEqual([
        "/v1/users/me",
        `/v1/databases/${DATABASE}`,
        `/v1/data_sources/${OTHER_SOURCE}`,
      ]);
    });

    it("sends the destination lookup first when it was not made in the background", async () => {
      expect(await readsInOrder(LOOKUP, SCHEMA)).toEqual([
        "/v1/users/me",
        `/v1/databases/${OTHER_DATABASE}`,
        `/v1/data_sources/${SOURCE}`,
      ]);
    });
  });

  describe("site form memory", () => {
    const SOURCE_URL = "https://Shop.Example.test/item/1?ref=a#top";
    const SECOND_STORED_FORM: NotionForm = { ...STORED_FORM, id: SECOND_FORM };

    async function savePage(request: Record<string, unknown>) {
      network
        .mockResolvedValueOnce(notionTitleSource())
        .mockResolvedValueOnce(
          Response.json({ id: PAGE, object: "page", url: PAGE_URL })
        );
      return await send(request);
    }

    async function prepare() {
      persisted.notionApiToken = TOKEN;
      persisted.notionForms = [STORED_FORM, SECOND_STORED_FORM];
      return await resolveConnectionId();
    }

    it("records the host of the clipped tab once the page is created, one entry per host", async () => {
      const connectionId = await prepare();
      const request = { ...CREATE_PAGE, connectionId, sourceUrl: SOURCE_URL };
      expect(await savePage(request)).toEqual(
        Result.succeed({ pageId: PAGE, url: PAGE_URL })
      );
      expect(persisted.notionSiteForms).toEqual([
        { formId: FORM, host: "shop.example.test", usedAt: expect.any(Number) },
      ]);

      await savePage({
        ...request,
        formId: SECOND_FORM,
        sourceUrl: "https://shop.example.test/other",
      });
      expect(persisted.notionSiteForms).toEqual([
        {
          formId: SECOND_FORM,
          host: "shop.example.test",
          usedAt: expect.any(Number),
        },
      ]);
    });

    it("does not record the edited URL column value as the site", async () => {
      const connectionId = await prepare();
      await savePage({
        ...CREATE_PAGE,
        connectionId,
        sourceUrl: SOURCE_URL,
        url: "https://edited.example.test/",
      });
      expect(persisted.notionSiteForms).toEqual([
        expect.objectContaining({ host: "shop.example.test" }),
      ]);
    });

    it("records nothing when the save fails or the form is stale", async () => {
      const connectionId = await prepare();
      expect(
        await send({
          ...CREATE_PAGE,
          connectionId,
          revision: 2,
          sourceUrl: SOURCE_URL,
        })
      ).toEqual(failure("stale-form"));

      network
        .mockResolvedValueOnce(notionTitleSource())
        .mockResolvedValueOnce(
          Response.json(
            { code: "error", message: "failed", object: "error", status: 400 },
            { status: 400 }
          )
        );
      const failed = await send({
        ...CREATE_PAGE,
        connectionId,
        sourceUrl: SOURCE_URL,
      });
      expect(failed).toMatchObject({ type: "Failure" });
      expect(persisted.notionSiteForms).toBeUndefined();
    });

    it("rejects a source URL that is not a web page", async () => {
      const connectionId = await prepare();
      const rejected = await send(
        { ...CREATE_PAGE, connectionId, sourceUrl: "chrome://extensions" },
        POPUP,
        false
      );
      expect(rejected).toEqual(failure("invalid-request"));
      expect(persisted.notionSiteForms).toBeUndefined();
    });

    it("keeps the save result when the site cannot be recorded", async () => {
      const connectionId = await prepare();
      const warn = vi
        .spyOn(console, "warn")
        .mockImplementation(() => undefined);
      chromeStub.storage.local.set.mockImplementation(
        (items: Record<string, unknown>, callback: () => void) => {
          if (Object.hasOwn(items, "notionSiteForms")) {
            throw new Error(
              "write failed for https://shop.example.test/private?token=demo"
            );
          }
          Object.assign(persisted, structuredClone(items));
          callback();
        }
      );
      expect(
        await savePage({ ...CREATE_PAGE, connectionId, sourceUrl: SOURCE_URL })
      ).toEqual(Result.succeed({ pageId: PAGE, url: PAGE_URL }));
      expect(persisted.notionLastFormId).toBe(FORM);
      expect(persisted.notionSiteForms).toBeUndefined();
      expect(warn).toHaveBeenCalled();
      expect(JSON.stringify(warn.mock.calls)).not.toContain("example.test");
      expect(JSON.stringify(warn.mock.calls)).not.toContain("token=demo");
      warn.mockRestore();
    });

    it("replaces a stored record whose host holds a whole URL instead of a hostname", async () => {
      const connectionId = await prepare();
      persisted.notionSiteForms = [
        {
          formId: SECOND_FORM,
          host: "https://b.test/private?token=demo",
          usedAt: 1,
        },
      ];
      await savePage({ ...CREATE_PAGE, connectionId, sourceUrl: SOURCE_URL });
      expect(persisted.notionSiteForms).toEqual([
        expect.objectContaining({ formId: FORM, host: "shop.example.test" }),
      ]);
      expect(JSON.stringify(persisted.notionSiteForms)).not.toContain("token");
    });

    it("records the host of a page whose address ends with a dot without the dot", async () => {
      const connectionId = await prepare();
      await savePage({
        ...CREATE_PAGE,
        connectionId,
        sourceUrl: "https://shop.example.test./item/1",
      });
      expect(persisted.notionSiteForms).toEqual([
        { formId: FORM, host: "shop.example.test", usedAt: expect.any(Number) },
      ]);
    });

    it("records no site for a page whose host is an IPv6 literal", async () => {
      const connectionId = await prepare();
      expect(
        await savePage({
          ...CREATE_PAGE,
          connectionId,
          sourceUrl: "http://[::1]:8080/page",
        })
      ).toEqual(Result.succeed({ pageId: PAGE, url: PAGE_URL }));
      expect(persisted.notionSiteForms).toBeUndefined();
    });

    it("treats a corrupt record as empty and replaces it", async () => {
      const connectionId = await prepare();
      persisted.notionSiteForms = [{ host: 1 }];
      await savePage({ ...CREATE_PAGE, connectionId, sourceUrl: SOURCE_URL });
      expect(persisted.notionSiteForms).toEqual([
        expect.objectContaining({ formId: FORM, host: "shop.example.test" }),
      ]);
    });
  });

  it("returns an existing page without creating, appending or recording the form, and creates only on an explicit duplicate save", async () => {
    const existingId = "00000000-0000-4000-8000-000000000009";
    const existingUrl = "https://www.notion.so/existing-page";
    const urlColumnSource = () =>
      Response.json({
        id: SOURCE,
        in_trash: false,
        object: "data_source",
        parent: { database_id: DATABASE, type: "database_id" },
        properties: {
          Title: { id: "title", name: "Title", title: {}, type: "title" },
          URL: { id: "url", name: "URL", type: "url", url: {} },
        },
      });
    persisted.notionApiToken = TOKEN;
    persisted.notionForms = [
      { ...STORED_FORM, detectExistingPages: true, urlPropertyId: "url" },
    ];
    const connectionId = await resolveConnectionId();
    const request = {
      ...CREATE_PAGE,
      blocks: [paragraph(text("body"))],
      connectionId,
      sourceUrl: "https://example.test/article",
    };
    const requestLines = () =>
      network.mock.calls.map(
        ([url, init]) => `${init?.method ?? "GET"} ${url}`
      );

    network.mockClear();
    network.mockResolvedValueOnce(urlColumnSource()).mockResolvedValueOnce(
      Response.json({
        has_more: false,
        object: "list",
        results: [
          {
            id: existingId,
            object: "page",
            properties: {
              Title: {
                id: "title",
                title: [{ plain_text: "Saved article" }],
                type: "title",
              },
              URL: { id: "url", type: "url", url: CREATE_PAGE.url },
            },
            url: existingUrl,
          },
        ],
      })
    );
    expect(await send(request)).toEqual(
      Result.succeed({
        existing: [
          { pageId: existingId, title: "Saved article", url: existingUrl },
        ],
        more: false,
      })
    );
    expect(requestLines()).toEqual([
      `GET https://api.notion.com/v1/data_sources/${SOURCE}`,
      `POST https://api.notion.com/v1/data_sources/${SOURCE}/query`,
    ]);
    expect(persisted.notionLastFormId).toBeUndefined();
    expect(persisted.notionSiteForms).toBeUndefined();

    network.mockClear();
    network
      .mockResolvedValueOnce(urlColumnSource())
      .mockResolvedValueOnce(
        Response.json({ id: PAGE, object: "page", url: PAGE_URL })
      )
      .mockResolvedValueOnce(Response.json({ object: "list", results: [] }));
    expect(await send({ ...request, allowDuplicate: true })).toMatchObject(
      Result.succeed({ pageId: PAGE, url: PAGE_URL })
    );
    expect(requestLines()).toEqual([
      `GET https://api.notion.com/v1/data_sources/${SOURCE}`,
      "POST https://api.notion.com/v1/pages",
      `PATCH https://api.notion.com/v1/blocks/${PAGE}/children`,
    ]);
    expect(persisted.notionLastFormId).toBe(FORM);
    expect(persisted.notionSiteForms).toEqual([
      expect.objectContaining({ formId: FORM, host: "example.test" }),
    ]);
  });

  it.each([
    { kind: "unauthorized", status: 401 },
    { kind: "rate-limited", status: 429 },
  ])(
    "fails destination resolution with $kind instead of dropping the destination",
    async ({ kind, status }) => {
      persisted.notionApiToken = TOKEN;
      network.mockImplementation(() =>
        Promise.resolve(
          Response.json(
            { code: "error", message: "failed", object: "error", status },
            { status }
          )
        )
      );
      expect(
        await send({
          action: "notionResolveDestinations",
          destinations: [{ databaseId: DATABASE, dataSourceId: SOURCE }],
        })
      ).toMatchObject(failure(kind));
    }
  );

  it("keeps omitting only the destination that is no longer shared", async () => {
    persisted.notionApiToken = TOKEN;
    network.mockResolvedValueOnce(
      Response.json(
        {
          code: "object_not_found",
          message: "missing",
          object: "error",
          status: 404,
        },
        { status: 404 }
      )
    );
    expect(
      await send({
        action: "notionResolveDestinations",
        destinations: [{ databaseId: DATABASE, dataSourceId: SOURCE }],
      })
    ).toEqual(Result.succeed([]));
  });

  describe("destination resolution cache", () => {
    const RESOLVE = {
      action: "notionResolveDestinations",
      destinations: [{ databaseId: DATABASE, dataSourceId: SOURCE }],
    };
    const NAME_TTL_MS = 60 * 60 * 1000;

    function answerDatabase(parent?: Record<string, unknown>) {
      network.mockImplementation((url) =>
        Promise.resolve(
          String(url).includes("/v1/databases/")
            ? Response.json({
                data_sources: [{ id: SOURCE, name: "Articles" }],
                id: DATABASE,
                object: "database",
                ...(parent && { parent }),
                title: [{ plain_text: "Bookmarks" }],
              })
            : Response.json(
                {
                  code: "object_not_found",
                  message: "missing",
                  object: "error",
                  status: 404,
                },
                { status: 404 }
              )
        )
      );
    }

    beforeEach(() => {
      persisted.notionApiToken = TOKEN;
    });

    it("answers a repeated resolution without a request until it is refreshed or an hour passes", async () => {
      answerDatabase();

      const first = await send(RESOLVE);
      expect(first).toMatchObject(Result.succeed([{ label: "Bookmarks" }]));
      expect(await send(RESOLVE)).toEqual(first);
      expect(network).toHaveBeenCalledTimes(1);

      expect(await send({ ...RESOLVE, refresh: true })).toEqual(first);
      expect(network).toHaveBeenCalledTimes(2);

      vi.setSystemTime(Date.now() + NAME_TTL_MS - 1);
      await send(RESOLVE);
      expect(network).toHaveBeenCalledTimes(2);

      vi.setSystemTime(Date.now() + 1);
      expect(await send(RESOLVE)).toEqual(first);
      expect(network).toHaveBeenCalledTimes(3);
    });

    it("does not answer another connection from the cache", async () => {
      answerDatabase();
      await send(RESOLVE);

      persisted.notionApiToken = "ntn_different_test_token";
      await send(RESOLVE);
      expect(network).toHaveBeenCalledTimes(2);
    });

    it("does not keep a resolution whose parent page could not be read", async () => {
      answerDatabase({ page_id: PAGE, type: "page_id" });

      await send(RESOLVE);
      network.mockClear();
      await send(RESOLVE);
      expect(network).toHaveBeenCalled();
    });
  });

  it("rejects a save when the token changes after sending and before reading the form", async () => {
    persisted.notionApiToken = TOKEN;
    persisted.notionForms = [STORED_FORM];
    const connectionId = await resolveConnectionId();
    network.mockClear();

    let finishRead: () => void = () => undefined;
    const reading = new Promise<void>((resolve) => {
      chromeStub.storage.local.get.mockImplementationOnce((_, callback) => {
        finishRead = () => callback({ notionForms: [STORED_FORM] });
        resolve();
      });
    });
    const response = send({ ...CREATE_PAGE, connectionId });
    await reading;
    persisted.notionApiToken = "ntn_different_test_token";
    finishRead();
    expect(await response).toEqual(failure("stale-connection"));
    expect(network).not.toHaveBeenCalled();
  });

  it("uses the same verified token for schema lookup and POST even if storage changes in between", async () => {
    persisted.notionApiToken = TOKEN;
    persisted.notionForms = [STORED_FORM];
    const connectionId = await resolveConnectionId();
    network.mockClear();
    network
      .mockImplementationOnce(() => {
        persisted.notionApiToken = "ntn_different_test_token";
        return Promise.resolve(notionTitleSource());
      })
      .mockResolvedValueOnce(
        Response.json({ id: PAGE, object: "page", url: PAGE_URL })
      );

    expect(await send({ ...CREATE_PAGE, connectionId })).toEqual(
      Result.succeed({ pageId: PAGE, url: PAGE_URL })
    );
    const post = network.mock.calls.find(([, init]) => init?.method === "POST");
    expect(new Headers(post?.[1]?.headers).get("Authorization")).toBe(
      `Bearer ${TOKEN}`
    );
  });

  it("keeps both additions when the popup and options write concurrently", async () => {
    const second = { ...FORM_INPUT, id: SECOND_FORM };
    const [firstResult, secondResult] = await Promise.all([
      send(createForm(FORM_INPUT)),
      send(createForm(second), OPTIONS),
    ]);
    expect(firstResult).toEqual(Result.succeed([STORED_FORM]));
    const saved = [STORED_FORM, { ...second, revision: 1 }];
    expect(secondResult).toEqual(Result.succeed(saved));
    expect(persisted.notionForms).toEqual(saved);
    expect(network).not.toHaveBeenCalled();
    expect(chromeStub.storage.sync.set).not.toHaveBeenCalled();
  });

  it("stores detection only with a URL column and keeps form saves local", async () => {
    const form = { ...FORM_INPUT, detectExistingPages: true };
    expect(await send(createForm(form), OPTIONS, false)).toEqual(
      failure("invalid-request")
    );
    expect(chromeStub.storage.local.set).not.toHaveBeenCalled();

    const configured = { ...form, urlPropertyId: "source" };
    expect(await send(createForm(configured), OPTIONS)).toEqual(
      Result.succeed([{ ...configured, revision: 1 }])
    );
    expect(await send(READ_FORMS, OPTIONS)).toEqual(
      Result.succeed([{ ...configured, revision: 1 }])
    );
    expect(
      await send({ ...updateForm(STORED_FORM), version: 1 }, OPTIONS, false)
    ).toEqual(failure("stale-form"));
    expect(persisted.notionForms).toEqual([{ ...configured, revision: 1 }]);
    expect(network).not.toHaveBeenCalled();
  });

  describe("field settings", () => {
    const assigned: NotionFormInput = {
      ...FORM_INPUT,
      defaults: [
        { propertyId: "title", type: "title", value: "既定" },
        { propertyId: "notes", type: "rich_text", value: "固定" },
      ],
      fieldSettings: [
        { propertyId: "later", required: true },
        { hidden: true, propertyId: "notes", required: true },
      ],
      fieldSources: [
        { propertyId: "later", source: "page-description", type: "rich_text" },
      ],
      urlPropertyId: "source",
    };

    it("keeps settings and their order through create, update and read", async () => {
      expect(await send(createForm(assigned), OPTIONS)).toEqual(
        Result.succeed([{ ...assigned, revision: 1 }])
      );
      const reordered = {
        ...assigned,
        fieldSettings: assigned.fieldSettings?.toReversed(),
        revision: 1,
      };
      expect(await send(updateForm(reordered), OPTIONS)).toEqual(
        Result.succeed([{ ...reordered, revision: 2 }])
      );
      expect(await send(READ_FORMS, OPTIONS)).toEqual(
        Result.succeed([{ ...reordered, revision: 2 }])
      );
    });

    it.each([
      {
        name: "a duplicated column",
        settings: [{ propertyId: "notes" }, { propertyId: "notes" }],
      },
      { name: "the original URL column", settings: [{ propertyId: "source" }] },
      { name: "an unassigned column", settings: [{ propertyId: "other" }] },
      { name: "the title column", settings: [{ propertyId: "title" }] },
    ])("rejects settings for $name", async ({ settings }) => {
      const form = { ...assigned, fieldSettings: settings };
      expect(await send(createForm(form), OPTIONS, false)).toEqual(
        failure("invalid-request")
      );
      expect(chromeStub.storage.local.set).not.toHaveBeenCalled();
    });

    it("does not add settings to legacy or settings-free forms on read", async () => {
      persisted.notionForms = [
        legacyReadLaterForm,
        { ...STORED_FORM, id: SECOND_FORM },
      ];
      const result = await send(READ_FORMS);
      expect(result).toMatchObject({ type: "Success" });
      expect(JSON.stringify(result)).not.toContain("fieldSettings");
      expect(JSON.stringify(persisted.notionForms)).not.toContain(
        "fieldSettings"
      );
    });
  });

  it("rejects duplicate creation and an update competing for the same revision", async () => {
    persisted.notionForms = [STORED_FORM];
    expect(await send(createForm(FORM_INPUT))).toEqual(failure("conflict"));

    const changed = {
      ...STORED_FORM,
      defaultUrl: "https://example.test/first",
    };
    const [firstResult, secondResult] = await Promise.all([
      send(updateForm(changed)),
      send(
        updateForm({
          ...STORED_FORM,
          defaultUrl: "https://example.test/second",
        }),
        OPTIONS
      ),
    ]);
    const saved = [{ ...changed, revision: 2 }];
    expect(firstResult).toEqual(Result.succeed(saved));
    expect(secondResult).toEqual(failure("stale-form"));
    expect(persisted.notionForms).toEqual(saved);

    const remove = {
      action: "notionMutateForm",
      mutation: { formId: FORM, operation: "delete", revision: 1 },
    };
    expect(await send(remove)).toEqual(failure("stale-form"));
    expect(
      await send({ ...remove, mutation: { ...remove.mutation, revision: 2 } })
    ).toEqual(Result.succeed([]));
    expect(persisted.notionForms).toEqual([]);
  });

  describe("form order", () => {
    const THIRD_FORM = "00000000-0000-4000-8000-000000000006";
    const first = { ...STORED_FORM, revision: 3 };
    const second = { ...STORED_FORM, id: SECOND_FORM, revision: 7 };
    const third = { ...STORED_FORM, id: THIRD_FORM };

    beforeEach(() => {
      persisted.notionForms = [first, second, third];
    });

    it("stores the given order without advancing any revision and reads it back", async () => {
      const reordered = [third, first, second];
      expect(
        await send(reorderForms([THIRD_FORM, FORM, SECOND_FORM]), OPTIONS)
      ).toEqual(Result.succeed(reordered));
      expect(persisted.notionForms).toEqual(reordered);
      expect(await send(READ_FORMS)).toEqual(Result.succeed(reordered));
    });

    it("still accepts an edit made on a screen opened before the reorder", async () => {
      await send(reorderForms([SECOND_FORM, THIRD_FORM, FORM]), OPTIONS);
      const edited = { ...first, defaultUrl: "https://example.test/edited" };
      expect(await send(updateForm(edited), OPTIONS)).toEqual(
        Result.succeed([second, third, { ...edited, revision: 4 }])
      );
    });

    it("adds a form created after a reorder to the end", async () => {
      persisted.notionForms = [first, second];
      await send(reorderForms([SECOND_FORM, FORM]), OPTIONS);
      expect(
        await send(createForm({ ...FORM_INPUT, id: THIRD_FORM }), OPTIONS)
      ).toEqual(Result.succeed([second, first, third]));
    });

    it.each([
      { formIds: [FORM, SECOND_FORM], name: "a missing form" },
      {
        formIds: [FORM, SECOND_FORM, THIRD_FORM, PAGE],
        name: "an unknown form",
      },
      { formIds: [FORM, SECOND_FORM, PAGE], name: "a replaced form" },
      { formIds: [FORM, SECOND_FORM, SECOND_FORM], name: "a repeated form" },
    ])(
      "rejects an order with $name and leaves the stored order alone",
      async ({ formIds }) => {
        expect(await send(reorderForms(formIds), OPTIONS)).toEqual(
          failure("stale-form")
        );
        expect(persisted.notionForms).toEqual([first, second, third]);
        expect(chromeStub.storage.local.set).not.toHaveBeenCalled();
      }
    );

    it("rejects an order sent before a deletion that ran first", async () => {
      const [deleted, reordered] = await Promise.all([
        send({
          action: "notionMutateForm",
          mutation: { formId: THIRD_FORM, operation: "delete", revision: 1 },
        }),
        send(reorderForms([THIRD_FORM, SECOND_FORM, FORM]), OPTIONS),
      ]);
      expect(deleted).toEqual(Result.succeed([first, second]));
      expect(reordered).toEqual(failure("stale-form"));
      expect(persisted.notionForms).toEqual([first, second]);
    });

    it("rejects a malformed order before using storage", async () => {
      expect(
        await send(reorderForms(["not-a-form-id"]), OPTIONS, false)
      ).toEqual(failure("invalid-request"));
      expect(chromeStub.storage.local.get).not.toHaveBeenCalled();
    });
  });

  it("preserves malformed stored forms when an operation tries to write", async () => {
    persisted.notionApiToken = TOKEN;
    const corrupt = [STORED_FORM, { id: SECOND_FORM }];
    persisted.notionForms = corrupt;
    expect(await send(createForm({ ...FORM_INPUT, id: SECOND_FORM }))).toEqual(
      failure("storage")
    );
    expect(await send(CREATE_PAGE)).toEqual(failure("storage"));
    expect(persisted.notionForms).toEqual(corrupt);
    expect(chromeStub.storage.local.set).not.toHaveBeenCalled();
    expect(network).not.toHaveBeenCalled();
  });

  it("continues with the latest stored data after a write error", async () => {
    chromeStub.storage.local.set.mockImplementationOnce(
      (_, callback: () => void) => {
        chromeStub.runtime.lastError = {
          message: "internal write failure detail",
        };
        callback();
        chromeStub.runtime.lastError = null;
      }
    );
    const [failed, successful] = await Promise.all([
      send(createForm({ ...FORM_INPUT, id: SECOND_FORM })),
      send(createForm(FORM_INPUT), OPTIONS),
    ]);
    expect(failed).toEqual(failure("storage"));
    expect(successful).toEqual(Result.succeed([STORED_FORM]));
    expect(persisted.notionForms).toEqual([STORED_FORM]);
  });
});

describe("Notion page content", () => {
  const CHILDREN_URL = `https://api.notion.com/v1/blocks/${PAGE}/children`;
  const blocks = (count: number) =>
    Array.from({ length: count }, (_, index) =>
      paragraph(text(`block ${index}`))
    );

  async function prepareCreate() {
    persisted.notionApiToken = TOKEN;
    persisted.notionForms = [STORED_FORM];
    const connectionId = await resolveConnectionId();
    network.mockClear();
    return { ...CREATE_PAGE, connectionId };
  }

  function createdPage() {
    network
      .mockResolvedValueOnce(notionTitleSource())
      .mockResolvedValueOnce(
        Response.json({ id: PAGE, object: "page", url: PAGE_URL })
      );
  }

  function appended() {
    return Response.json({ object: "list", results: [] });
  }

  function requestLines() {
    return network.mock.calls.map(
      ([url, init]) => `${init?.method ?? "GET"} ${url}`
    );
  }

  it.each([undefined, []])(
    "sends no append request and adds no content result when blocks is %j",
    async (value) => {
      const request = await prepareCreate();
      createdPage();

      const result = await send({ ...request, blocks: value });

      expect(result).toEqual(Result.succeed({ pageId: PAGE, url: PAGE_URL }));
      expect(result).not.toHaveProperty("value.content");
      expect(requestLines()).toEqual([
        `GET https://api.notion.com/v1/data_sources/${SOURCE}`,
        "POST https://api.notion.com/v1/pages",
      ]);
    }
  );

  it("creates the page without children and then appends 250 blocks to it as 100, 100 and 50", async () => {
    const request = await prepareCreate();
    createdPage();
    network.mockImplementation(() => Promise.resolve(appended()));
    const content = blocks(250);

    expect(await send({ ...request, blocks: content })).toEqual(
      Result.succeed({
        content: { saved: 250, total: 250 },
        pageId: PAGE,
        url: PAGE_URL,
      })
    );

    expect(requestLines()).toEqual([
      `GET https://api.notion.com/v1/data_sources/${SOURCE}`,
      "POST https://api.notion.com/v1/pages",
      ...Array.from({ length: 3 }, () => `PATCH ${CHILDREN_URL}`),
    ]);
    expect(
      JSON.parse(String(network.mock.calls[1]?.[1]?.body))
    ).not.toHaveProperty("children");
    const sizes = network.mock.calls
      .slice(2)
      .map(([, init]) => JSON.parse(String(init?.body)).children.length);
    expect(sizes).toEqual([100, 100, 50]);
  });

  it("appends the blocks a form adds, a bookmark and a divider included, in the given order", async () => {
    const request = await prepareCreate();
    createdPage();
    network.mockResolvedValueOnce(appended());
    const content = [
      { divider: {}, type: "divider" },
      paragraph(text("本文")),
      { bookmark: { url: "http://example.com/a?b=1" }, type: "bookmark" },
    ];

    expect(await send({ ...request, blocks: content })).toEqual(
      Result.succeed({
        content: { saved: 3, total: 3 },
        pageId: PAGE,
        url: PAGE_URL,
      })
    );
    expect(JSON.parse(String(network.mock.calls[2]?.[1]?.body))).toEqual({
      children: content,
    });
  });

  it("keeps the created page as a success and stops when an append is refused", async () => {
    const request = await prepareCreate();
    createdPage();
    network.mockResolvedValueOnce(appended()).mockResolvedValueOnce(
      Response.json(
        {
          code: "restricted_resource",
          message: "x",
          object: "error",
          status: 403,
        },
        { status: 403 }
      )
    );

    const result = await send({ ...request, blocks: blocks(250) });

    expect(result).toMatchObject({
      type: "Success",
      value: {
        content: {
          error: { kind: "forbidden", status: 403 },
          saved: 100,
          total: 250,
        },
        pageId: PAGE,
        url: PAGE_URL,
      },
    });
    expect(requestLines()).toHaveLength(4);
    expect(persisted.notionLastFormId).toBe(FORM);
  });

  describe("site form memory with content", () => {
    const SITE_URL = "https://shop.example.test/item/1";

    it("records the site once the content was appended", async () => {
      const request = await prepareCreate();
      createdPage();
      network.mockResolvedValueOnce(appended());

      await send({ ...request, blocks: blocks(2), sourceUrl: SITE_URL });

      expect(persisted.notionSiteForms).toEqual([
        { formId: FORM, host: "shop.example.test", usedAt: expect.any(Number) },
      ]);
    });

    it.each([
      {
        failAppend: () =>
          network.mockResolvedValueOnce(
            Response.json(
              {
                code: "validation_error",
                message: "x",
                object: "error",
                status: 400,
              },
              { status: 400 }
            )
          ),
        name: "is rejected",
      },
      {
        failAppend: () => network.mockRejectedValueOnce(new Error("offline")),
        name: "has an unknown outcome",
      },
    ])(
      "does not record the site when appending the content $name",
      async ({ failAppend }) => {
        const request = await prepareCreate();
        createdPage();
        failAppend();

        const result = await send({
          ...request,
          blocks: blocks(2),
          sourceUrl: SITE_URL,
        });

        expect(result).toMatchObject({
          type: "Success",
          value: { content: { error: expect.anything() } },
        });
        expect(persisted.notionLastFormId).toBe(FORM);
        expect(persisted.notionSiteForms).toBeUndefined();
      }
    );
  });

  it("does not append content when the page was not created", async () => {
    const request = await prepareCreate();
    network.mockResolvedValueOnce(notionTitleSource()).mockResolvedValueOnce(
      Response.json(
        {
          code: "validation_error",
          message: "x",
          object: "error",
          status: 400,
        },
        { status: 400 }
      )
    );

    expect(await send({ ...request, blocks: blocks(3) })).toMatchObject({
      error: { kind: "validation" },
      type: "Failure",
    });
    expect(requestLines()).toEqual([
      `GET https://api.notion.com/v1/data_sources/${SOURCE}`,
      "POST https://api.notion.com/v1/pages",
    ]);
    expect(persisted.notionLastFormId).toBeUndefined();
  });

  const nested = (depth: number): unknown => ({
    bulleted_list_item: {
      ...(depth > 0 && { children: [nested(depth - 1)] }),
      rich_text: [text("item")],
    },
    type: "bulleted_list_item",
  });

  it.each([
    {
      invalid: [
        {
          image: {
            external: { url: "http://cdn.example.com/a.png" },
            type: "external",
          },
          type: "image",
        },
      ],
      name: "an http image URL",
    },
    {
      invalid: [{ bookmark: { url: "javascript:alert(1)" }, type: "bookmark" }],
      name: "a bookmark that is not a web URL",
    },
    { invalid: [nested(3)], name: "three levels of nested children" },
    {
      invalid: [{ ...paragraph(text("x")), unexpected: true }],
      name: "an unknown key",
    },
  ])(
    "rejects $name at the entrance without sending anything to Notion",
    async ({ invalid }) => {
      const request = await prepareCreate();

      expect(await send({ ...request, blocks: invalid }, POPUP, false)).toEqual(
        failure("invalid-request")
      );
      expect(network).not.toHaveBeenCalled();
    }
  );
});

describe("Notion popup runtime transport", () => {
  it("accepts a validated result from the registered listener", async () => {
    persisted.notionApiToken = TOKEN;
    network.mockResolvedValueOnce(
      Response.json({ id: SOURCE, object: "user", type: "bot" })
    );
    chromeStub.runtime.sendMessage.mockImplementation((request, callback) => {
      listeners[0](request, POPUP, callback);
    });
    expect(
      await sendNotionRequest(createPopupTabs(true), TEST_CONNECTION)
    ).toEqual(Result.succeed({ botId: SOURCE }));
  });

  it("keeps a validated confirmed API failure", async () => {
    chromeStub.runtime.sendMessage.mockImplementation((_, callback) => {
      callback(Result.fail({ kind: "validation", propertyId: "title" }));
    });
    expect(
      await sendNotionRequest(createPopupTabs(true), {
        ...CREATE_PAGE,
        values: [],
      })
    ).toEqual(Result.fail({ kind: "validation", propertyId: "title" }));
  });

  it("keeps a validated list of existing pages and a failed lookup marked as such", async () => {
    const found = {
      existing: [{ pageId: PAGE, title: "Saved article", url: PAGE_URL }],
      more: false,
    };
    chromeStub.runtime.sendMessage.mockImplementationOnce((_, callback) =>
      callback(Result.succeed(found))
    );
    expect(
      await sendNotionRequest(createPopupTabs(true), {
        ...CREATE_PAGE,
        values: [],
      })
    ).toEqual(Result.succeed(found));

    const lookupFailure = { kind: "network", step: "existing-pages" };
    chromeStub.runtime.sendMessage.mockImplementationOnce((_, callback) =>
      callback(Result.fail(lookupFailure))
    );
    expect(
      await sendNotionRequest(createPopupTabs(true), {
        ...CREATE_PAGE,
        values: [],
      })
    ).toEqual(Result.fail(lookupFailure));
  });

  it.each([
    { payload: { ok: true } },
    { payload: Result.succeed({ pageId: PAGE, url: "http://example.test/" }) },
    { payload: Result.succeed({ existing: [], more: false }) },
    { payload: Result.fail({ kind: "incorrect" }) },
  ])(
    "maps malformed creation results to unknown outcome without retrying",
    async ({ payload }) => {
      chromeStub.runtime.sendMessage.mockImplementation((_, callback) =>
        callback(payload)
      );
      expect(
        await sendNotionRequest(createPopupTabs(true), {
          ...CREATE_PAGE,
          values: [],
        })
      ).toEqual(failure("unknown-outcome"));
      expect(chromeStub.runtime.sendMessage).toHaveBeenCalledTimes(1);
    }
  );

  it("maps runtime disconnects to unknown outcome for writes and network errors for reads", async () => {
    chromeStub.runtime.sendMessage.mockImplementation((_, callback) => {
      chromeStub.runtime.lastError = { message: "internal transport detail" };
      callback();
      chromeStub.runtime.lastError = null;
    });
    const runtime = createPopupTabs(true);
    expect(
      await sendNotionRequest(runtime, { ...CREATE_PAGE, values: [] })
    ).toEqual(failure("unknown-outcome"));
    expect(await sendNotionRequest(runtime, TEST_CONNECTION)).toEqual(
      failure("network")
    );
    expect(chromeStub.runtime.sendMessage).toHaveBeenCalledTimes(2);
  });
});

describe("Notion page overwrite runtime", () => {
  const EXISTING_URL = "https://www.notion.so/existing-page";
  const OTHER_PAGE = "00000000-0000-4000-8000-000000000009";
  const CONTENT_SCRIPT = {
    id: EXTENSION_ID,
    tab: { id: 7 },
    url: "https://example.test/article",
  };
  const FIXED_STATUS = {
    propertyId: "status",
    type: "status",
    value: "open",
  } as const;
  const OVERWRITE_STORED_FORM: NotionForm = {
    ...STORED_FORM,
    defaults: [FIXED_STATUS],
    detectExistingPages: true,
    urlPropertyId: "url",
  };
  const requestLines = () =>
    network.mock.calls.map(([url, init]) => `${init?.method ?? "GET"} ${url}`);

  function urlColumnSource() {
    return Response.json({
      id: SOURCE,
      in_trash: false,
      object: "data_source",
      parent: { database_id: DATABASE, type: "database_id" },
      properties: {
        Status: {
          id: "status",
          name: "Status",
          status: { options: [{ id: "open", name: "Open" }] },
          type: "status",
        },
        Title: { id: "title", name: "Title", title: {}, type: "title" },
        URL: { id: "url", name: "URL", type: "url", url: {} },
      },
    });
  }

  function foundPage(id: string) {
    return Response.json({
      has_more: false,
      object: "list",
      results: [
        {
          id,
          object: "page",
          properties: {
            Title: {
              id: "title",
              title: [{ plain_text: "Saved article" }],
              type: "title",
            },
            URL: { id: "url", type: "url", url: CREATE_PAGE.url },
          },
          url: EXISTING_URL,
        },
      ],
    });
  }

  async function prepare() {
    persisted.notionApiToken = TOKEN;
    persisted.notionForms = [OVERWRITE_STORED_FORM];
    const connectionId = await resolveConnectionId();
    network.mockClear();
    return {
      ...CREATE_PAGE,
      action: "notionOverwritePage",
      connectionId,
      pageId: PAGE,
      sourceUrl: CREATE_PAGE.url,
      values: [FIXED_STATUS],
    };
  }

  it("updates the chosen page only after re-detecting it, then records the form and the site", async () => {
    const request = await prepare();
    network
      .mockResolvedValueOnce(urlColumnSource())
      .mockResolvedValueOnce(foundPage(PAGE))
      .mockResolvedValueOnce(
        Response.json({
          id: PAGE,
          object: "page",
          parent: { data_source_id: SOURCE, type: "data_source_id" },
          url: PAGE_URL,
        })
      );
    expect(await send(request)).toEqual(
      Result.succeed({ pageId: PAGE, url: PAGE_URL })
    );
    expect(requestLines()).toEqual([
      `GET https://api.notion.com/v1/data_sources/${SOURCE}`,
      `POST https://api.notion.com/v1/data_sources/${SOURCE}/query`,
      `PATCH https://api.notion.com/v1/pages/${PAGE}`,
    ]);
    const body = network.mock.calls[2]?.[1]?.body;
    expect(JSON.parse(String(body))).toEqual({
      properties: {
        title: { title: [{ text: { content: "An article" }, type: "text" }] },
        url: { url: CREATE_PAGE.url },
      },
    });
    expect(persisted.notionLastFormId).toBe(FORM);
    expect(persisted.notionSiteForms).toEqual([
      expect.objectContaining({ formId: FORM, host: "example.test" }),
    ]);
  });

  it.each([
    { found: OTHER_PAGE, label: "another page" },
    { found: undefined, label: "no page" },
  ])(
    "returns page-not-found without a PATCH or a record when re-detection finds $label",
    async ({ found }) => {
      const request = await prepare();
      network
        .mockResolvedValueOnce(urlColumnSource())
        .mockResolvedValueOnce(
          found
            ? foundPage(found)
            : Response.json({ has_more: false, object: "list", results: [] })
        );
      expect(await send(request)).toEqual(failure("page-not-found"));
      expect(requestLines()).toHaveLength(2);
      expect(persisted.notionLastFormId).toBeUndefined();
      expect(persisted.notionSiteForms).toBeUndefined();
    }
  );

  it.each([
    { kind: "update-forbidden", status: 403 },
    { kind: "page-not-found", status: 404 },
    { kind: "conflict", status: 409 },
    { kind: "rate-limited", status: 429 },
  ])(
    "returns $kind for a $status from the PATCH and records nothing",
    async ({ kind, status }) => {
      const request = await prepare();
      network
        .mockResolvedValueOnce(urlColumnSource())
        .mockResolvedValueOnce(foundPage(PAGE))
        .mockResolvedValueOnce(
          Response.json(
            { code: "error", message: "failed", object: "error", status },
            { status }
          )
        );
      expect(await send(request)).toMatchObject({
        error: { kind, status },
        type: "Failure",
      });
      expect(persisted.notionLastFormId).toBeUndefined();
      expect(persisted.notionSiteForms).toBeUndefined();
    }
  );

  it("returns an unknown outcome when the PATCH never gets an answer, and does not repeat it", async () => {
    const request = await prepare();
    network
      .mockResolvedValueOnce(urlColumnSource())
      .mockResolvedValueOnce(foundPage(PAGE))
      .mockRejectedValueOnce(new TypeError("Connection dropped"));
    expect(await send(request)).toEqual(failure("unknown-outcome"));
    expect(requestLines()).toHaveLength(3);
    expect(persisted.notionLastFormId).toBeUndefined();
  });

  it("refuses a stale form revision and a changed connection before any request", async () => {
    const request = await prepare();
    expect(await send({ ...request, revision: 2 })).toEqual(
      failure("stale-form")
    );
    network.mockResolvedValueOnce(
      Response.json({
        data_sources: [{ id: SOURCE, name: "Renamed" }],
        id: DATABASE,
        object: "database",
        title: [{ plain_text: "Renamed" }],
      })
    );
    expect(await send({ ...request, connectionId: "f".repeat(64) })).toEqual(
      failure("stale-connection")
    );
    expect(requestLines().some((line) => line.startsWith("PATCH"))).toBe(false);
  });

  it.each([
    { label: "a content script", sender: CONTENT_SCRIPT },
    {
      label: "another extension",
      sender: { id: "different-extension", url: POPUP.url },
    },
    { label: "a web page without an extension ID", sender: { url: POPUP.url } },
  ])(
    "denies a request from $label before using storage or fetch",
    async ({ sender }) => {
      expect(
        await send(
          {
            action: "notionOverwritePage",
            connectionId: "0".repeat(64),
            formId: FORM,
            pageId: PAGE,
            revision: 1,
            title: "An article",
            url: "https://example.test/article",
            values: [],
          },
          sender,
          false
        )
      ).toEqual(failure("forbidden"));
      expect(chromeStub.storage.local.get).not.toHaveBeenCalled();
      expect(chromeStub.storage.local.set).not.toHaveBeenCalled();
      expect(network).not.toHaveBeenCalled();
    }
  );

  it.each(
    NotionRequestSchema.options.map(({ entries }) => entries.action.literal)
  )("denies a content script for %s", async (action) => {
    expect(await send({ action }, CONTENT_SCRIPT, false)).toEqual(
      failure("forbidden")
    );
    expect(chromeStub.storage.local.get).not.toHaveBeenCalled();
    expect(network).not.toHaveBeenCalled();
  });

  it.each([
    { extra: { extra: true }, label: "an unknown key" },
    { extra: { blocks: [paragraph(text("body"))] }, label: "body blocks" },
    { extra: { allowDuplicate: true }, label: "allowDuplicate" },
    { extra: { erase_content: true }, label: "erase_content" },
    { extra: { pageId: "page" }, label: "a non-UUID pageId" },
  ])(
    "rejects a payload with $label before using storage or fetch",
    async ({ extra }) => {
      expect(
        await send(
          {
            action: "notionOverwritePage",
            connectionId: "0".repeat(64),
            formId: FORM,
            pageId: PAGE,
            revision: 1,
            title: "An article",
            url: "https://example.test/article",
            values: [],
            ...extra,
          },
          POPUP,
          false
        )
      ).toEqual(failure("invalid-request"));
      expect(chromeStub.storage.local.get).not.toHaveBeenCalled();
      expect(network).not.toHaveBeenCalled();
    }
  );

  it("treats an unversioned overwrite as a stale form", async () => {
    expect(
      await send(
        {
          action: "notionOverwritePage",
          connectionId: "0".repeat(64),
          formId: FORM,
          pageId: PAGE,
          revision: 1,
          title: "An article",
          url: "https://example.test/article",
          values: [],
        },
        POPUP,
        false,
        false
      )
    ).toEqual(failure("stale-form"));
    expect(network).not.toHaveBeenCalled();
  });

  describe("popup transport", () => {
    const overwrite = {
      connectionId: "0".repeat(64),
      formId: FORM,
      pageId: PAGE,
      revision: 1,
      title: "An article",
      url: "https://example.test/article",
      values: [],
    };

    it("accepts a validated page and keeps a validated failure", async () => {
      chromeStub.runtime.sendMessage.mockImplementationOnce((_, callback) =>
        callback(Result.succeed({ pageId: PAGE, url: PAGE_URL }))
      );
      expect(
        await sendNotionRequest(createPopupTabs(true), {
          ...overwrite,
          action: "notionOverwritePage",
        })
      ).toEqual(Result.succeed({ pageId: PAGE, url: PAGE_URL }));
      chromeStub.runtime.sendMessage.mockImplementationOnce((_, callback) =>
        callback(Result.fail({ kind: "update-forbidden", status: 403 }))
      );
      expect(
        await sendNotionRequest(createPopupTabs(true), {
          ...overwrite,
          action: "notionOverwritePage",
        })
      ).toEqual(Result.fail({ kind: "update-forbidden", status: 403 }));
    });

    it.each([
      { payload: { ok: true } },
      { payload: Result.succeed({ existing: [], more: false }) },
      { payload: Result.fail({ kind: "incorrect" }) },
    ])(
      "maps a malformed result to an unknown outcome without retrying",
      async ({ payload }) => {
        chromeStub.runtime.sendMessage.mockImplementation((_, callback) =>
          callback(payload)
        );
        expect(
          await sendNotionRequest(createPopupTabs(true), {
            ...overwrite,
            action: "notionOverwritePage",
          })
        ).toEqual(failure("unknown-outcome"));
        expect(chromeStub.runtime.sendMessage).toHaveBeenCalledTimes(1);
      }
    );

    it("maps a runtime disconnect to an unknown outcome", async () => {
      chromeStub.runtime.sendMessage.mockImplementation((_, callback) => {
        chromeStub.runtime.lastError = { message: "transport detail" };
        callback();
        chromeStub.runtime.lastError = null;
      });
      expect(
        await sendNotionRequest(createPopupTabs(true), {
          ...overwrite,
          action: "notionOverwritePage",
        })
      ).toEqual(failure("unknown-outcome"));
    });
  });
});
