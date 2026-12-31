import { Result } from "@praha/byethrow";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vite-plus/test";
import { createChromeStub } from "../helpers/chromeStub";

describe("background: runtime unknown action handling", () => {
  let listeners: Array<(...args: unknown[]) => unknown>;

  beforeEach(() => {
    vi.resetModules();
    listeners = [];
    vi.stubGlobal("chrome", createChromeStub({ listeners }));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it.each([
    null,
    123,
    {},
    { action: "toString" },
    { action: "__proto__" },
    { action: "constructor" },
    { action: "definitelyNotARealAction" },
  ])(
    "rejects an unsupported runtime message synchronously: %j",
    async (message) => {
      const { registerRuntimeMessageHandlers } = await import(
        "@/background/runtime"
      );

      registerRuntimeMessageHandlers();
      expect(listeners).toHaveLength(1);
      const [listener] = listeners;

      const sendResponse = vi.fn();
      const returnValue = listener(message, {}, sendResponse);

      expect(sendResponse).toHaveBeenCalledTimes(1);
      const [response] = sendResponse.mock.calls[0];
      expect(Result.isFailure(response)).toBe(true);
      expect(returnValue).toBe(false);
    }
  );
});
