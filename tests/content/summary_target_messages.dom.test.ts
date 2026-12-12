import { afterEach, describe, expect, it, vi } from "vitest";
import { createMessageListener } from "@/content/message-handlers";
import type { ContentRequest } from "@/content-script-messages";
import { isRecord } from "@/utils/guards";

const listener = createMessageListener({
  enableTableSort: vi.fn(),
  getOrCreateToastMount: () => Promise.resolve(null),
  getSearchBlocklistDiagnostics: () => ({ available: false }),
  showActionOverlay: vi.fn(),
  showNotification: vi.fn(),
  showQrCodeOverlay: vi.fn(),
});

function request(message: ContentRequest): unknown {
  const respond = vi.fn<(response: unknown) => void>();
  listener(message, {}, respond);
  expect(respond).toHaveBeenCalledOnce();
  return respond.mock.lastCall?.[0];
}

describe("summary document messages", () => {
  const initialUrl = location.href;

  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerText = "";
    history.replaceState(null, "", initialUrl);
  });

  it("uses the same document ID for the tracked target and metadata-only probe", () => {
    document.body.innerText = "Page text";
    const probe = request({ action: "getSummaryDocumentId" });
    expect(probe).toEqual({
      documentId: expect.any(String),
      url: location.href,
    });
    const response = request({
      action: "getSummaryTargetText",
      ignoreSelection: true,
      includeDocumentId: true,
    });

    expect(response).toEqual({
      documentId: isRecord(probe) ? probe.documentId : undefined,
      ok: true,
      target: {
        source: "page",
        text: "Page text",
        title: document.title,
        url: location.href,
      },
    });

    history.pushState(null, "", "?article=next");
    expect(request({ action: "getSummaryDocumentId" })).toEqual({
      documentId: isRecord(probe) ? probe.documentId : undefined,
      url: location.href,
    });
  });

  it("distinguishes a tracked read failure from empty text and keeps the legacy success response", () => {
    vi.spyOn(window, "getSelection").mockImplementation(() => {
      throw new Error("selection unavailable");
    });

    expect(
      request({ action: "getSummaryTargetText", includeDocumentId: true })
    ).toEqual({ ok: false });
    document.body.innerText = "Legacy text";
    expect(
      request({ action: "getSummaryTargetText", ignoreSelection: true })
    ).toEqual({
      source: "page",
      text: "Legacy text",
      title: document.title,
      url: location.href,
    });
  });
});
