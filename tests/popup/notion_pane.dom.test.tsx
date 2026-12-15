import { Result } from "@praha/byethrow";
import { act } from "react";
import { safeParse } from "valibot";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DESTINATION_QUERY_DEBOUNCE_MS } from "@/popup/panes/notion/useDestinationQuerySearch";
import type { PopupRuntime } from "@/popup/runtime";
import {
  NOTION_DESTINATION_QUERY_MAX_LENGTH,
  NOTION_PROTOCOL_VERSION,
  type NotionDatabaseOption,
  type NotionDatabaseSchema,
  type NotionForm,
  NotionRequestSchema,
} from "@/schemas/notion";
import { flush } from "../helpers/async";
import { inputValue, selectBaseUiOption } from "../helpers/forms";

import {
  CHOOSE_ARTICLES,
  chooseFieldFromMenu,
  chooseMenuItem,
  click,
  clickSave,
  DATABASE,
  deferred,
  dom,
  EDIT_ARTICLES,
  edit,
  editorRuntime,
  FORM,
  FORM_B,
  getButton,
  getInput,
  INITIAL_TAB,
  MISSING_DESTINATION_HINT,
  menuItems,
  openRow,
  PAGE,
  pageCreates,
  RETURN_TO_TOKEN_SETTINGS,
  realSetTimeout,
  registerNotionPaneFixture,
  render,
  renderFormEditor,
  renderOptions,
  SECOND_FORM,
  SOURCE_A,
  SOURCE_B,
  SOURCE_C,
  STALE_DEFAULTS,
  schema,
  searchResult,
  testRuntime,
} from "./notion_pane_fixture";

registerNotionPaneFixture();

describe("Notion form editor", () => {
  it("opens candidates directly without resolving destinations of saved forms", async () => {
    const resolveDestinations = vi.fn(() => []);
    const { runtime } = testRuntime({
      forms: [FORM, SECOND_FORM],
      resolveDestinations,
    });
    await renderOptions(runtime, true);
    expect(
      dom.window.document.querySelector('[role="combobox"]')
    ).not.toBeNull();
    expect(resolveDestinations).not.toHaveBeenCalled();
  });

  it("lets a new form find a database shared after opening the candidate list", async () => {
    const refreshed = deferred<ReturnType<typeof searchResult>>();
    const { runtime } = testRuntime({
      forms: [],
      respond: (request) =>
        request.action === "notionListDatabases" && request.refresh
          ? refreshed.promise
          : searchResult([]),
    });
    await renderOptions(runtime, true);
    expect(dom.window.document.body.textContent).toContain(
      "右上の「•••」から連携を追加"
    );

    const refresh = getButton("再取得");
    refresh.focus();
    await click("再取得");
    expect(dom.window.document.activeElement).toBe(getInput("保存先を検索"));
    expect(refresh.disabled).toBe(true);

    await act(async () => {
      refreshed.complete(
        searchResult([
          { databaseId: DATABASE, dataSourceId: SOURCE_A, label: "記事一覧" },
        ])
      );
      await flush(dom.window);
    });

    expect(
      dom.window.document.querySelector('[role="option"]')?.textContent
    ).toBe("記事一覧");
  });

  it("looks up only the saved destination until a replacement is requested", async () => {
    const resolveDestinations = vi.fn((pairs) =>
      pairs.map((pair: NotionDatabaseOption) => ({
        ...pair,
        label: "記事一覧",
      }))
    );
    const { requests, runtime } = testRuntime({
      resolveDestinations,
      respond: (request) =>
        request.action === "notionListDatabases"
          ? searchResult([])
          : Result.succeed(schema()),
    });
    await renderOptions(runtime);
    await click(EDIT_ARTICLES);
    expect(getButton("フォームを保存").disabled).toBe(false);
    expect(resolveDestinations).toHaveBeenCalledExactlyOnceWith([
      { databaseId: DATABASE, dataSourceId: SOURCE_A },
    ]);
    expect(requests).toHaveBeenCalledExactlyOnceWith({
      action: "notionGetDatabaseSchema",
      allowStale: true,
      databaseId: DATABASE,
      dataSourceId: SOURCE_A,
      version: NOTION_PROTOCOL_VERSION,
    });
    await click("保存先を変更");
    expect(requests).toHaveBeenCalledWith({
      action: "notionListDatabases",
      allowStale: true,
      preview: true,
      version: NOTION_PROTOCOL_VERSION,
    });
    await click("操作を取り消す");
    expect(dom.window.document.activeElement).toBe(getButton("保存先を変更"));
  });

  describe("while Notion cannot be reached", () => {
    const NOW = new Date(2026, 11, 2, 15, 30);
    const pageText = () => dom.window.document.body.textContent ?? "";

    beforeEach(() => {
      vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it("stays editable on the last answers, shows when they were fetched and asks Notion again on request", async () => {
      let stale: NotionDatabaseSchema["stale"] = {
        error: { kind: "rate-limited", status: 429 },
        fetchedAt: new Date(2026, 11, 2, 14, 50).toISOString(),
      };
      const { requests, runtime } = testRuntime({
        resolveDestinations: (pairs) =>
          pairs.map((pair) => ({
            ...pair,
            label: "記事一覧",
            ...(stale && { fetchedAt: stale.fetchedAt }),
          })),
        respond: () => Result.succeed({ ...schema(), ...(stale && { stale }) }),
      });
      await renderOptions(runtime);
      expect(pageText()).toContain("14:50 に取得した情報を表示しています。");
      await click(EDIT_ARTICLES);
      expect(pageText()).toContain(
        "Notion の利用上限に達しました。時間をおいてお試しください。"
      );
      expect(pageText()).toContain("14:50 に取得した情報を表示しています。");
      expect(getButton("フォームを保存").disabled).toBe(false);

      stale = undefined;
      await click("再取得");
      expect(requests).toHaveBeenLastCalledWith({
        action: "notionGetDatabaseSchema",
        allowStale: true,
        databaseId: DATABASE,
        dataSourceId: SOURCE_A,
        refresh: true,
        version: NOTION_PROTOCOL_VERSION,
      });
      expect(pageText()).not.toContain("に取得した情報を表示しています。");
      expect(pageText()).not.toContain("Notion の利用上限に達しました。");
    });

    it("names the day when the last answers are from another day", async () => {
      const { runtime } = testRuntime({
        respond: () =>
          Result.succeed({
            ...schema(),
            stale: {
              error: { kind: "network" },
              fetchedAt: new Date(2026, 11, 1, 16, 5).toISOString(),
            },
          }),
      });
      await renderFormEditor(runtime, FORM);
      expect(pageText()).toContain(
        "12/1 16:05 に取得した情報を表示しています。"
      );
    });
  });

  it("keeps detection and mappings on a save failure and asks to reload a conflicting revision", async () => {
    const form: NotionForm = {
      ...FORM,
      defaultUrl: undefined,
      urlPropertyId: "source",
    };
    const replies = [{ kind: "storage" }, { kind: "stale-form" }];
    const { requests, runtime } = testRuntime({
      respond: (request) =>
        request.action === "notionGetDatabaseSchema"
          ? Result.succeed(
              schema(SOURCE_A, [{ id: "source", name: "Source", type: "url" }])
            )
          : Result.fail(replies.shift()),
    });
    await renderFormEditor(runtime, form);
    const detection =
      dom.window.document.querySelector<HTMLElement>('[role="switch"]');
    expect(detection?.getAttribute("aria-checked")).toBe("false");
    await act(async () => {
      detection?.click();
      await flush(dom.window);
    });
    await openRow("Title");
    await edit("取得できない場合のタイトル", "編集中のタイトル");
    await click("フォームを保存");
    expect(
      dom.window.document.querySelector('[role="alert"]')?.textContent
    ).toContain("フォームを保存できませんでした。もう一度お試しください。");
    expect(detection?.getAttribute("aria-checked")).toBe("true");
    expect(getInput("取得できない場合のタイトル").value).toBe(
      "編集中のタイトル"
    );

    await click("フォームを保存");
    expect(requests).toHaveBeenLastCalledWith({
      action: "notionMutateForm",
      mutation: {
        form: expect.objectContaining({
          clipAction: "bookmark",
          detectExistingPages: true,
          id: form.id,
          revision: form.revision,
          urlPropertyId: "source",
        }),
        operation: "update",
      },
      version: NOTION_PROTOCOL_VERSION,
    });
    expect(pageCreates(requests)).toHaveLength(0);
    expect(
      dom.window.document.querySelector('[role="alert"]')?.textContent
    ).toContain("フォームが変更されました。");
    expect(getButton("フォームを再読み込み").disabled).toBe(false);
    expect(getButton("フォームを保存").disabled).toBe(true);
    expect(getInput("取得できない場合のタイトル").value).toBe(
      "編集中のタイトル"
    );
  });

  it("searches live titles and supplemental names as displayed", async () => {
    const { runtime } = testRuntime({
      respond: (request) =>
        request.action === "notionListDatabases"
          ? searchResult([
              {
                databaseId: DATABASE,
                dataSourceId: SOURCE_A,
                label: "Web Clips",
              },
              {
                databaseId: FORM_B,
                dataSourceId: SOURCE_B,
                label: "Reading Room (20261130)",
                parentLabel: "Library",
                sourceName: "Book Notes",
              },
            ])
          : Result.succeed(schema()),
    });
    await renderFormEditor(runtime, FORM);
    await click("保存先を変更");
    const options = () => [
      ...dom.window.document.querySelectorAll('[role="option"]'),
    ];
    expect(options().map((option) => option.textContent)).toEqual([
      "Web Clips",
      "Reading Room (20261130)Book Notes · Library",
    ]);
    await edit("保存先を検索", "web clips");
    expect(options().map((option) => option.textContent)).toEqual([
      "Web Clips",
    ]);
    await edit("保存先を検索", "20261130");
    expect(options()[0]?.textContent).toContain("Reading Room (20261130)");
    await edit("保存先を検索", "Book Notes");
    expect(options()).toHaveLength(1);
    expect(options()[0]?.getAttribute("aria-disabled")).not.toBe("true");
  });

  it("shows same-titled databases when source names distinguish them", async () => {
    const { runtime } = testRuntime({
      respond: (request) => {
        if (request.action !== "notionListDatabases") {
          return Result.succeed(schema());
        }
        return searchResult([
          {
            databaseId: DATABASE,
            dataSourceId: SOURCE_A,
            label: "Web Clips",
            sourceName: "Articles",
          },
          {
            databaseId: FORM_B,
            dataSourceId: SOURCE_B,
            label: "Web Clips",
            sourceName: "Videos",
          },
          {
            databaseId: DATABASE,
            dataSourceId: "00000000-0000-4000-8000-000000001234",
            label: "Web Clips",
            parentLabel: "Library",
            sourceName: "Notes",
          },
        ]);
      },
    });

    await renderFormEditor(runtime, FORM);
    await click("保存先を変更");
    const options = () => [
      ...dom.window.document.querySelectorAll('[role="option"]'),
    ];
    expect(options()).toHaveLength(3);
    expect(options().map((option) => option.textContent)).toEqual([
      "Web ClipsArticles",
      "Web ClipsVideos",
      "Web ClipsNotes · Library",
    ]);

    await edit("保存先を検索", "videos");
    expect(options()).toHaveLength(1);
    expect(options()[0]?.textContent).toBe("Web ClipsVideos");
  });

  it("keeps a live title ending in digits for both forms with the same destination", async () => {
    const dataSourceId = "00000000-0000-4000-8000-000020261130";
    const label = "Web Clips (20261130)";
    const form = { ...FORM, dataSourceId };
    const other = { ...form, id: FORM_B };
    const { runtime } = testRuntime({
      forms: [form, other],
      resolveDestinations: () => [
        { databaseId: DATABASE, dataSourceId, label },
      ],
    });
    await render(runtime);
    expect(
      [...dom.window.document.querySelectorAll(".notion-form-row")].map(
        (row) => row.textContent
      )
    ).toEqual([expect.stringContaining(label), expect.stringContaining(label)]);
  });

  it("retains the selected parent title when search no longer includes the destination", async () => {
    const dataSourceId = "00000000-0000-4000-8000-000000001234";
    const destination = {
      databaseId: DATABASE,
      dataSourceId,
      label: "Saved articles",
      parentLabel: "Library",
      sourceName: "Alternate source",
    };
    let searches = 0;
    const form = { ...FORM, defaults: [], defaultUrl: undefined };
    const { runtime } = testRuntime({
      resolveDestinations: (pairs) =>
        pairs.map((pair) =>
          pair.dataSourceId === dataSourceId
            ? destination
            : { ...pair, label: "記事一覧" }
        ),
      respond: (request) => {
        if (request.action === "notionListDatabases") {
          searches += 1;
          return searchResult(searches === 1 ? [destination] : []);
        }
        if (request.action === "notionGetDatabaseSchema") {
          return Result.succeed(schema(request.dataSourceId));
        }
        return Result.succeed([form]);
      },
    });
    await renderFormEditor(runtime, form);
    await click("保存先を変更");
    const option =
      dom.window.document.querySelector<HTMLElement>('[role="option"]');
    expect(option?.textContent).toBe(
      "Saved articlesAlternate source · Library"
    );
    await act(async () => {
      option?.click();
      await flush(dom.window);
    });
    await click("保存先を変更");
    await click("再取得");
    expect(dom.window.document.body.textContent).toContain("Saved articles");
    expect(dom.window.document.body.textContent).toContain(
      "Alternate source · Library"
    );
    expect(dom.window.document.body.textContent).not.toContain(
      dataSourceId.slice(-8)
    );
  });

  it("keeps the name of a destination chosen from search without resolving it again", async () => {
    const chosen = {
      databaseId: DATABASE,
      dataSourceId: SOURCE_B,
      label: "Reading Room",
      parentLabel: "Library",
    };
    const resolveDestinations = vi.fn(
      (pairs: { databaseId: string; dataSourceId: string }[]) =>
        pairs.map((pair) => ({ ...pair, label: "記事一覧" }))
    );
    const { runtime } = testRuntime({
      resolveDestinations,
      respond: (request) => {
        if (request.action === "notionListDatabases") {
          return searchResult([chosen]);
        }
        if (request.action === "notionGetDatabaseSchema") {
          return Result.succeed(schema(request.dataSourceId));
        }
        return Result.succeed([FORM]);
      },
    });
    await renderFormEditor(runtime, FORM);
    resolveDestinations.mockClear();
    await click("保存先を変更");
    await act(async () => {
      dom.window.document
        .querySelector<HTMLElement>('[role="option"]')
        ?.click();
      await flush(dom.window);
    });

    expect(resolveDestinations).not.toHaveBeenCalled();
    const { textContent } = dom.window.document.body;
    expect(textContent).toContain("Reading Room");
    expect(textContent).toContain("Library");
    expect(textContent).not.toContain("名称不明の保存先");
  });

  it("bypasses the destination cache only when the destination is refreshed", async () => {
    const { runtime } = testRuntime({
      respond: (request) => {
        if (request.action === "notionListDatabases") {
          return searchResult([]);
        }
        if (request.action === "notionGetDatabaseSchema") {
          return Result.succeed(schema(request.dataSourceId));
        }
        return Result.succeed([FORM]);
      },
    });
    const sent = vi.spyOn(runtime, "sendMessageToBackground");
    const refreshFlags = () =>
      sent.mock.calls.flatMap(([request]) => {
        const parsed = safeParse(NotionRequestSchema, request);
        return parsed.success &&
          parsed.output.action === "notionResolveDestinations"
          ? [parsed.output.refresh ?? false]
          : [];
      });
    await renderFormEditor(runtime, FORM);
    expect(refreshFlags()).toEqual([false]);

    await click("保存先を変更");
    await click("再取得");
    expect(refreshFlags()).toEqual([false, true]);
  });

  it("shows the repair action when saved destination resolution fails and reflects a renamed database on retry", async () => {
    let options: NotionDatabaseOption[] = [];
    const liveOption = {
      databaseId: DATABASE,
      dataSourceId: SOURCE_A,
      label: "Renamed database",
      url: "https://app.notion.com/p/saved-destination",
    };
    const { requests, runtime } = testRuntime({
      resolveDestinations: () => options,
      respond: (request) =>
        request.action === "notionGetDatabaseSchema"
          ? Result.succeed(schema())
          : Result.succeed([FORM]),
    });
    await renderFormEditor(runtime, FORM);
    expect(dom.window.document.body.textContent).toContain(
      "保存先の確認が必要です"
    );
    expect(getButton("フォームを保存").disabled).toBe(true);
    options = [liveOption];
    await click("再取得");
    expect(dom.window.document.body.textContent).toContain("Renamed database");
    expect(
      dom.window.document.querySelector(
        'a[href="https://app.notion.com/p/saved-destination"]'
      )
    ).not.toBeNull();
    await click("フォームを保存");
    expect(requests.mock.calls.map(([request]) => request)).toContainEqual({
      action: "notionMutateForm",
      mutation: { form: FORM, operation: "update" },
      version: NOTION_PROTOCOL_VERSION,
    });
  });

  it.each([
    {
      incomplete: false,
      message:
        "選べる保存先がありません。保存先のデータベースを Notion で開き、右上の「•••」から連携を追加して、「再取得」を押してください。",
      name: "Notion returns no destinations",
    },
    {
      incomplete: true,
      message: "一部の保存先を取得できませんでした。再取得してください。",
      name: "Notion search is incomplete",
    },
  ])("guides the user when $name", async ({ message, incomplete }) => {
    const { runtime } = testRuntime({
      respond: (request) =>
        request.action === "notionListDatabases"
          ? searchResult([], incomplete)
          : Result.succeed(schema()),
    });
    await renderFormEditor(runtime, FORM);
    await click("保存先を変更");
    expect(
      dom.window.document.querySelectorAll('[role="option"]')
    ).toHaveLength(0);
    expect(dom.window.document.body.textContent).toContain(message);
    expect(dom.window.document.body.textContent).not.toContain(
      MISSING_DESTINATION_HINT
    );
  });

  it("tells how to make a missing destination appear when some destinations are listed", async () => {
    const { runtime } = testRuntime({
      respond: (request) =>
        request.action === "notionListDatabases"
          ? searchResult([
              {
                databaseId: DATABASE,
                dataSourceId: SOURCE_A,
                label: "記事一覧",
              },
            ])
          : Result.succeed(schema()),
    });
    await renderFormEditor(runtime, FORM);
    await click("保存先を変更");
    expect(
      dom.window.document.querySelectorAll('[role="option"]')
    ).toHaveLength(1);
    expect(dom.window.document.body.textContent).toContain(
      MISSING_DESTINATION_HINT
    );
  });

  describe("while the remaining destinations are still resolving", () => {
    const reading: NotionDatabaseOption = {
      databaseId: DATABASE,
      dataSourceId: SOURCE_B,
      label: "Reading Room",
    };
    const archive: NotionDatabaseOption = {
      databaseId: DATABASE,
      dataSourceId: SOURCE_C,
      label: "Archive Notes",
    };
    const RESOLVING = "残りの保存先を確認しています…";
    const INCOMPLETE =
      "一部の保存先を取得できませんでした。再取得してください。";
    const NO_DESTINATIONS =
      "選べる保存先がありません。保存先のデータベースを Notion で開き、右上の「•••」から連携を追加して、「再取得」を押してください。";

    function resolvingRuntime(
      firstOptions: NotionDatabaseOption[],
      settle: () => unknown
    ) {
      return testRuntime({
        respond: (request) => {
          if (request.action === "notionGetDatabaseSchema") {
            return Result.succeed(schema(request.dataSourceId));
          }
          if (request.action !== "notionListDatabases") {
            return Result.succeed([FORM]);
          }
          return request.settle
            ? settle()
            : Result.succeed({
                incomplete: false,
                options: firstOptions,
                resolving: true,
              });
        },
      });
    }

    function pendingSettles() {
      const resolvers: ((value: unknown) => void)[] = [];
      const settle = () =>
        new Promise<unknown>((resolve) => {
          resolvers.push(resolve);
        });
      return { resolvers, settle };
    }

    const optionLabels = () =>
      [...dom.window.document.querySelectorAll('[role="option"]')].map(
        (option) => option.textContent
      );
    const spinner = () =>
      dom.window.document.querySelector(".mbu-overlay-status");
    const bodyText = () => dom.window.document.body.textContent;
    const listRequests = (
      requests: ReturnType<typeof testRuntime>["requests"]
    ) =>
      requests.mock.calls
        .map(([request]) => request)
        .filter((request) => request.action === "notionListDatabases");

    it("lets the user expand a partial preview to choose a destination beyond it", async () => {
      const { runtime, requests } = testRuntime({
        respond: (request) =>
          request.action === "notionListDatabases"
            ? Result.succeed(
                request.preview
                  ? { hasMore: true, incomplete: false, options: [reading] }
                  : { incomplete: false, options: [reading, archive] }
              )
            : Result.succeed(schema()),
      });
      await renderFormEditor(runtime, FORM);
      await click("保存先を変更");
      expect(optionLabels()).toEqual(["Reading Room"]);
      expect(listRequests(requests)).toHaveLength(1);
      await click("すべての保存先を表示");
      expect(optionLabels()).toEqual(["Reading Room", "Archive Notes"]);
      expect(listRequests(requests).at(-1)).not.toHaveProperty("preview");
    });

    it("draws the first candidates before the remaining ones are resolved and swaps in the settled list", async () => {
      const { resolvers, settle } = pendingSettles();
      const { requests, runtime } = resolvingRuntime([reading], settle);
      await renderFormEditor(runtime, FORM);
      await click("保存先を変更");

      expect(optionLabels()).toEqual(["Reading Room"]);
      expect(spinner()).toBeNull();
      expect(bodyText()).toContain(RESOLVING);
      expect(listRequests(requests)).toEqual([
        {
          action: "notionListDatabases",
          allowStale: true,
          preview: true,
          version: NOTION_PROTOCOL_VERSION,
        },
        {
          action: "notionListDatabases",
          allowStale: true,
          preview: true,
          settle: true,
          version: NOTION_PROTOCOL_VERSION,
        },
      ]);

      await act(async () => {
        resolvers[0]?.(searchResult([reading, archive]));
        await flush(dom.window);
      });
      expect(optionLabels()).toEqual(["Reading Room", "Archive Notes"]);
      expect(bodyText()).not.toContain(RESOLVING);
      expect(listRequests(requests)).toHaveLength(2);
    });

    it("lets the user choose a candidate while the rest is still resolving", async () => {
      const { settle } = pendingSettles();
      const { runtime } = resolvingRuntime([reading], settle);
      await renderFormEditor(runtime, FORM);
      await click("保存先を変更");
      await act(async () => {
        dom.window.document
          .querySelector<HTMLElement>('[role="option"]')
          ?.click();
        await flush(dom.window);
      });

      expect(
        dom.window.document.querySelectorAll('[role="option"]')
      ).toHaveLength(0);
      expect(bodyText()).toContain("Reading Room");
    });

    it("keeps the first candidates and reports an incomplete list when the settle request fails", async () => {
      const { runtime } = resolvingRuntime([reading], () =>
        Result.fail({ kind: "rate-limited" })
      );
      await renderFormEditor(runtime, FORM);
      await click("保存先を変更");

      expect(optionLabels()).toEqual(["Reading Room"]);
      expect(bodyText()).toContain(INCOMPLETE);
      expect(bodyText()).not.toContain(RESOLVING);
      expect(dom.window.document.querySelector('[role="alert"]')).toBeNull();
    });

    it("does not claim there are no destinations until the list is settled", async () => {
      const { resolvers, settle } = pendingSettles();
      const { runtime } = resolvingRuntime([], settle);
      await renderFormEditor(runtime, FORM);
      await click("保存先を変更");

      expect(bodyText()).toContain(RESOLVING);
      expect(bodyText()).not.toContain(NO_DESTINATIONS);

      await act(async () => {
        resolvers[0]?.(searchResult([]));
        await flush(dom.window);
      });
      expect(bodyText()).toContain(NO_DESTINATIONS);
      expect(bodyText()).not.toContain(RESOLVING);
    });

    it("does not let a settle response from before a refresh overwrite the refreshed list", async () => {
      const { resolvers, settle } = pendingSettles();
      const { runtime } = testRuntime({
        respond: (request) => {
          if (request.action === "notionGetDatabaseSchema") {
            return Result.succeed(schema(request.dataSourceId));
          }
          if (request.action !== "notionListDatabases") {
            return Result.succeed([FORM]);
          }
          if (request.settle) {
            return settle();
          }
          return Result.succeed({
            incomplete: false,
            options: request.refresh ? [archive] : [reading],
            resolving: true,
          });
        },
      });
      await renderFormEditor(runtime, FORM);
      await click("保存先を変更");
      expect(optionLabels()).toEqual(["Reading Room"]);

      await click("再取得");
      expect(optionLabels()).toEqual(["Archive Notes"]);
      expect(resolvers).toHaveLength(2);

      await act(async () => {
        resolvers[0]?.(searchResult([reading]));
        await flush(dom.window);
      });
      expect(optionLabels()).toEqual(["Archive Notes"]);
      expect(bodyText()).toContain(RESOLVING);

      await act(async () => {
        resolvers[1]?.(searchResult([archive, reading]));
        await flush(dom.window);
      });
      expect(optionLabels()).toEqual(["Archive Notes", "Reading Room"]);
      expect(bodyText()).not.toContain(RESOLVING);
    });

    it("sends no settle request when the first response is not marked as resolving", async () => {
      const { requests, runtime } = testRuntime({
        respond: (request) =>
          request.action === "notionListDatabases"
            ? searchResult([reading])
            : Result.succeed(schema()),
      });
      await renderFormEditor(runtime, FORM);
      await click("保存先を変更");

      expect(optionLabels()).toEqual(["Reading Room"]);
      expect(bodyText()).not.toContain(RESOLVING);
      expect(listRequests(requests)).toHaveLength(1);
    });
  });

  describe("while searching destinations by the typed text", () => {
    const reading: NotionDatabaseOption = {
      databaseId: DATABASE,
      dataSourceId: SOURCE_B,
      label: "Reading Room",
    };
    const brewery: NotionDatabaseOption = {
      databaseId: DATABASE,
      dataSourceId: SOURCE_C,
      label: "酒蔵の記録",
    };
    const SEARCHING = "保存先を検索しています…";
    const RESOLVING = "残りの保存先を確認しています…";
    const NO_MATCH = "検索に一致する保存先がありません。";
    const INCOMPLETE =
      "一部の保存先を取得できませんでした。再取得してください。";

    type Answer = (request: { query?: string; settle?: true }) => unknown;

    function searchRuntime(
      listed: NotionDatabaseOption[],
      answer: Answer,
      listResolving = false
    ) {
      return testRuntime({
        respond: (request) => {
          if (request.action === "notionGetDatabaseSchema") {
            return Result.succeed(schema(request.dataSourceId));
          }
          if (request.action !== "notionListDatabases") {
            return Result.succeed([FORM]);
          }
          if (request.query !== undefined) {
            return answer(request);
          }
          if (request.settle) {
            return new Promise<unknown>(() => undefined);
          }
          return Result.succeed({
            incomplete: false,
            options: listed,
            ...(listResolving && { resolving: true }),
          });
        },
      });
    }

    const never = () => new Promise<unknown>(() => undefined);
    const optionLabels = () =>
      [...dom.window.document.querySelectorAll('[role="option"]')].map(
        (option) => option.textContent
      );
    const bodyText = () => dom.window.document.body.textContent;
    const queryRequests = (
      requests: ReturnType<typeof testRuntime>["requests"]
    ) =>
      requests.mock.calls
        .map(([request]) => request)
        .filter(
          (request) =>
            request.action === "notionListDatabases" &&
            request.query !== undefined
        );

    async function actFlush(work: () => void) {
      await act(async () => {
        work();
        await flush(realSetTimeout);
      });
    }

    const typeSearch = (value: string) =>
      actFlush(() => inputValue(dom.window, getInput("保存先を検索"), value));

    async function elapse(milliseconds: number) {
      await act(async () => {
        await vi.advanceTimersByTimeAsync(milliseconds);
        await flush(realSetTimeout);
      });
    }

    async function openSearch(runtime: PopupRuntime) {
      await renderFormEditor(runtime, FORM);
      await click("保存先を変更");
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    }

    afterEach(() => {
      vi.useRealTimers();
    });

    it("asks Notion for a one-character search text that the first page of the list does not contain", async () => {
      const { requests, runtime } = searchRuntime(
        [reading],
        () => Result.succeed({ incomplete: false, options: [brewery] }),
        true
      );
      await openSearch(runtime);
      expect(optionLabels()).toEqual(["Reading Room"]);

      await typeSearch("酒");
      expect(optionLabels()).toEqual([]);
      expect(bodyText()).toContain(SEARCHING);
      expect(bodyText()).not.toContain(RESOLVING);
      expect(queryRequests(requests)).toEqual([]);

      await elapse(DESTINATION_QUERY_DEBOUNCE_MS);
      expect(queryRequests(requests)).toEqual([
        {
          action: "notionListDatabases",
          query: "酒",
          version: NOTION_PROTOCOL_VERSION,
        },
      ]);
      expect(optionLabels()).toEqual(["酒蔵の記録"]);
      expect(bodyText()).not.toContain(SEARCHING);
      expect(bodyText()).toContain(RESOLVING);
    });

    it("sends only the last search text when typing continues within the debounce time", async () => {
      const { requests, runtime } = searchRuntime([reading], () =>
        Result.succeed({ incomplete: false, options: [brewery] })
      );
      await openSearch(runtime);

      await typeSearch("酒");
      await elapse(DESTINATION_QUERY_DEBOUNCE_MS - 1);
      await typeSearch("酒蔵");
      await elapse(DESTINATION_QUERY_DEBOUNCE_MS - 1);
      expect(queryRequests(requests)).toEqual([]);

      await elapse(1);
      expect(queryRequests(requests)).toEqual([
        {
          action: "notionListDatabases",
          query: "酒蔵",
          version: NOTION_PROTOCOL_VERSION,
        },
      ]);
    });

    it("swaps in the settled search result after a resolving first answer", async () => {
      const second: NotionDatabaseOption = {
        ...brewery,
        dataSourceId: SOURCE_A,
        label: "酒の本棚",
      };
      const settled = Promise.withResolvers<unknown>();
      const { requests, runtime } = searchRuntime([reading], (request) =>
        request.settle
          ? settled.promise
          : Result.succeed({
              incomplete: false,
              options: [brewery],
              resolving: true,
            })
      );
      await openSearch(runtime);
      await typeSearch("酒");
      await elapse(DESTINATION_QUERY_DEBOUNCE_MS);

      expect(optionLabels()).toEqual(["酒蔵の記録"]);
      expect(bodyText()).toContain(SEARCHING);
      expect(queryRequests(requests)).toEqual([
        {
          action: "notionListDatabases",
          query: "酒",
          version: NOTION_PROTOCOL_VERSION,
        },
        {
          action: "notionListDatabases",
          query: "酒",
          settle: true,
          version: NOTION_PROTOCOL_VERSION,
        },
      ]);

      await act(async () => {
        settled.resolve(searchResult([brewery, second]));
        await flush(realSetTimeout);
      });
      expect(optionLabels()).toEqual(["酒蔵の記録", "酒の本棚"]);
      expect(bodyText()).not.toContain(SEARCHING);
    });

    it("keeps the first search page and reports an incomplete list when the settle request fails", async () => {
      const { runtime } = searchRuntime([reading], (request) =>
        request.settle
          ? Result.fail({ kind: "rate-limited" })
          : Result.succeed({
              incomplete: false,
              options: [brewery],
              resolving: true,
            })
      );
      await openSearch(runtime);
      await typeSearch("酒");
      await elapse(DESTINATION_QUERY_DEBOUNCE_MS);

      expect(optionLabels()).toEqual(["酒蔵の記録"]);
      expect(bodyText()).toContain(INCOMPLETE);
      expect(bodyText()).not.toContain(SEARCHING);
    });

    it("discards an older search answer that arrives after the answer for the newer text", async () => {
      const older = Promise.withResolvers<unknown>();
      const olderOnly: NotionDatabaseOption = {
        ...brewery,
        dataSourceId: SOURCE_A,
        label: "酒蔵だけの古い結果",
      };
      const { runtime } = searchRuntime([reading], ({ query }) =>
        query === "酒"
          ? older.promise
          : Result.succeed({ incomplete: false, options: [brewery] })
      );
      await openSearch(runtime);
      await typeSearch("酒");
      await elapse(DESTINATION_QUERY_DEBOUNCE_MS);
      await typeSearch("酒蔵");
      await elapse(DESTINATION_QUERY_DEBOUNCE_MS);
      expect(optionLabels()).toEqual(["酒蔵の記録"]);

      await act(async () => {
        older.resolve(searchResult([olderOnly]));
        await flush(realSetTimeout);
      });
      expect(optionLabels()).toEqual(["酒蔵の記録"]);
    });

    it("keeps the previous search candidates, narrowed by the new text, until the new answer arrives", async () => {
      const { runtime } = searchRuntime([reading], ({ query }) =>
        query === "酒"
          ? Result.succeed({
              incomplete: false,
              options: [
                brewery,
                { ...brewery, dataSourceId: SOURCE_A, label: "酒場" },
              ],
            })
          : never()
      );
      await openSearch(runtime);
      await typeSearch("酒");
      await elapse(DESTINATION_QUERY_DEBOUNCE_MS);
      expect(optionLabels()).toEqual(["酒蔵の記録", "酒場"]);

      await typeSearch("酒蔵");
      expect(optionLabels()).toEqual(["酒蔵の記録"]);
      expect(bodyText()).toContain(SEARCHING);
    });

    it("puts the listed destinations first and adds the ones only the search found, taking the searched content for shared ones", async () => {
      const listedFirst: NotionDatabaseOption = {
        ...reading,
        label: "B rec",
      };
      const listedSecond: NotionDatabaseOption = {
        ...brewery,
        label: "A rec",
      };
      const { runtime } = searchRuntime([listedFirst, listedSecond], () =>
        Result.succeed({
          incomplete: false,
          options: [
            { ...listedSecond, label: "A rec renamed" },
            { ...brewery, dataSourceId: SOURCE_A, label: "C rec" },
          ],
        })
      );
      await openSearch(runtime);
      await typeSearch("rec");
      await elapse(DESTINATION_QUERY_DEBOUNCE_MS);

      expect(optionLabels()).toEqual(["B rec", "A rec renamed", "C rec"]);
    });

    it("does not claim there is no match while searching, then does once the search finds nothing", async () => {
      const answer = Promise.withResolvers<unknown>();
      const { runtime } = searchRuntime([reading], () => answer.promise);
      await openSearch(runtime);
      await typeSearch("酒");
      expect(bodyText()).toContain(SEARCHING);
      expect(bodyText()).not.toContain(NO_MATCH);

      await elapse(DESTINATION_QUERY_DEBOUNCE_MS);
      expect(bodyText()).toContain(SEARCHING);
      expect(bodyText()).not.toContain(NO_MATCH);

      await act(async () => {
        answer.resolve(searchResult([]));
        await flush(realSetTimeout);
      });
      expect(bodyText()).toContain(NO_MATCH);
      expect(bodyText()).not.toContain(SEARCHING);
    });

    it("keeps the listed matches and reports an incomplete list when the search fails", async () => {
      const bar: NotionDatabaseOption = {
        ...brewery,
        dataSourceId: SOURCE_A,
        label: "酒場",
      };
      const { runtime } = searchRuntime([reading, bar], () =>
        Result.fail({ kind: "rate-limited" })
      );
      await openSearch(runtime);
      await typeSearch("酒");
      await elapse(DESTINATION_QUERY_DEBOUNCE_MS);

      expect(optionLabels()).toEqual(["酒場"]);
      expect(bodyText()).toContain(INCOMPLETE);
      expect(bodyText()).not.toContain(SEARCHING);
      expect(dom.window.document.querySelector('[role="alert"]')).toBeNull();
    });

    it("reports an incomplete list without claiming there is no match when the search fails and nothing listed matches", async () => {
      const { runtime } = searchRuntime([reading], () =>
        Result.fail({ kind: "rate-limited" })
      );
      await openSearch(runtime);
      await typeSearch("酒");
      await elapse(DESTINATION_QUERY_DEBOUNCE_MS);

      expect(optionLabels()).toEqual([]);
      expect(bodyText()).toContain(INCOMPLETE);
      expect(bodyText()).not.toContain(NO_MATCH);
    });

    it("sends no settle request for a search whose text has already changed", async () => {
      const older = Promise.withResolvers<unknown>();
      const { requests, runtime } = searchRuntime([reading], ({ query }) =>
        query === "酒"
          ? older.promise
          : Result.succeed({ incomplete: false, options: [brewery] })
      );
      await openSearch(runtime);
      await typeSearch("酒");
      await elapse(DESTINATION_QUERY_DEBOUNCE_MS);
      await typeSearch("酒蔵");
      await elapse(DESTINATION_QUERY_DEBOUNCE_MS);

      await act(async () => {
        older.resolve(
          Result.succeed({
            incomplete: false,
            options: [brewery],
            resolving: true,
          })
        );
        await flush(realSetTimeout);
      });
      expect(queryRequests(requests)).toEqual([
        {
          action: "notionListDatabases",
          query: "酒",
          version: NOTION_PROTOCOL_VERSION,
        },
        {
          action: "notionListDatabases",
          query: "酒蔵",
          version: NOTION_PROTOCOL_VERSION,
        },
      ]);
    });

    it("goes back to the plain list when the text is cleared and sends no search for blank or overlong text", async () => {
      const { requests, runtime } = searchRuntime([reading], () =>
        Result.succeed({ incomplete: false, options: [brewery] })
      );
      await openSearch(runtime);
      await typeSearch("酒");
      await elapse(DESTINATION_QUERY_DEBOUNCE_MS);
      expect(optionLabels()).toEqual(["酒蔵の記録"]);
      expect(queryRequests(requests)).toHaveLength(1);

      await typeSearch("");
      expect(optionLabels()).toEqual(["Reading Room"]);
      expect(bodyText()).not.toContain(SEARCHING);

      await typeSearch("  ");
      await elapse(DESTINATION_QUERY_DEBOUNCE_MS);
      await typeSearch("a".repeat(NOTION_DESTINATION_QUERY_MAX_LENGTH + 1));
      await elapse(DESTINATION_QUERY_DEBOUNCE_MS);
      expect(queryRequests(requests)).toHaveLength(1);
      expect(bodyText()).not.toContain(SEARCHING);
    });

    it("searches again for the current text when the list is refreshed", async () => {
      const { requests, runtime } = searchRuntime([reading], () =>
        Result.succeed({ incomplete: false, options: [brewery] })
      );
      await openSearch(runtime);
      await typeSearch("酒");
      await elapse(DESTINATION_QUERY_DEBOUNCE_MS);
      expect(queryRequests(requests)).toHaveLength(1);

      await actFlush(() => getButton("再取得").click());
      await elapse(DESTINATION_QUERY_DEBOUNCE_MS);
      expect(queryRequests(requests)).toHaveLength(2);
    });
  });

  it.each([
    { kind: "unauthorized", offersTokenSettings: true },
    { kind: "forbidden", offersTokenSettings: false },
  ] as const)(
    "offers the token settings from a failed destination search only for auth errors ($kind)",
    async ({ kind, offersTokenSettings }) => {
      const { runtime } = testRuntime({
        forms: [],
        respond: (request) =>
          request.action === "notionListDatabases"
            ? Result.fail({ kind })
            : Result.succeed(schema()),
      });
      await renderOptions(runtime);
      await click("最初のフォームを作成");
      const names = [...dom.window.document.querySelectorAll("button")].map(
        (button) => button.textContent
      );
      expect(names.includes(RETURN_TO_TOKEN_SETTINGS)).toBe(
        offersTokenSettings
      );
      if (!offersTokenSettings) {
        return;
      }
      await click(RETURN_TO_TOKEN_SETTINGS);
      expect(dom.window.document.activeElement).toBe(
        dom.window.document.querySelector('[data-testid="notion-token"]')
      );
      expect(dom.window.document.body.textContent).not.toContain(
        "新規フォーム"
      );
    }
  );

  it("calls out stale defaults in an existing form and preserves valid choices", async () => {
    const { form, properties } = STALE_DEFAULTS;
    const { requests, runtime } = editorRuntime(form, properties);
    await renderFormEditor(runtime, form);
    expect(dom.window.document.body.textContent).toContain(
      "保存先で変更された項目の初期値を見直してください。"
    );
    await openRow("Title");
    expect(getInput("取得できない場合のタイトル").value).toBe("初期タイトル");
    expect(dom.window.document.body.textContent).toContain("型を変更した項目");
    await click("フォームを保存");
    expect(requests).toHaveBeenCalledWith({
      action: "notionMutateForm",
      mutation: {
        form: {
          ...form,
          defaults: [
            { propertyId: "tags", type: "multi_select", value: ["keep"] },
            form.defaults[0],
          ],
        },
        operation: "update",
      },
      version: NOTION_PROTOCOL_VERSION,
    });
  });

  describe("field settings round trip", () => {
    const columns: NotionDatabaseSchema["properties"] = [
      { id: "column-A", name: "項目A", type: "url" },
      { id: "column-B", name: "項目B", type: "url" },
    ];
    const settingsForm: NotionForm = {
      ...FORM,
      defaults: [
        ...FORM.defaults,
        {
          propertyId: "column-B",
          type: "url",
          value: "https://example.test/b",
        },
      ],
      fieldSettings: [
        { hidden: true, propertyId: "column-B", required: true },
        { propertyId: "column-A" },
      ],
      fieldSources: [{ propertyId: "column-A", source: "none", type: "url" }],
    };
    const savedForm = (requests: ReturnType<typeof testRuntime>["requests"]) =>
      requests.mock.calls
        .map(([request]) => request)
        .flatMap((request) =>
          request.action === "notionMutateForm" &&
          request.mutation.operation === "update"
            ? [request.mutation.form]
            : []
        )[0];

    it("saves an untouched form with its settings and their order unchanged", async () => {
      const { requests, runtime } = editorRuntime(settingsForm, columns);
      await renderFormEditor(runtime, settingsForm);
      await click("フォームを保存");
      expect(savedForm(requests)?.fieldSettings).toEqual(
        settingsForm.fieldSettings
      );
    });

    it("keeps a column's settings when its source is changed", async () => {
      const { requests, runtime } = editorRuntime(settingsForm, columns);
      await renderFormEditor(runtime, settingsForm);
      await openRow("項目A");
      await act(async () => {
        await selectBaseUiOption(
          dom.window,
          getButton("「項目A」の値の取得元"),
          "ページ URL"
        );
      });
      await click("フォームを保存");
      const saved = savedForm(requests);
      expect(saved?.fieldSources).toEqual([
        { propertyId: "column-A", source: "url", type: "url" },
      ]);
      expect(saved?.fieldSettings).toEqual(settingsForm.fieldSettings);
    });

    it("drops only settings whose column assignment is gone", async () => {
      const withGone: NotionForm = {
        ...settingsForm,
        fieldSettings: [
          ...(settingsForm.fieldSettings ?? []),
          { propertyId: "column-gone", required: true },
        ],
        fieldSources: [
          ...(settingsForm.fieldSources ?? []),
          { propertyId: "column-gone", source: "none", type: "url" },
        ],
      };
      const { requests, runtime } = editorRuntime(withGone, columns);
      await renderFormEditor(runtime, withGone);
      await click("フォームを保存");
      expect(savedForm(requests)?.fieldSettings).toEqual(
        settingsForm.fieldSettings
      );
    });

    it("does not add a settings key to a form that had none", async () => {
      const { requests, runtime } = editorRuntime(FORM, columns);
      await renderFormEditor(runtime, FORM);
      await click("フォームを保存");
      expect(savedForm(requests)).toBeDefined();
      expect(savedForm(requests)).not.toHaveProperty("fieldSettings");
    });
  });

  it.each([
    { columns: [], mapping: undefined, name: "no URL columns" },
    {
      columns: ["reference"],
      mapping: undefined,
      name: "a single unassigned URL column",
    },
    {
      columns: ["reference"],
      mapping: "reference",
      name: "a single assigned URL column",
    },
    {
      columns: ["other", "reference"],
      mapping: "reference",
      name: "multiple URL columns",
    },
    {
      columns: ["other", "reference"],
      mapping: undefined,
      name: "multiple unassigned URL columns",
    },
  ])(
    "preserves the target and default values with $name",
    async ({ columns, mapping }) => {
      const properties: NotionDatabaseSchema["properties"] = [
        ...columns.map((id) => ({ id, name: id, type: "url" as const })),
        { id: "pinned", name: "Pinned", type: "checkbox" },
      ];
      const preset = "https://example.test/preset";
      const form: NotionForm = {
        ...FORM,
        defaults: [
          ...FORM.defaults,
          { propertyId: "pinned", type: "checkbox", value: false },
          ...(mapping
            ? [{ propertyId: mapping, type: "url" as const, value: preset }]
            : []),
        ],
        defaultUrl: mapping ? undefined : preset,
        urlPropertyId: mapping,
      };
      const { requests, runtime } = editorRuntime(form, properties);
      await renderFormEditor(runtime, form);
      await click("フォームを保存");
      expect(pageCreates(requests)).toHaveLength(0);
      const mutation = requests.mock.calls
        .map(([request]) => request)
        .find((request) => request.action === "notionMutateForm")?.mutation ?? {
        operation: "missing" as const,
      };
      if (mutation.operation !== "update") {
        throw new Error("Missing form update");
      }
      const stored = mutation.form;
      expect(stored.urlPropertyId).toBe(mapping);
      const verifyClip = async (tab: typeof INITIAL_TAB | null) => {
        const clip = testRuntime({
          forms: [stored],
          getActive: async () => Result.succeed(tab),
          respond: (request) =>
            request.action === "notionGetDatabaseSchema"
              ? Result.succeed(schema(SOURCE_A, properties))
              : Result.succeed(PAGE),
        });
        await render(clip.runtime);
        await click(CHOOSE_ARTICLES);
        await clickSave();
        expect(pageCreates(clip.requests)).toMatchObject([
          {
            title: tab?.title ?? "初期タイトル",
            url: tab?.url ?? preset,
            values: [],
          },
        ]);
        await click("クリップ画面に戻る");
        await click("保存先を切り替え");
      };
      await verifyClip(INITIAL_TAB);
      await verifyClip(null);
    }
  );

  it("offers only compatible date sources and excludes the assigned original URL column", async () => {
    const form: NotionForm = {
      ...FORM,
      defaultUrl: undefined,
      urlPropertyId: "article-url",
    };
    const { requests, runtime } = editorRuntime(form, [
      { id: "article-url", name: "記事 URL", type: "url" },
      { id: "reference-url", name: "参考 URL", type: "url" },
      { id: "date", name: "日付", type: "date" },
    ]);
    await renderFormEditor(runtime, form);
    await click("フィールドを追加");
    expect(menuItems().map((item) => item.textContent?.trim())).toEqual([
      "参考 URL",
      "日付",
    ]);
    await chooseMenuItem("日付");
    await click("「日付」の値の取得元");
    const labels = [
      ...dom.window.document.querySelectorAll('[role="option"]'),
    ].map((option) => option.textContent?.trim());
    expect(labels).toEqual(["公開日", "固定値", "なし✓"]);
    await act(async () => {
      const option =
        dom.window.document.querySelector<HTMLElement>('[role="option"]');
      option?.dispatchEvent(
        new dom.window.MouseEvent("mousemove", { bubbles: true })
      );
      await flush(dom.window);
      option?.click();
      await flush(dom.window);
    });
    await click("フォームを保存");
    expect(requests.mock.calls.map(([request]) => request)).toContainEqual(
      expect.objectContaining({
        action: "notionMutateForm",
        mutation: expect.objectContaining({
          form: expect.objectContaining({
            fieldSources: [
              { propertyId: "date", source: "publication-date", type: "date" },
            ],
            urlPropertyId: "article-url",
          }),
        }),
      })
    );
  });

  it("saves a fixed fallback for a rich-text column mapped to Page Title", async () => {
    const form: NotionForm = {
      ...FORM,
      fieldSources: [
        { propertyId: "headline", source: "page-title", type: "rich_text" },
      ],
    };
    const { requests, runtime } = editorRuntime(form, [
      { id: "headline", name: "見出し", type: "rich_text" },
    ]);
    await renderFormEditor(runtime, form);
    await openRow("見出し");
    await click("取得できないときの値を設定");
    const label = [...dom.window.document.querySelectorAll("label")].find(
      (item) => item.textContent === "「見出し」のタイトル取得失敗時の固定値"
    );
    const control = label?.control;
    if (!(control instanceof dom.window.HTMLTextAreaElement)) {
      throw new Error("Page Title fallback field missing");
    }
    expect(dom.window.document.activeElement).toBe(control);
    await act(async () => {
      inputValue(dom.window, control, "予備の見出し");
      await flush(dom.window);
    });
    await click("フォームを保存");
    expect(requests.mock.calls.map(([request]) => request)).toContainEqual(
      expect.objectContaining({
        action: "notionMutateForm",
        mutation: expect.objectContaining({
          form: expect.objectContaining({
            defaults: expect.arrayContaining([
              {
                propertyId: "headline",
                type: "rich_text",
                value: "予備の見出し",
              },
            ]),
            fieldSources: form.fieldSources,
          }),
        }),
      })
    );
  });

  it("reopens an explicit off default and can remove it independently", async () => {
    const form: NotionForm = {
      ...FORM,
      defaults: [{ propertyId: "pinned", type: "checkbox", value: false }],
    };
    const { requests, runtime } = editorRuntime(form, [
      { id: "pinned", name: "Pinned", type: "checkbox" },
    ]);
    await renderFormEditor(runtime, form);
    await openRow("Pinned");
    expect(getInput("Pinned").checked).toBe(false);
    await chooseFieldFromMenu("「Pinned」の設定", "フィールドを外す");
    await click("フォームを保存");

    const update = requests.mock.calls
      .map(([request]) => request)
      .find((request) => request.action === "notionMutateForm")?.mutation;
    expect(update).toMatchObject({
      form: { defaults: [] },
      operation: "update",
    });
  });

  it("disables the open destination picker while the form is being saved", async () => {
    const pending = deferred<unknown>();
    const { requests, runtime } = testRuntime({
      respond: (request) => {
        switch (request.action) {
          case "notionListDatabases":
            return searchResult([
              {
                databaseId: DATABASE,
                dataSourceId: SOURCE_A,
                label: "記事一覧",
              },
              {
                databaseId: DATABASE,
                dataSourceId: SOURCE_B,
                label: "別の保存先",
              },
            ]);
          case "notionGetDatabaseSchema":
            return Result.succeed(schema(request.dataSourceId));
          default:
            return pending.promise;
        }
      },
    });
    await renderFormEditor(runtime, FORM);
    await click("保存先を変更");
    const search = getInput("保存先を検索");
    expect(search.disabled).toBe(false);
    await click("フォームを保存");
    expect(search.disabled).toBe(true);
    const candidates = [
      ...dom.window.document.querySelectorAll('[role="option"]'),
    ];
    expect(candidates).toHaveLength(2);
    expect(
      candidates.every(
        (option) => option.getAttribute("aria-disabled") === "true"
      )
    ).toBe(true);
    expect(pageCreates(requests)).toHaveLength(0);
    await act(async () => {
      pending.complete(Result.succeed([FORM]));
      await flush(dom.window);
    });
  });

  it("keeps a missing assignment blocked even if no URL columns remain", async () => {
    const form: NotionForm = { ...FORM, urlPropertyId: "lost-column" };
    const { requests, runtime } = editorRuntime(form, []);
    await renderFormEditor(runtime, form);
    expect(getButton("フォームを保存").disabled).toBe(true);
    expect(dom.window.document.body.textContent).toContain(
      "元ページの URL を入れる列を選び直してください。"
    );
    expect(
      requests.mock.calls.some(
        ([request]) => request.action === "notionMutateForm"
      )
    ).toBe(false);
  });

  it("requires an explicit replacement when an existing URL mapping is lost", async () => {
    const form: NotionForm = {
      ...FORM,
      defaults: [
        ...FORM.defaults,
        { propertyId: "old-url", type: "url", value: FORM.defaultUrl ?? "" },
      ],
      defaultUrl: undefined,
      urlPropertyId: "old-url",
    };
    const { requests, runtime } = editorRuntime(form, [
      { id: "new-url", name: "代替URL", type: "url" },
    ]);
    await renderFormEditor(runtime, form);
    expect(getButton("フォームを保存").disabled).toBe(true);
    expect(dom.window.document.body.textContent).toContain(
      "元ページの URL を入れる列を選び直してください。"
    );
    const trigger = dom.window.document.querySelector<HTMLElement>(
      '[aria-label="元ページの URL を入れる列"]'
    );
    if (!trigger) {
      throw new Error("Missing URL column selector");
    }
    await act(async () => {
      await selectBaseUiOption(dom.window, trigger, "代替URL");
    });
    expect(getInput("取得できない場合の URL").value).toBe(FORM.defaultUrl);
    await click("フォームを保存");
    expect(requests).toHaveBeenCalledWith({
      action: "notionMutateForm",
      mutation: {
        form: {
          ...form,
          defaults: [
            form.defaults[0],
            { propertyId: "new-url", type: "url", value: FORM.defaultUrl },
          ],
          detectExistingPages: true,
          urlPropertyId: "new-url",
        },
        operation: "update",
      },
      version: NOTION_PROTOCOL_VERSION,
    });
  });
});
