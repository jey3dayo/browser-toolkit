import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { createMessageListener } from "@/content/message-handlers";
import type { ContentRequest } from "@/content-script-messages";
import { t } from "@/i18n";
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
      type: "Success",
      value: { documentId: expect.any(String), url: location.href },
    });
    const identity = isRecord(probe) ? probe.value : undefined;
    const documentId = isRecord(identity) ? identity.documentId : undefined;
    const response = request({
      action: "getSummaryTargetText",
      ignoreSelection: true,
      includeDocumentId: true,
    });

    expect(response).toEqual({
      type: "Success",
      value: {
        documentId,
        target: {
          source: "page",
          text: "Page text",
          title: document.title,
          url: location.href,
        },
      },
    });

    history.pushState(null, "", "?article=next");
    expect(request({ action: "getSummaryDocumentId" })).toEqual({
      type: "Success",
      value: { documentId, url: location.href },
    });
  });

  it("distinguishes a tracked read failure from empty text and keeps the legacy success response", () => {
    vi.spyOn(window, "getSelection").mockImplementation(() => {
      throw new Error("selection unavailable");
    });

    expect(
      request({ action: "getSummaryTargetText", includeDocumentId: true })
    ).toEqual({
      error: "fetchFailed",
      type: "Failure",
    });

    expect(request({ action: "getSummaryTargetText" })).toMatchObject({
      source: "page",
      text: "",
      url: location.href,
    });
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

  it("normalizes page paragraphs and marks omitted text in an oversized summary target", () => {
    const heading = "Agenda";
    const tail = "This tail exceeds the summary budget";
    document.body.innerText = `  ${heading}\r\n\r\n\r\n${"x".repeat(70_000)}${tail}  `;

    const response = request({ action: "getSummaryTargetText" });

    expect(isRecord(response) && response.source).toBe("page");
    const text = isRecord(response) ? response.text : undefined;
    expect(text).toEqual(expect.stringContaining(`${heading}\n\nx`));
    expect(text).not.toEqual(expect.stringContaining(tail));
    expect(text).toEqual(
      expect.stringContaining(t("content.summaryTarget.omitted"))
    );
  });
});
