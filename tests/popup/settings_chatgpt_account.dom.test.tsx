import { Result } from "@praha/byethrow";
import { act, createElement, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SettingsPane } from "@/popup/panes/SettingsPane";
import { SettingsChatGptAccountSection } from "@/popup/panes/settings/SettingsChatGptAccountSection";
import {
  type UseChatGptAccount,
  useChatGptAccount,
} from "@/popup/panes/settings/useChatGptAccount";
import type { PopupPaneBaseProps } from "@/popup/panes/types";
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

function buildProps(runtime: PopupRuntime): PopupPaneBaseProps {
  return {
    notify: { error: vi.fn(), info: vi.fn(), success: vi.fn() },
    runtime,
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
        handlers.signOut?.() ?? Result.succeed({ revokeConfirmed: true })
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

  it("signedOut: 説明と primary ボタンだけを描画し、legend と同じ見出しを重ねない", async () => {
    const bg = backgroundFor({ authState: () => Result.succeed(SIGNED_OUT) });
    const container = await mountSection(
      buildRuntime({ sendMessageToBackground: bg.send })
    );
    const status = query(container, "chatgpt-status");
    expect(status.getAttribute("aria-live")).toBe("polite");
    expect(status.querySelector(".chatgpt-account-title")).toBeNull();
    expect(status.textContent).toContain("ChatGPT（Plus / Pro）の利用枠");
    expect(query(container, "chatgpt-sign-in").textContent).toBe(
      "ChatGPT で続行"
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

  it("failed: errorMessage と再サインインを描画する", async () => {
    const bg = backgroundFor({
      authState: () =>
        Result.succeed({
          email: null,
          errorMessage: "認可に失敗しました",
          status: "failed" as const,
        }),
    });
    const container = await mountSection(
      buildRuntime({ sendMessageToBackground: bg.send })
    );
    expect(query(container, "chatgpt-status").textContent).toContain(
      "認可に失敗しました"
    );
    expect(query(container, "chatgpt-sign-in").textContent).toBe(
      "もう一度サインイン"
    );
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

  it("接続テストは token なしの testAiToken を送り、成功を通知する", async () => {
    const bg = backgroundFor({
      authState: () =>
        Result.succeed({
          email: null,
          errorMessage: null,
          status: "signedIn" as const,
        }),
    });
    const props = buildProps(
      buildRuntime({ sendMessageToBackground: bg.send })
    );
    const container = await render(
      createElement(SettingsChatGptAccountSection, props)
    );
    await act(async () => {
      query(container, "chatgpt-test").click();
      await flush(setTimeout);
    });
    expect(bg.sent).toContainEqual({
      action: "testAiToken",
      provider: "chatgpt",
    });
    expect(props.notify.success).toHaveBeenCalledWith(
      "ChatGPT プランの接続を確認しました。"
    );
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

  it.each(
    ["sign-out", "account change", "token refresh"].flatMap((change) =>
      [true, false].map((pending) => ({ change, pending }))
    )
  )(
    "updates the connection result after $change (pending: $pending)",
    async ({ change, pending }) => {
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
      expect(status?.textContent).toContain("ChatGPT プランの接続を確認中");
      expect(button.disabled).toBe(false);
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
      ).toHaveLength(1);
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
      await act(async () => refreshedAuth.resolve(Result.succeed(auth)));

      expect(status?.textContent).toBe(
        change === "token refresh" ? successText : ""
      );
      if (change === "sign-out") {
        expect(query(container, "chatgpt-sign-in")).toBeTruthy();
      } else if (change === "account change") {
        expect(authStatus.textContent).toContain("new@example.test");
        expect(button.disabled).toBe(false);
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
