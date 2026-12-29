import { describe, expect, it } from "vite-plus/test";
import {
  safeParseChatGptCredentials,
  safeParseChatGptSignInState,
} from "@/schemas/chatgpt";

const BASE = {
  accessToken: "access",
  clientId: "client",
  email: null,
  idToken: "id",
  refreshToken: "refresh",
  scope: "openid",
  subject: "subject",
};

describe("safeParseChatGptCredentials", () => {
  it("parses credentials with expiresAtMs", () => {
    const parsed = safeParseChatGptCredentials({ ...BASE, expiresAtMs: 123 });
    expect(parsed?.expiresAtMs).toBe(123);
  });

  it("maps the legacy expiresAt field to expiresAtMs", () => {
    const parsed = safeParseChatGptCredentials({ ...BASE, expiresAt: 456 });
    expect(parsed?.expiresAtMs).toBe(456);
  });

  it("prefers expiresAtMs when both fields are present", () => {
    const parsed = safeParseChatGptCredentials({
      ...BASE,
      expiresAt: 456,
      expiresAtMs: 789,
    });
    expect(parsed?.expiresAtMs).toBe(789);
  });

  it("rejects credentials without any expiry field", () => {
    expect(safeParseChatGptCredentials({ ...BASE })).toBeNull();
  });
});

describe("safeParseChatGptSignInState", () => {
  const pending = {
    clientId: null,
    nonce: "sample-nonce",
    state: "sample-state",
    status: "pending",
    tabId: 42,
    verifier: "sample-verifier",
  };
  const failed = { message: "Sign-in was cancelled", status: "failed" };

  it.each(["clientId", "nonce", "state", "tabId", "verifier"])(
    "rejects a pending state missing %s",
    (field) => {
      expect(
        safeParseChatGptSignInState({ ...pending, [field]: undefined })
      ).toBeNull();
    }
  );

  it("rejects a failed state without a message and unknown statuses", () => {
    expect(
      safeParseChatGptSignInState({ ...failed, message: undefined })
    ).toBeNull();
    expect(
      safeParseChatGptSignInState({ ...pending, status: "complete" })
    ).toBeNull();
  });
});
