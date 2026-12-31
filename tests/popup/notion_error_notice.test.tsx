import { renderToStaticMarkup } from "react-dom/server";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vite-plus/test";
import {
  NotionErrorNotice,
  NotionRefusal,
} from "@/popup/panes/notion/NotionErrorNotice";
import { NotionRecovery } from "@/popup/panes/notion/NotionRecovery";
import type { NotionError } from "@/schemas/notion";

const NOW = new Date(2026, 11, 2, 14, 30, 0);
const noop = () => undefined;

function retryIn(seconds: number): string {
  return new Date(NOW.getTime() + seconds * 1000).toISOString();
}

function notice(error: NotionError): string {
  return renderToStaticMarkup(<NotionErrorNotice error={error} />);
}

function recovery(error: NotionError): string {
  return renderToStaticMarkup(
    <NotionRecovery
      error={error}
      manageForms={noop}
      openTokenSettings={noop}
      retry={noop}
    />
  );
}

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("Notion rate limit notice", () => {
  it("announces a limit that ends within a minute as a status with the seconds left", () => {
    const html = notice({ kind: "rate-limited", retryAt: retryIn(42) });

    expect(html).toContain('role="status"');
    expect(html).toContain("Notion の利用上限に達しました。");
    expect(html).toContain("約 42 秒後にお試しください。");
  });

  it("shows only the time of day when the limit lasts longer than a minute", () => {
    const html = notice({ kind: "rate-limited", retryAt: retryIn(600) });

    expect(html).toContain("14:40 以降にお試しください。");
    expect(html).not.toContain("秒後");
  });

  it("falls back to a general wait when the limit has no remaining time", () => {
    expect(notice({ kind: "overloaded" })).toContain(
      "Notion が混み合っています。"
    );
    expect(notice({ kind: "overloaded", retryAt: retryIn(-1) })).toContain(
      "時間をおいてお試しください。"
    );
  });

  it("says when the limit is shared across the workspace", () => {
    const html = notice({
      kind: "rate-limited",
      rateLimitReason: "public_api_space_request_rate_limit",
      retryAt: retryIn(90),
    });

    expect(html).toContain("Notion ワークスペース全体の利用上限に達しました。");
    expect(html).toContain("public_api_space_request_rate_limit");
  });

  it("keeps other errors as alerts without a wait", () => {
    const html = notice({ kind: "network" });

    expect(html).toContain('role="alert"');
    expect(html).not.toContain("お試しください");
  });
});

describe("Notion recovery for a rate limit", () => {
  it("offers a retry for a limit that waiting resolves", () => {
    expect(recovery({ kind: "rate-limited", retryAt: retryIn(42) })).toContain(
      "再試行"
    );
  });

  it("offers no retry and no wait when API access is blocked", () => {
    const html = recovery({
      kind: "rate-limited",
      rateLimitReason: "public_api_request_blocked",
      retryAt: retryIn(42),
    });

    expect(html).toContain('role="alert"');
    expect(html).toContain("Notion のサポートへお問い合わせください。");
    expect(html).not.toContain("再試行");
    expect(html).not.toContain("秒後");
  });
});

it("explains that a refused retry shares the workspace limit across integrations", () => {
  const html = renderToStaticMarkup(
    <NotionRefusal
      error={{
        kind: "rate-limited",
        rateLimitReason: "public_api_space_request_rate_limit",
      }}
    />
  );

  expect(html).toContain("今回は再送できませんでした");
  expect(html).toContain("各連携の利用分は合算されます");
});
