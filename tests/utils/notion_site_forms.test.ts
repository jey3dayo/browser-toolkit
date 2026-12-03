import { describe, expect, it } from "vitest";
import {
  NOTION_SITE_FORMS_LIMIT,
  NOTION_SITE_HOST_MAX_LENGTH,
  type NotionSiteForm,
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

describe("recordNotionSiteForm", () => {
  it("keeps one entry per host and moves the updated one to the front", () => {
    const stored = [entry("a.test", 10), entry("b.test", 20, FORM_B)];
    expect(recordNotionSiteForm(stored, entry("a.test", 30, FORM_B))).toEqual([
      entry("a.test", 30, FORM_B),
      entry("b.test", 20, FORM_B),
    ]);
  });

  it("drops the least recently used host once the limit is exceeded", () => {
    const stored = Array.from({ length: NOTION_SITE_FORMS_LIMIT }, (_, index) =>
      entry(`host-${index}.test`, 100 + index)
    );
    const next = recordNotionSiteForm(stored, entry("new.test", 1000));
    expect(next).toHaveLength(NOTION_SITE_FORMS_LIMIT);
    expect(next[0]).toEqual(entry("new.test", 1000));
    expect(next.some(({ host }) => host === "host-0.test")).toBe(false);
    expect(next.some(({ host }) => host === "host-1.test")).toBe(true);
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
