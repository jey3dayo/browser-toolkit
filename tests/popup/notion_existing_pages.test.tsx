import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vite-plus/test";
import {
  contentBlockReason,
  type NotionContentReason,
} from "@/popup/panes/notion/NotionClipContent";
import { NotionExistingPagesNotice } from "@/popup/panes/notion/NotionExistingPages";
import {
  NO_CONTENT_PLAN,
  type NotionClipContentView,
} from "@/popup/panes/notion/notionClipPlan";

const noop = () => undefined;

const FOUND = {
  existing: [
    {
      pageId: "5d2c8f0e-4f4b-4c0f-9a53-1c0f6f1f3a11",
      title: "保存済みの記事",
      url: "https://www.notion.so/existing",
    },
  ],
  more: false,
};

function view(
  overrides: Partial<NotionClipContentView> &
    Pick<NotionClipContentView, "state">
): NotionClipContentView {
  return {
    action: "webpage-content",
    changeAction: noop,
    plan: { ...NO_CONTENT_PLAN, blocked: true, needsBody: true },
    reselect: noop,
    retry: noop,
    ...overrides,
  };
}

function notice(
  contentReason: NotionContentReason | undefined,
  found = FOUND,
  destinationUrl?: string
): string {
  return renderToStaticMarkup(
    <NotionExistingPagesNotice
      blocked
      bodyKept={false}
      busy={undefined}
      contentReason={contentReason}
      destinationUrl={destinationUrl}
      error={undefined}
      found={found}
      isActive={false}
      onBack={noop}
      onOpen={noop}
      onOpenDestination={noop}
      onOverwrite={noop}
      recovery={{ manageForms: noop, openTokenSettings: noop }}
    />
  );
}

describe("contentBlockReason", () => {
  it("is empty when the body is not needed or already loaded", () => {
    expect(
      contentBlockReason(
        view({
          action: "bookmark",
          plan: NO_CONTENT_PLAN,
          state: { status: "idle" },
        })
      )
    ).toBeUndefined();
    expect(
      contentBlockReason(
        view({
          plan: { ...NO_CONTENT_PLAN, needsBody: true },
          state: { blocks: [], status: "ready", truncated: false },
        })
      )
    ).toBeUndefined();
  });

  it("returns the editor's loading and failure reasons", () => {
    expect(contentBlockReason(view({ state: { status: "loading" } }))).toEqual({
      failed: false,
      key: "notionPane.content.loading",
    });
    expect(
      contentBlockReason(
        view({ state: { reason: "unavailable", status: "failed" } })
      )
    ).toEqual({ failed: true, key: "notionPane.content.unavailable" });
  });
});

describe("NotionExistingPagesNotice content reason", () => {
  it("shows the editor's loading reason while the body is loading", () => {
    const html = notice({ failed: false, key: "notionPane.content.loading" });

    expect(html).toContain("本文を読み込んでいます");
    expect(html).toContain('role="status"');
  });

  it("shows the editor's failure reason as an alert", () => {
    const html = notice({
      failed: true,
      key: "notionPane.content.unavailable",
    });

    expect(html).toContain("本文を読み取れませんでした。");
    expect(html).toContain('role="alert"');
  });

  it("falls back to the generic loading line without a content reason", () => {
    expect(notice(undefined)).toContain("読み込み中");
  });
});

describe("NotionExistingPagesNotice destinations", () => {
  it("offers to open only a Notion destination when there are more matches", () => {
    const found = { ...FOUND, more: true };
    const linkText = "Notion の保存先を開く";

    expect(
      notice(undefined, found, "https://www.notion.so/existing")
    ).toContain(linkText);
    expect(notice(undefined, found, "https://example.com/")).not.toContain(
      linkText
    );
    expect(notice(undefined, found, "javascript:")).not.toContain(linkText);
  });

  it("offers no overwrite when there is no existing page", () => {
    expect(notice(undefined, { existing: [], more: false })).toBe("");
  });
});
