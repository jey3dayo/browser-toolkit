import { Result } from "@praha/byethrow";
import { act } from "react";
import { describe, expect, it, vi } from "vite-plus/test";
import { readNotionClipSchema } from "@/popup/panes/notion/notionClipInput";
import type { PopupRuntime } from "@/popup/runtime";
import type {
  NotionDatabaseSchema,
  NotionError,
  NotionForm,
  NotionRequest,
} from "@/schemas/notion";
import { flush } from "../helpers/async";
import {
  CHOOSE_ARTICLES,
  chooseClipAction,
  click,
  clickSave,
  DATABASE,
  deferred,
  dom,
  edit,
  FORM,
  getButton,
  getInput,
  heading,
  notify,
  PAGE,
  pageCreates,
  registerNotionPaneFixture,
  render,
  renderDirect,
  replaceToken,
  root,
  saveButton,
  schema,
  storageChangeListeners,
  testRuntime,
} from "./notion_pane_fixture";

registerNotionPaneFixture();

const TOKEN_MISSING = "Notion の連携トークンを設定してください。";
const NETWORK_MESSAGE = "Notion に接続できませんでした。";
const FORBIDDEN: NotionError = { kind: "forbidden", status: 403 };

const bodyText = () => dom.window.document.body.textContent ?? "";

const schemaReads = (requests: ReturnType<typeof testRuntime>["requests"]) =>
  requests.mock.calls.filter(
    ([request]) => request.action === "notionGetDatabaseSchema"
  );

async function closePane() {
  await act(async () => {
    root.render(<div />);
    await flush(dom.window);
  });
}

async function settle<T>(pending: ReturnType<typeof deferred<T>>, value: T) {
  await act(async () => {
    pending.complete(value);
    await flush(dom.window);
  });
}

function gatedRuntime(runtime: PopupRuntime) {
  const gate = deferred<undefined>();
  let holding = false;
  const gated: PopupRuntime = {
    ...runtime,
    storageLocalGet: async (keys) => {
      if (holding) {
        holding = false;
        await gate.promise;
      }
      return runtime.storageLocalGet(keys);
    },
  };
  return {
    gated,
    hold: () => {
      holding = true;
    },
    release: () => settle(gate, undefined),
  };
}

async function publishRevision(runtime: PopupRuntime, latest: NotionForm) {
  await act(async () => {
    await runtime.storageLocalSet({ notionForms: [latest] });
    for (const listener of storageChangeListeners) {
      listener({ notionForms: { newValue: [latest] } }, "local");
    }
    await flush(dom.window);
  });
}

describe("Notion clip results that arrive after the pane closed", () => {
  it("does not read the schema again for a save that fails after the pane closed", async () => {
    const pending = deferred<unknown>();
    const { requests, runtime } = testRuntime({
      respond: (request) =>
        request.action === "notionGetDatabaseSchema"
          ? Result.succeed(schema(request.dataSourceId))
          : pending.promise,
    });
    await render(runtime);
    await click(CHOOSE_ARTICLES);
    await clickSave();
    expect(pageCreates(requests)).toHaveLength(1);
    await closePane();
    const before = schemaReads(requests).length;
    await settle(
      pending,
      Result.fail({ kind: "validation", propertyId: "removed" })
    );
    expect(schemaReads(requests)).toHaveLength(before);
  });

  it("does not warn about the token for a save that fails after the pane closed", async () => {
    const pending = deferred<unknown>();
    const { requests, runtime } = testRuntime({
      respond: (request) =>
        request.action === "notionGetDatabaseSchema"
          ? Result.succeed(schema(request.dataSourceId))
          : pending.promise,
    });
    await render(runtime);
    await click(CHOOSE_ARTICLES);
    await clickSave();
    expect(pageCreates(requests)).toHaveLength(1);
    await closePane();
    await runtime.storageLocalRemove("notionApiToken");
    await settle(pending, Result.fail({ kind: "token-missing" }));
    expect(notify.error).not.toHaveBeenCalled();
  });

  it("does not warn about the token for a form refresh that fails after the pane closed", async () => {
    const pending = deferred<unknown>();
    let reads = 0;
    const { runtime } = testRuntime({
      respond: (request) => {
        if (request.action !== "notionGetDatabaseSchema") {
          return Result.fail(FORBIDDEN);
        }
        reads += 1;
        return reads === 1
          ? Result.succeed(schema(request.dataSourceId))
          : pending.promise;
      },
    });
    await render(runtime);
    await click(CHOOSE_ARTICLES);
    await clickSave();
    await click("再試行");
    expect(reads).toBe(2);
    await closePane();
    await runtime.storageLocalRemove("notionApiToken");
    await settle(pending, Result.fail({ kind: "token-missing" }));
    expect(notify.error).not.toHaveBeenCalled();
  });

  it("sends nothing for a save whose pane closed while the token was being checked", async () => {
    const { requests, runtime } = testRuntime();
    const { gated, hold, release } = gatedRuntime(runtime);
    await render(gated);
    await click(CHOOSE_ARTICLES);
    hold();
    await clickSave();
    await closePane();
    await release();
    expect(pageCreates(requests)).toHaveLength(0);
  });

  it("does not read the schema for a form refresh whose pane closed while the form was being reloaded", async () => {
    const { requests, runtime } = testRuntime({
      respond: (request) =>
        request.action === "notionGetDatabaseSchema"
          ? Result.succeed(schema(request.dataSourceId))
          : Result.fail(FORBIDDEN),
    });
    const { gated, hold, release } = gatedRuntime(runtime);
    await render(gated);
    await click(CHOOSE_ARTICLES);
    await clickSave();
    hold();
    await click("再試行");
    await closePane();
    const before = schemaReads(requests).length;
    await release();
    expect(schemaReads(requests)).toHaveLength(before);
  });
});

describe("Notion clip form refresh", () => {
  it.each(["databaseId", "dataSourceId"] as const)(
    "rejects a schema response with a different %s",
    async (key) => {
      const { runtime } = testRuntime({
        respond: () =>
          Result.succeed({
            ...schema(),
            [key]: "00000000-0000-4000-8000-000000000099",
          }),
      });

      expect(await readNotionClipSchema(runtime, FORM)).toEqual(
        Result.fail({ kind: "invalid-response" })
      );
    }
  );

  function refreshRuntime(
    onRefresh: (
      runtime: PopupRuntime,
      request: Extract<NotionRequest, { action: "notionGetDatabaseSchema" }>
    ) => unknown
  ) {
    let reads = 0;
    const context: ReturnType<typeof testRuntime> = testRuntime({
      respond: (request) => {
        if (request.action !== "notionGetDatabaseSchema") {
          return Result.fail(FORBIDDEN);
        }
        reads += 1;
        return reads === 1
          ? Result.succeed(schema(request.dataSourceId))
          : onRefresh(context.runtime, request);
      },
    });
    return context;
  }

  async function openFailedClip(runtime: PopupRuntime) {
    await render(runtime);
    await click(CHOOSE_ARTICLES);
    await edit("Title", "更新前の入力");
    await clickSave();
  }

  it("shows the refresh failure and keeps the input when the schema cannot be read", async () => {
    const { requests, runtime } = refreshRuntime(() =>
      Result.fail({ kind: "network" })
    );
    await openFailedClip(runtime);
    expect(bodyText()).not.toContain(NETWORK_MESSAGE);
    await click("再試行");
    expect(bodyText()).toContain(NETWORK_MESSAGE);
    expect(getInput("Title").value).toBe("更新前の入力");
    expect(schemaReads(requests)).toHaveLength(2);
    expect(pageCreates(requests)).toHaveLength(1);
  });

  it("offers the refresh again after it failed", async () => {
    const { requests, runtime } = refreshRuntime(() =>
      Result.fail({ kind: "forbidden", status: 403 })
    );
    await openFailedClip(runtime);
    await click("再試行");
    await click("再試行");
    expect(schemaReads(requests)).toHaveLength(3);
    expect(getButton("再試行").disabled).toBe(false);
  });

  it("asks for the token when the refresh finds it missing", async () => {
    const { runtime } = refreshRuntime(async (context) => {
      await context.storageLocalRemove("notionApiToken");
      return Result.fail({ kind: "token-missing" });
    });
    await openFailedClip(runtime);
    expect(notify.error).not.toHaveBeenCalled();
    await click("再試行");
    expect(notify.error).toHaveBeenCalledWith(
      expect.objectContaining({ title: TOKEN_MISSING })
    );
  });

  it("stops the refresh without reading the schema when the form no longer exists", async () => {
    const { requests, runtime } = refreshRuntime(() =>
      Result.succeed(schema())
    );
    await openFailedClip(runtime);
    await runtime.storageLocalSet({ notionForms: [] });
    await click("再試行");
    expect(schemaReads(requests)).toHaveLength(1);
    expect(getInput("Title").value).toBe("更新前の入力");
    expect(bodyText()).toContain("フォームが変更されました");
  });
});

describe("Notion clip save during a connection change", () => {
  const STALE_CONNECTION =
    "Notion の接続が変わりました。保存先を再取得してください。";
  const UNKNOWN_OUTCOME =
    "保存結果は不明です。再度保存する前に Notion で確認してください。";

  it("discards a save whose token was replaced while it was being checked, tells the user, and saves after the connection settled", async () => {
    const { requests, runtime } = testRuntime();
    const { gated, hold, release } = gatedRuntime(runtime);
    await render(gated);
    await click(CHOOSE_ARTICLES);
    await edit("Title", "接続変更中の入力");
    hold();
    await clickSave();
    await replaceToken(gated, "ntn_replaced_during_save");
    await release();
    expect(pageCreates(requests)).toHaveLength(0);
    expect(getInput("Title").value).toBe("接続変更中の入力");
    expect(bodyText()).toContain(STALE_CONNECTION);
    expect(saveButton().getAttribute("aria-disabled")).not.toBe("true");
    await clickSave();
    expect(pageCreates(requests)).toHaveLength(1);
    expect(pageCreates(requests)[0]).toMatchObject({
      title: "接続変更中の入力",
    });
  });

  it("keeps the unknown outcome of an earlier save when a resend is discarded because the token was replaced", async () => {
    const { requests, runtime } = testRuntime({
      respond: (request) =>
        request.action === "notionGetDatabaseSchema"
          ? Result.succeed(schema(request.dataSourceId))
          : Result.fail({ kind: "unknown-outcome" }),
    });
    const { gated, hold, release } = gatedRuntime(runtime);
    await render(gated, "options");
    await click(CHOOSE_ARTICLES);
    await edit("Title", "送信した記事");
    await clickSave();
    expect(pageCreates(requests)).toHaveLength(1);
    expect(bodyText()).toContain(UNKNOWN_OUTCOME);
    hold();
    await click("未作成を確認して再送");
    await replaceToken(gated, "ntn_replaced_during_resend");
    await release();
    expect(pageCreates(requests)).toHaveLength(1);
    expect(bodyText()).toContain(UNKNOWN_OUTCOME);
    expect(bodyText()).not.toContain(STALE_CONNECTION);
  });
});

describe("Notion clip restart with the latest form", () => {
  const LATEST: NotionForm = { ...FORM, revision: 2 };

  it("replaces the resend instructions when the form changes after an unknown outcome", async () => {
    const { requests, runtime } = testRuntime({
      respond: (request) =>
        request.action === "notionGetDatabaseSchema"
          ? Result.succeed(schema(request.dataSourceId))
          : Result.fail({ kind: "unknown-outcome" }),
    });
    await render(runtime, "options");
    await click(CHOOSE_ARTICLES);
    await clickSave();
    const instructions =
      "見つかったら「保存済みとして戻る」を選んでください。重複防止のため、なければ再送できます。";
    const recovery =
      "この画面からは再送できません。設定やフォームを見直し、元の保存先に記事がないことを確かめてから保存し直してください。";
    expect(getButton("未作成を確認して再送").disabled).toBe(false);
    expect(bodyText()).toContain(instructions);
    expect(bodyText()).not.toContain(recovery);

    await publishRevision(runtime, LATEST);

    expect(getButton("未作成を確認して再送").disabled).toBe(true);
    expect(getButton("保存済みとして戻る").disabled).toBe(false);
    const text = bodyText();
    expect(text).not.toContain(instructions);
    expect(text).toContain(recovery);
    expect(text.indexOf(recovery)).toBeLessThan(
      text.indexOf("未作成を確認して再送")
    );
    expect(pageCreates(requests)).toHaveLength(1);
  });

  it("saves against the latest revision when the user clips again", async () => {
    const { requests, runtime } = testRuntime();
    await render(runtime);
    await click(CHOOSE_ARTICLES);
    await clickSave();
    await publishRevision(runtime, LATEST);
    await click("クリップ画面に戻る");
    await clickSave();
    expect(pageCreates(requests).map(({ revision }) => revision)).toEqual([
      1, 2,
    ]);
  });

  it("saves against the latest revision when the load is retried", async () => {
    let reads = 0;
    const { requests, runtime } = testRuntime({
      respond: (request) => {
        if (request.action === "notionGetDatabaseSchema") {
          reads += 1;
          return reads === 1
            ? Result.fail({ kind: "network" })
            : Result.succeed(schema(request.dataSourceId));
        }
        return Result.succeed(PAGE);
      },
    });
    await render(runtime);
    await click(CHOOSE_ARTICLES);
    expect(bodyText()).toContain(NETWORK_MESSAGE);
    await publishRevision(runtime, LATEST);
    await click("再試行");
    await clickSave();
    expect(pageCreates(requests).map(({ revision }) => revision)).toEqual([2]);
  });
});

describe("Notion clip load when the token disappears", () => {
  function runtimeLosingToken() {
    const context: ReturnType<typeof testRuntime> = testRuntime({
      respond: async (request) => {
        if (request.action !== "notionGetDatabaseSchema") {
          return Result.succeed(PAGE);
        }
        await context.runtime.storageLocalRemove("notionApiToken");
        return Result.fail({ kind: "token-missing" });
      },
    });
    return context;
  }

  it("asks for the token once when the user picked the form", async () => {
    const { runtime } = runtimeLosingToken();
    await render(runtime);
    await click(CHOOSE_ARTICLES);
    expect(notify.error).toHaveBeenCalledTimes(1);
    expect(notify.error).toHaveBeenCalledWith(
      expect.objectContaining({ title: TOKEN_MISSING })
    );
    expect(dom.window.document.querySelector("input")).toBeNull();
  });

  it("stays quiet when the direct clip opened the form by itself", async () => {
    const { runtime } = runtimeLosingToken();
    await renderDirect(runtime);
    expect(notify.error).not.toHaveBeenCalled();
    expect(bodyText()).toContain(TOKEN_MISSING);
    expect(dom.window.document.querySelector("input")).toBeNull();
  });
});

describe("Notion clip option creation that finishes after the save", () => {
  const TAGS_FORM: NotionForm = {
    ...FORM,
    defaults: [
      ...FORM.defaults,
      { propertyId: "tags", type: "multi_select", value: ["keep"] },
    ],
  };
  const TAG_COLUMNS: NotionDatabaseSchema["properties"] = [
    { id: "title", name: "Title", type: "title" },
    {
      id: "tags",
      name: "タグ",
      options: [{ id: "keep", name: "残すタグ" }],
      type: "multi_select",
    },
  ];

  async function typeInto(label: string, text: string) {
    const input = getInput(label);
    await act(async () => {
      input.focus();
      Object.getOwnPropertyDescriptor(
        dom.window.HTMLInputElement.prototype,
        "value"
      )?.set?.call(input, text);
      input.dispatchEvent(
        new dom.window.InputEvent("input", {
          bubbles: true,
          data: text,
          inputType: "insertText",
        })
      );
      await flush(dom.window);
    });
  }

  it("leaves the saved page on screen when the created option arrives afterwards", async () => {
    const creation = deferred<unknown>();
    const { requests, runtime } = testRuntime({
      forms: [TAGS_FORM],
      respond: (request) => {
        if (request.action === "notionGetDatabaseSchema") {
          return Result.succeed({
            databaseId: DATABASE,
            dataSourceId: request.dataSourceId,
            properties: TAG_COLUMNS,
          });
        }
        return request.action === "notionCreateOption"
          ? creation.promise
          : Result.succeed(PAGE);
      },
    });
    await render(runtime);
    await click(CHOOSE_ARTICLES);
    await typeInto("タグ", "新タグ");
    await act(async () => {
      getInput("タグ").dispatchEvent(
        new dom.window.KeyboardEvent("keydown", {
          bubbles: true,
          cancelable: true,
          key: "Enter",
        })
      );
      await flush(dom.window);
    });
    await click("追加する");
    await clickSave();
    expect(heading()).toBe("Notion に保存しました");
    await settle(
      creation,
      Result.succeed({
        optionId: "created-option-id",
        properties: TAG_COLUMNS,
      })
    );
    expect(heading()).toBe("Notion に保存しました");
    expect(pageCreates(requests)).toHaveLength(1);
  });
});

describe("Notion clip save method", () => {
  const WEBPAGE_FORM: NotionForm = { ...FORM, clipAction: "webpage-content" };

  it("reads the body again when Save Webpage is chosen after a failed read", async () => {
    const read = vi
      .fn<PopupRuntime["readNotionArticleContent"]>()
      .mockResolvedValueOnce(Result.fail("unavailable"))
      .mockResolvedValue(Result.succeed({ blocks: [], truncated: false }));
    const { runtime } = testRuntime({
      forms: [WEBPAGE_FORM],
      readContent: read,
      respond: (request) =>
        request.action === "notionGetDatabaseSchema"
          ? Result.succeed(schema())
          : Result.succeed(PAGE),
    });
    await render(runtime);
    await click(CHOOSE_ARTICLES);
    expect(bodyText()).toContain("本文を読み取れませんでした。");
    await chooseClipAction("リンクのみ");
    expect(read).toHaveBeenCalledTimes(1);
    await chooseClipAction("Web ページ");
    expect(read).toHaveBeenCalledTimes(2);
    expect(bodyText()).not.toContain("本文を読み取れませんでした。");
  });
});
