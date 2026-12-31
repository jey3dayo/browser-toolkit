import { Result } from "@praha/byethrow";
import { act, createElement, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { uninstrumentedUserEvent } from "storybook/test";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { t } from "@/i18n";
import { SettingsPane } from "@/popup/panes/SettingsPane";
import { SettingsChatGptAccountSection } from "@/popup/panes/settings/SettingsChatGptAccountSection";
import {
  type UseChatGptAccount,
  useChatGptAccount,
} from "@/popup/panes/settings/useChatGptAccount";
import type { ChatGptAuthState, PopupRuntime } from "@/popup/runtime";
import type { ChatGptCredentials } from "@/schemas/chatgpt";
import { flush } from "../helpers/async";

(
  globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

type StorageListener = (
  changes: Record<string, unknown>,
  areaName: string
) => void;

const SIGNED_OUT: ChatGptAuthState = {
  email: null,
  errorMessage: null,
  status: "signedOut",
};

function buildRuntime(overrides: Partial<PopupRuntime> = {}): PopupRuntime {
  return {
    diagnoseFocusOverride: async () =>
      Result.succeed({
        hasFocus: true,
        hidden: false,
        markerPresent: false,
        visibilityState: "visible",
      }),
    getActiveTab: async () => Result.succeed(null),
    getActiveTabId: async () => Result.succeed(1),
    getSearchResultTabId: async () => Result.succeed(1),
    isExtensionPage: true,
    matchesFocusOverridePatterns: () => false,
    openOptionsPane: async () => Result.succeed(),
    openUrl: () => {},
    reloadTab: async () => Result.succeed(),
    sendMessageToBackground: async () => Result.succeed({}),
    sendMessageToTab: async () => Result.succeed({}),
    storageLocalGet: async () => Result.succeed({}),
    storageLocalRemove: async () => Result.succeed(),
    storageLocalSet: async () => Result.succeed(),
    storageSyncGet: async () => Result.succeed({}),
    storageSyncSet: async () => Result.succeed(),
    ...overrides,
  };
}

function buildProps(runtime: PopupRuntime) {
  return {
    notify: { error: vi.fn(), info: vi.fn(), success: vi.fn() },
    runtime,
    testConnection: vi.fn(async () => {}),
  };
}

type Handlers = {
  authState: () => unknown;
  signIn?: () => unknown | Promise<unknown>;
  signOut?: () => unknown;
  testAiToken?: () => unknown;
};

function backgroundFor(handlers: Handlers) {
  const sent: unknown[] = [];
  function send<TRequest, TResponse>(
    message: TRequest
  ): Promise<Result.Result<TResponse, string>>;
  async function send(
    message: unknown
  ): Promise<Result.Result<unknown, string>> {
    sent.push(message);
    const action =
      typeof message === "object" && message !== null && "action" in message
        ? message.action
        : null;
    if (action === "chatgptAuthState") {
      return Result.succeed(await handlers.authState());
    }
    if (action === "chatgptSignIn") {
      return Result.succeed((await handlers.signIn?.()) ?? Result.succeed({}));
    }
    if (action === "chatgptSignOut") {
      return Result.succeed(
        (await handlers.signOut?.()) ??
          Result.succeed({ revokeConfirmed: true })
      );
    }
    if (action === "testAiToken") {
      return Result.succeed(
        (await handlers.testAiToken?.()) ?? Result.succeed({})
      );
    }
    return Result.fail("unexpected");
  }
  return { send, sent };
}

const mountedRoots: Root[] = [];

async function render(element: React.ReactElement): Promise<HTMLDivElement> {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  mountedRoots.push(root);
  await act(async () => {
    root.render(element);
    await flush(setTimeout);
  });
  return container;
}

function mountSection(runtime: PopupRuntime): Promise<HTMLDivElement> {
  return render(
    createElement(SettingsChatGptAccountSection, buildProps(runtime))
  );
}

function query(container: HTMLElement, testId: string): HTMLButtonElement {
  const el = container.querySelector<HTMLButtonElement>(
    `[data-testid="${testId}"]`
  );
  if (!el) {
    throw new Error(`missing ${testId}`);
  }
  return el;
}

describe("SettingsChatGptAccountSection", () => {
  afterEach(async () => {
    await act(async () => {
      for (const root of mountedRoots.splice(0)) {
        root.unmount();
      }
      await flush(setTimeout);
    });
    document.body.innerHTML = "";
    vi.unstubAllGlobals();
  });

  it("rejects direct account actions while settings are unavailable", async () => {
    const bg = backgroundFor({ authState: () => Result.succeed(SIGNED_OUT) });
    const props = buildProps(
      buildRuntime({ sendMessageToBackground: bg.send })
    );
    const accounts: UseChatGptAccount[] = [];
    function AccountProbe(): null {
      const account = useChatGptAccount({
        ...props,
        settingsUnavailable: true,
      });
      useEffect(() => {
        accounts.push(account);
      }, [account]);
      return null;
    }
    await render(createElement(AccountProbe));
    const account = accounts.at(-1);
    if (!account) {
      throw new Error("missing ChatGPT account state");
    }
    await act(async () => {
      await account.signIn();
      await account.signOut();
      await account.testConnection();
    });

    expect(bg.sent).toEqual([{ action: "chatgptAuthState" }]);
  });

  it("signedOut: legend と同じ見出しを重ねない", async () => {
    const bg = backgroundFor({ authState: () => Result.succeed(SIGNED_OUT) });
    const container = await mountSection(
      buildRuntime({ sendMessageToBackground: bg.send })
    );
    const legend = t("settings.chatgpt.legend");
    expect(container.textContent).toContain(legend);
    expect(query(container, "chatgpt-status").textContent).not.toContain(
      legend
    );
  });

  it("pending: 案内と再送ボタンを描画する", async () => {
    const bg = backgroundFor({
      authState: () =>
        Result.succeed({ ...SIGNED_OUT, status: "pending" as const }),
    });
    const container = await mountSection(
      buildRuntime({ sendMessageToBackground: bg.send })
    );
    expect(query(container, "chatgpt-status").textContent).toContain(
      "ブラウザでサインインを続けてください"
    );
    await act(async () => {
      query(container, "chatgpt-sign-in").click();
      await flush(setTimeout);
    });
    expect(bg.sent).toContainEqual({ action: "chatgptSignIn" });
  });

  it.each([
    { moveFocus: false, nextAction: "chatgpt-sign-in", status: "signedOut" },
    { moveFocus: false, nextAction: "chatgpt-test", status: "signedIn" },
    { moveFocus: true, nextAction: "chatgpt-test", status: "signedIn" },
    {
      moveFocus: false,
      nextAction: "chatgpt-retry-auth",
      status: "readFailed",
    },
  ])(
    "prevents repeated keys from activating another action after retry ($status, focus moved: $moveFocus)",
    async ({ status, nextAction, moveFocus }) => {
      const response =
        Promise.withResolvers<Result.Result<ChatGptAuthState, string>>();
      const authState = vi
        .fn(() => response.promise)
        .mockResolvedValueOnce(Result.fail("dummy state read failure"));
      const bg = backgroundFor({ authState });
      const props = buildProps(
        buildRuntime({ sendMessageToBackground: bg.send })
      );
      const container = await render(
        createElement(SettingsChatGptAccountSection, {
          ...props,
          actionRef: vi.fn(),
        })
      );
      const user = uninstrumentedUserEvent.setup();
      const retry = query(container, "chatgpt-retry-auth");
      retry.focus();
      await act(async () => user.keyboard("{Enter}"));

      expect(retry.getAttribute("aria-disabled")).toBe("true");
      expect(retry.disabled).toBe(false);
      expect(document.activeElement).toBe(retry);
      await act(async () => user.keyboard("{Enter>3/}[Space]"));
      expect(authState).toHaveBeenCalledTimes(2);

      const outside = document.createElement("button");
      if (moveFocus) {
        document.body.append(outside);
        outside.focus();
      }
      await act(async () => {
        response.resolve(
          status === "signedIn" || status === "signedOut"
            ? Result.succeed({ ...SIGNED_OUT, status })
            : Result.fail("dummy repeated read failure")
        );
        await flush(setTimeout);
      });

      const next = query(container, nextAction);
      expect(next.disabled).toBe(false);
      expect(next.getAttribute("aria-disabled")).not.toBe("true");
      let expectedFocus: HTMLElement = retry;
      if (status !== "readFailed") {
        await act(async () => user.keyboard("{Enter>3/}[Space]"));
        expectedFocus = query(container, "chatgpt-status");
      }
      expect(bg.sent).not.toContainEqual({ action: "chatgptSignIn" });
      expect(props.testConnection).not.toHaveBeenCalled();
      expect(document.activeElement).toBe(moveFocus ? outside : expectedFocus);
      if (status !== "readFailed") {
        expect(next).not.toBe(retry);
      }
    }
  );

  it("signedIn: email・補足・外部リンク・操作ボタンを描画し、email が null なら省略する", async () => {
    const bg = backgroundFor({
      authState: () =>
        Result.succeed({
          email: "user@example.com",
          errorMessage: null,
          status: "signedIn" as const,
        }),
    });
    const container = await mountSection(
      buildRuntime({ sendMessageToBackground: bg.send })
    );
    const status = query(container, "chatgpt-status");
    expect(status.textContent).toContain("ChatGPT プランを使用中");
    expect(status.textContent).toContain("user@example.com");
    const link = status.querySelector("a");
    expect(link?.getAttribute("href")).toBe(
      "https://chatgpt.com/settings/usage"
    );
    expect(link?.getAttribute("target")).toBe("_blank");
    expect(link?.getAttribute("rel")).toBe("noopener noreferrer");
    expect(query(container, "chatgpt-test")).not.toBeNull();
    expect(query(container, "chatgpt-sign-out")).not.toBeNull();

    const nullEmailBg = backgroundFor({
      authState: () =>
        Result.succeed({
          email: null,
          errorMessage: null,
          status: "signedIn" as const,
        }),
    });
    const nullEmailContainer = await mountSection(
      buildRuntime({ sendMessageToBackground: nullEmailBg.send })
    );
    const nullEmailStatus = query(nullEmailContainer, "chatgpt-status");
    expect(nullEmailStatus.textContent).toContain("ChatGPT プランを使用中");
    expect(nullEmailStatus.textContent).not.toContain("@");
  });

  it("不正な応答は握りつぶさず failed 表示にする", async () => {
    const bg = backgroundFor({
      authState: () => Result.succeed({ status: "bogus" }),
    });
    const container = await mountSection(
      buildRuntime({ sendMessageToBackground: bg.send })
    );
    expect(query(container, "chatgpt-status").textContent).toContain(
      "バックグラウンドの応答が不正です"
    );
  });

  it("続行押下で応答を待たず disabled になり chatgptSignIn を送る", async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const bg = backgroundFor({
      authState: () => Result.succeed(SIGNED_OUT),
      signIn: async () => {
        await gate;
        return Result.succeed({});
      },
    });
    const container = await mountSection(
      buildRuntime({ sendMessageToBackground: bg.send })
    );
    await act(async () => {
      query(container, "chatgpt-sign-in").click();
      await flush(setTimeout, 1);
    });
    const button = query(container, "chatgpt-sign-in");
    expect(button.disabled).toBe(true);
    expect(button.textContent).toBe("ブラウザを開いています…");
    expect(bg.sent).toContainEqual({ action: "chatgptSignIn" });
    await act(async () => {
      release();
      await flush(setTimeout);
    });
  });

  it("chatgptSignIn が失敗したら元に戻して error 通知する", async () => {
    const bg = backgroundFor({
      authState: () => Result.succeed(SIGNED_OUT),
      signIn: () => Result.fail("タブを開けません"),
    });
    const props = buildProps(
      buildRuntime({ sendMessageToBackground: bg.send })
    );
    const container = await render(
      createElement(SettingsChatGptAccountSection, props)
    );
    await act(async () => {
      query(container, "chatgpt-sign-in").click();
      await flush(setTimeout);
    });
    const button = query(container, "chatgpt-sign-in");
    expect(button.disabled).toBe(false);
    expect(button.textContent).toBe("ChatGPT で続行");
    expect(props.notify.error).toHaveBeenCalledWith("タブを開けません");
  });

  it("サインアウトで chatgptSignOut を送り、失効未確認なら注意文言を通知する", async () => {
    const bg = backgroundFor({
      authState: () =>
        Result.succeed({
          email: null,
          errorMessage: null,
          status: "signedIn" as const,
        }),
      signOut: () => Result.succeed({ revokeConfirmed: false }),
    });
    const props = buildProps(
      buildRuntime({ sendMessageToBackground: bg.send })
    );
    const container = await render(
      createElement(SettingsChatGptAccountSection, props)
    );
    await act(async () => {
      query(container, "chatgpt-sign-out").click();
      await flush(setTimeout);
    });
    expect(bg.sent).toContainEqual({ action: "chatgptSignOut" });
    expect(props.notify.success).toHaveBeenCalledWith(
      "サインアウトしました。OpenAI 側での失効は確認できなかったため、必要なら ChatGPT の設定から接続を解除してください。"
    );
  });

  it("サインアウト失敗を通知し、同じ操作を再試行できる", async () => {
    const message = "サインアウトできませんでした";
    const pending = Promise.withResolvers<Result.Result<never, string>>();
    const bg = backgroundFor({
      authState: () =>
        Result.succeed({ email: null, errorMessage: null, status: "signedIn" }),
      signOut: () => pending.promise,
    });
    const props = buildProps(
      buildRuntime({ sendMessageToBackground: bg.send })
    );
    const container = await render(
      createElement(SettingsChatGptAccountSection, props)
    );

    await act(async () => query(container, "chatgpt-sign-out").click());
    expect(query(container, "chatgpt-sign-out").disabled).toBe(true);

    await act(async () => pending.resolve(Result.fail(message)));

    expect(props.notify.error).toHaveBeenCalledWith(message);
    expect(props.notify.success).not.toHaveBeenCalled();
    expect(query(container, "chatgpt-sign-out").disabled).toBe(false);
  });

  it("storage 変更通知で状態を取り直し、無関係な変更は無視する", async () => {
    let listener: StorageListener | null = null;
    vi.stubGlobal("chrome", {
      storage: {
        onChanged: {
          addListener: (fn: StorageListener) => {
            listener = fn;
          },
          removeListener: () => {
            listener = null;
          },
        },
      },
    });
    let current: ChatGptAuthState = SIGNED_OUT;
    const bg = backgroundFor({ authState: () => Result.succeed(current) });
    const container = await mountSection(
      buildRuntime({ sendMessageToBackground: bg.send })
    );
    const countStateRequests = (): number =>
      bg.sent.filter(
        (m) =>
          typeof m === "object" &&
          m !== null &&
          "action" in m &&
          m.action === "chatgptAuthState"
      ).length;
    expect(countStateRequests()).toBe(1);

    current = {
      email: "a@example.com",
      errorMessage: null,
      status: "signedIn",
    };
    await act(async () => {
      listener?.({ chatgptSignIn: {} }, "local");
      listener?.({ other: {} }, "session");
      await flush(setTimeout);
    });
    expect(countStateRequests()).toBe(1);

    await act(async () => {
      listener?.({ chatgptCredentials: {} }, "local");
      await flush(setTimeout);
    });
    expect(countStateRequests()).toBe(2);
    expect(query(container, "chatgpt-status").textContent).toContain(
      "a@example.com"
    );

    current = SIGNED_OUT;
    await act(async () => {
      listener?.({ chatgptSignIn: {} }, "session");
      await flush(setTimeout);
    });
    expect(countStateRequests()).toBe(3);
  });

  it.each([
    { change: "sign-out", pending: true },
    { change: "account change", pending: false },
    { change: "account change", pending: false, readFails: true },
    { change: "token refresh", pending: true },
  ])(
    "updates the connection result after $change (pending: $pending, read fails: $readFails)",
    async ({ change, pending, readFails }) => {
      const listeners = new Set<StorageListener>();
      vi.stubGlobal("chrome", {
        storage: {
          onChanged: {
            addListener: (listener: StorageListener) => listeners.add(listener),
            removeListener: (listener: StorageListener) =>
              listeners.delete(listener),
          },
        },
      });
      const credentials: ChatGptCredentials = {
        accessToken: "dummy-access",
        clientId: "dummy-client",
        email: null,
        expiresAtMs: 0,
        idToken: "dummy-id",
        refreshToken: "dummy-refresh",
        scope: "openid",
        subject: "dummy-first-account",
      };
      let auth: ChatGptAuthState = {
        ...SIGNED_OUT,
        email: "old@example.test",
        status: "signedIn",
      };
      const refreshedAuth =
        Promise.withResolvers<Result.Result<ChatGptAuthState, string>>();
      let authResponse: unknown = Result.succeed(auth);
      const response = Promise.withResolvers<Result.Result<object, string>>();
      const bg = backgroundFor({
        authState: () => authResponse,
        testAiToken: () => response.promise,
      });
      const props = buildProps(
        buildRuntime({
          sendMessageToBackground: bg.send,
          storageLocalGet: async () =>
            Result.succeed({ aiProvider: "chatgpt" }),
        })
      );
      const container = await render(createElement(SettingsPane, props));
      const status = container.querySelector(
        '[data-section="token"] [role="status"]'
      );
      const successText = "ChatGPT プランの接続を確認しました。";
      const button = query(container, "chatgpt-test");
      act(() => {
        button.focus();
        button.click();
      });
      if (change === "sign-out") {
        expect(status?.textContent).toContain("ChatGPT プランの接続を確認中");
        expect(button.getAttribute("aria-disabled")).toBe("true");
        expect(document.activeElement).toBe(button);
        await act(async () => button.click());
        expect(
          bg.sent.filter(
            (message) =>
              typeof message === "object" &&
              message !== null &&
              "action" in message &&
              message.action === "testAiToken"
          )
        ).toEqual([{ action: "testAiToken", provider: "chatgpt" }]);
      }
      if (!pending) {
        await act(async () => response.resolve(Result.succeed({})));
        expect(status?.textContent).toBe(successText);
      }

      if (change === "sign-out") {
        auth = SIGNED_OUT;
      } else if (change === "account change") {
        auth = { ...auth, email: "new@example.test" };
      }
      const newValue =
        change === "sign-out"
          ? undefined
          : {
              ...credentials,
              accessToken: "dummy-replacement-access",
              subject:
                change === "account change"
                  ? "dummy-other-account"
                  : credentials.subject,
            };
      authResponse = refreshedAuth.promise;
      await act(async () => {
        for (const listener of listeners) {
          listener(
            { chatgptCredentials: { newValue, oldValue: credentials } },
            "local"
          );
        }
        await flush(setTimeout);
      });
      const authStatus = query(container, "chatgpt-status");
      if (change === "token refresh") {
        expect(authStatus.textContent).toContain("old@example.test");
      } else {
        expect(authStatus.textContent).toContain("確認中です");
        expect(authStatus.textContent).not.toContain("old@example.test");
        expect(button.disabled).toBe(true);
      }
      if (pending) {
        await act(async () => response.resolve(Result.succeed({})));
      }
      await act(async () =>
        refreshedAuth.resolve(
          readFails
            ? Result.fail("dummy state read failure")
            : Result.succeed(auth)
        )
      );
      if (readFails) {
        expect(authStatus.textContent).toContain(
          "アカウントの状態を確認できませんでした"
        );
        expect(
          container.querySelector('[data-testid="chatgpt-sign-in"]')
        ).toBeNull();
        authResponse = Result.succeed(auth);
        await act(async () => query(container, "chatgpt-retry-auth").click());
        expect(bg.sent.at(-1)).toEqual({ action: "chatgptAuthState" });
        expect(bg.sent).not.toContainEqual({ action: "chatgptSignIn" });
      }

      expect(status?.textContent).toBe(
        change === "token refresh" ? successText : ""
      );
      if (change === "sign-out") {
        expect(query(container, "chatgpt-sign-in")).toBeTruthy();
      } else if (change === "account change") {
        expect(authStatus.textContent).toContain("new@example.test");
        expect(query(container, "chatgpt-test").disabled).toBe(false);
      }
    }
  );
});

describe("SettingsPane switching to ChatGPT", () => {
  afterEach(async () => {
    await act(async () => {
      for (const root of mountedRoots.splice(0)) {
        root.unmount();
      }
      await flush(setTimeout);
    });
    document.body.innerHTML = "";
  });

  it("ChatGPT への切替時は API トークンを隠し、保存まで接続テストを止める", async () => {
    const tokenRead =
      Promise.withResolvers<
        Awaited<ReturnType<PopupRuntime["storageLocalGet"]>>
      >();
    const storageLocalGet = vi.fn<PopupRuntime["storageLocalGet"]>((keys) =>
      keys.length === 1
        ? tokenRead.promise
        : Promise.resolve(Result.succeed({ openaiApiToken: "dummy-openai" }))
    );
    const save = Promise.withResolvers<Result.Result<void, string>>();
    const bg = backgroundFor({
      authState: () =>
        Result.succeed({ email: null, errorMessage: null, status: "signedIn" }),
    });
    const props = buildProps(
      buildRuntime({
        sendMessageToBackground: bg.send,
        storageLocalGet,
        storageLocalSet: () => save.promise,
      })
    );
    const container = await render(createElement(SettingsPane, props));
    const token = container.querySelector<HTMLInputElement>(
      '[data-testid="ai-token"]'
    );
    expect(token?.value).toBe("dummy-openai");
    storageLocalGet.mockClear();
    const radio = container.querySelector<HTMLElement>(
      'input[type="radio"][value="chatgpt"]'
    );
    expect(radio).not.toBeNull();
    await act(async () => {
      radio?.click();
      await flush(setTimeout);
    });
    expect(container.querySelector('[data-testid="ai-token"]')).toBe(token);
    expect(token?.disabled).toBe(true);
    expect(token?.value).toBe("");
    expect(storageLocalGet).not.toHaveBeenCalled();
    expect(
      container.querySelector('[data-testid="chatgpt-status"]')
    ).toBeNull();

    await act(async () => {
      save.resolve(Result.succeed());
      await flush(setTimeout);
    });
    expect(container.querySelector('[data-testid="ai-token"]')).toBeNull();
    expect(query(container, "chatgpt-test").disabled).toBe(false);
    const usageLink = ".chatgpt-account-link";
    expect(container.querySelector(usageLink)).not.toBeNull();
    const openai = container.querySelector<HTMLInputElement>(
      'input[type="radio"][value="openai"]'
    );
    await act(async () => openai?.click());
    expect(
      container.querySelector('[data-testid="chatgpt-status"]')
    ).not.toBeNull();
    expect(container.querySelector(usageLink)).toBeNull();
    expect(query(container, "chatgpt-test").disabled).toBe(true);

    await act(async () => tokenRead.resolve(Result.fail("dummy read failure")));
    expect(container.querySelector(usageLink)).not.toBeNull();
    expect(query(container, "chatgpt-test").disabled).toBe(false);
  });
});

describe("SettingsChatGptAccountSection signedIn with errorMessage", () => {
  afterEach(async () => {
    await act(async () => {
      for (const root of mountedRoots.splice(0)) {
        root.unmount();
      }
      await flush(setTimeout);
    });
    document.body.innerHTML = "";
  });

  it("signedIn でも errorMessage を danger ヒントで併記し、操作ボタンを残す", async () => {
    const bg = backgroundFor({
      authState: () =>
        Result.succeed({
          email: "user@example.com",
          errorMessage: "再サインインに失敗しました",
          status: "signedIn" as const,
        }),
    });
    const container = await mountSection(
      buildRuntime({ sendMessageToBackground: bg.send })
    );
    const status = query(container, "chatgpt-status");
    expect(status.textContent).toContain("ChatGPT プランを使用中");
    const danger = status.querySelector(".hint--danger");
    expect(danger?.textContent).toBe("再サインインに失敗しました");
    expect(query(container, "chatgpt-test")).not.toBeNull();
    expect(query(container, "chatgpt-sign-out")).not.toBeNull();
  });
});
