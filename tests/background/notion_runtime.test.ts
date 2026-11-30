import { Result } from "@praha/byethrow";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { registerRuntimeMessageHandlers } from "@/background/runtime";
import { sendNotionRequest } from "@/popup/panes/notion/notionRuntime";
import { createPopupTabs } from "@/popup/runtime_tabs";
import type { NotionForm, NotionFormInput } from "@/schemas/notion";
import { type ChromeStub, createChromeStub } from "../helpers/chromeStub";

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
  destinationLabel: "Saved articles",
  id: FORM,
  name: "Articles",
};
const STORED_FORM: NotionForm = { ...FORM_INPUT, revision: 1 };

const TEST_CONNECTION = { action: "notionTestConnection" } as const;
const CREATE_PAGE = {
  action: "notionCreatePage",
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
  registerRuntimeMessageHandlers();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function send(
  request: unknown,
  sender: Record<string, unknown> = POPUP,
  expectOpen = true
) {
  const [listener] = listeners;
  let returnValue: unknown;
  const response = new Promise<unknown>((resolve) => {
    returnValue = listener(request, sender, resolve);
  });
  expect(returnValue).toBe(expectOpen);
  return response;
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
      .mockResolvedValueOnce(
        Response.json({
          data_sources: [{ id: SOURCE, name: "" }],
          id: DATABASE,
          object: "database",
          parent: { type: "workspace" },
          title: [{ plain_text: "Saved articles" }],
        })
      )
      .mockResolvedValueOnce(Response.json(source));

    expect(await send({ action: "notionListDatabases" })).toEqual(
      Result.succeed([
        {
          databaseId: DATABASE,
          dataSourceId: SOURCE,
          identifiable: true,
          label: "Saved articles",
          sourceName: "Saved articles",
        },
      ])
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

  it("uses the stored destination and revision when creating a page", async () => {
    persisted.notionApiToken = TOKEN;
    persisted.notionForms = [STORED_FORM];
    network
      .mockResolvedValueOnce(
        Response.json({
          id: SOURCE,
          in_trash: false,
          object: "data_source",
          parent: { database_id: DATABASE, type: "database_id" },
          properties: {
            Title: { id: "title", name: "Title", title: {}, type: "title" },
          },
        })
      )
      .mockResolvedValueOnce(
        Response.json({ id: PAGE, object: "page", url: PAGE_URL })
      );

    expect(await send({ ...CREATE_PAGE, revision: 2 })).toEqual(
      failure("stale-form")
    );
    expect(network).not.toHaveBeenCalled();

    expect(await send(CREATE_PAGE)).toEqual(
      Result.succeed({ pageId: PAGE, url: PAGE_URL })
    );
    const [[schemaUrl], [pageUrl]] = network.mock.calls;
    expect(schemaUrl).toBe(`https://api.notion.com/v1/data_sources/${SOURCE}`);
    expect(pageUrl).toBe("https://api.notion.com/v1/pages");
  });

  it("keeps both additions when the popup and options write concurrently", async () => {
    const second = { ...FORM_INPUT, id: SECOND_FORM, name: "Second form" };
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

  it("rejects duplicate creation and an update competing for the same revision", async () => {
    persisted.notionForms = [STORED_FORM];
    expect(await send(createForm(FORM_INPUT))).toEqual(failure("conflict"));

    const changed = { ...STORED_FORM, name: "First edit" };
    const [firstResult, secondResult] = await Promise.all([
      send(updateForm(changed)),
      send(updateForm({ ...STORED_FORM, name: "Second edit" }), OPTIONS),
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

  it.each([
    { payload: { ok: true } },
    { payload: Result.succeed({ pageId: PAGE, url: "http://example.test/" }) },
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
