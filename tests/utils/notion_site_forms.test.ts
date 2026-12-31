import { safeParse } from "valibot";
import { describe, expect, it } from "vite-plus/test";
import {
  NOTION_SITE_FORMS_LIMIT,
  NOTION_SITE_HOST_MAX_LENGTH,
  type NotionSiteForm,
  NotionSiteFormsSchema,
} from "@/schemas/notion";
import {
  notionSiteFormId,
  notionSiteHost,
  recordNotionSiteForm,
} from "@/utils/notion_site_forms";

const FORM_A = "b7c65d60-0c76-4482-b715-2a42e98070fe";
const FORM_B = "eccd903e-f9c8-4398-92d4-6953a22f27a2";

function entry(host: string, usedAt: number, formId = FORM_A): NotionSiteForm {
  return { formId, host, usedAt };
}

describe("notionSiteHost", () => {
  it("lowercases the hostname of http and https pages, ignoring path, query and port", () => {
    expect(
      notionSiteHost("https://Shop.Example.TEST:8443/item/1?x=1#top")
    ).toBe("shop.example.test");
    expect(notionSiteHost("http://example.test/")).toBe("example.test");
  });

  it("records nothing for a hostname the stored record would reject on the next read", () => {
    const label = "a".repeat(63);
    const longHost = `${[label, label, label, label].join(".")}.test`;
    expect(longHost.length).toBeGreaterThan(NOTION_SITE_HOST_MAX_LENGTH);
    expect(notionSiteHost(`https://${longHost}/`)).toBeUndefined();
  });

  it("keeps subdomains apart", () => {
    expect(notionSiteHost("https://www.example.test/")).not.toBe(
      notionSiteHost("https://example.test/")
    );
  });

  it.each([
    "chrome://extensions",
    "chrome-extension://abc/popup.html",
    "file:///Users/me/note.html",
    "about:blank",
    "ftp://example.test/",
    "not a url",
    "",
    undefined,
  ])("records nothing for %s", (url) => {
    expect(notionSiteHost(url)).toBeUndefined();
  });
});

describe("notionSiteHost with unusual hosts", () => {
  it("keeps only the bare hostname, dropping credentials and port", () => {
    expect(notionSiteHost("https://user:pw@b.test:8443/p?q=1")).toBe("b.test");
  });

  it("accepts an IPv4 host and an internationalized host in its ASCII form", () => {
    expect(notionSiteHost("http://192.168.0.10:3000/")).toBe("192.168.0.10");
    expect(notionSiteHost("https://日本語.example/")).toBe(
      "xn--wgv71a119e.example"
    );
  });

  it.each(["http://[::1]/", "http://[2001:db8::1]:8080/"])(
    "records nothing for the IPv6 literal %s",
    (url) => {
      expect(notionSiteHost(url)).toBeUndefined();
    }
  );
});

describe("stored site forms", () => {
  const parse = (host: string) =>
    safeParse(NotionSiteFormsSchema, [{ formId: FORM_A, host, usedAt: 1 }])
      .success;

  it.each([
    "b.test",
    "localhost",
    "192.168.0.10",
    "xn--wgv71a119e.example",
    "my_site.b-test.example",
  ])("accepts the bare lowercase hostname %s", (host) => {
    expect(parse(host)).toBe(true);
  });

  it.each([
    "https://b.test/private?token=demo",
    "b.test/path",
    "b.test?x=1",
    "user@b.test",
    "b.test:8443",
    "B.test",
    "[::1]",
    "",
    ".b.test",
    "b..test",
    "b.test.",
    "b test",
    "999.999.999.999",
    "0x7f.1",
  ])("rejects %j so the whole record reads as empty", (host) => {
    expect(parse(host)).toBe(false);
  });
});

describe("recordNotionSiteForm", () => {
  it("keeps one entry per host and moves the updated one to the front", () => {
    const stored = [entry("a.test", 10), entry("b.test", 20, FORM_B)];
    expect(recordNotionSiteForm(stored, entry("a.test", 30, FORM_B))).toEqual([
      entry("a.test", 30, FORM_B),
      entry("b.test", 20, FORM_B),
    ]);
  });

  it("drops the least recently recorded host once the limit is exceeded", () => {
    const stored = Array.from({ length: NOTION_SITE_FORMS_LIMIT }, (_, index) =>
      entry(`host-${index}.test`, 1000 - index)
    );
    const next = recordNotionSiteForm(stored, entry("new.test", 2000));
    expect(next).toHaveLength(NOTION_SITE_FORMS_LIMIT);
    expect(next[0]).toEqual(entry("new.test", 2000));
    const last = NOTION_SITE_FORMS_LIMIT - 1;
    expect(next.some(({ host }) => host === `host-${last}.test`)).toBe(false);
    expect(next.some(({ host }) => host === `host-${last - 1}.test`)).toBe(
      true
    );
  });

  it("keeps the newest record even when the clock has gone back since the stored ones", () => {
    const stored = Array.from({ length: NOTION_SITE_FORMS_LIMIT }, (_, index) =>
      entry(`host-${index}.test`, 9_000_000 - index)
    );
    const next = recordNotionSiteForm(stored, entry("new.test", 5));
    expect(next[0]).toEqual(entry("new.test", 5));
    expect(next).toHaveLength(NOTION_SITE_FORMS_LIMIT);
  });

  it("does not mutate the stored entries", () => {
    const stored = [entry("a.test", 10)];
    recordNotionSiteForm(stored, entry("b.test", 20));
    expect(stored).toEqual([entry("a.test", 10)]);
  });
});

describe("notionSiteFormId", () => {
  it("finds the form for the host and nothing for another host or no host", () => {
    const stored = [entry("a.test", 10, FORM_B)];
    expect(notionSiteFormId(stored, "a.test")).toBe(FORM_B);
    expect(notionSiteFormId(stored, "b.test")).toBeUndefined();
    expect(notionSiteFormId(stored, null)).toBeUndefined();
    expect(notionSiteFormId(stored, undefined)).toBeUndefined();
  });
});
