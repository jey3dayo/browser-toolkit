import { describe, expect, it } from "vitest";
import { createNotionClipDraft } from "@/popup/panes/notion/notionClipInput";
import type { NotionDatabaseSchema, NotionForm } from "@/schemas/notion";

const DATABASE = "00000000-0000-4000-8000-000000000001";
const SOURCE = "00000000-0000-4000-8000-000000000002";
const PAGE_URL = "https://example.test/article";

const form: NotionForm = {
  clipAction: "bookmark",
  databaseId: DATABASE,
  dataSourceId: SOURCE,
  defaults: [],
  detectExistingPages: false,
  id: "00000000-0000-4000-8000-000000000004",
  revision: 1,
  schemaVersion: 2,
};
const schema: NotionDatabaseSchema = {
  databaseId: DATABASE,
  dataSourceId: SOURCE,
  properties: [{ id: "title", name: "Name", type: "title" }],
};

describe("title of the clip draft", () => {
  it("uses the page title when the tab has one", () => {
    expect(
      createNotionClipDraft(form, schema, { title: "Tab title", url: PAGE_URL })
        .input.title
    ).toBe("Tab title");
  });

  it("falls back to the page URL when the tab has no title", () => {
    expect(
      createNotionClipDraft(form, schema, { url: PAGE_URL }).input.title
    ).toBe(PAGE_URL);
  });

  it("keeps the form's own default title ahead of the URL", () => {
    const withDefault: NotionForm = {
      ...form,
      defaults: [{ propertyId: "title", type: "title", value: "Default" }],
    };
    expect(
      createNotionClipDraft(withDefault, schema, { url: PAGE_URL }).input.title
    ).toBe("Default");
  });

  it("falls back to the URL when the form's default title is only whitespace", () => {
    const blankDefault: NotionForm = {
      ...form,
      defaults: [{ propertyId: "title", type: "title", value: "   " }],
    };
    expect(
      createNotionClipDraft(blankDefault, schema, { url: PAGE_URL }).input.title
    ).toBe(PAGE_URL);
  });

  it("treats a whitespace-only default title as empty when there is no URL", () => {
    const blankDefault: NotionForm = {
      ...form,
      defaults: [{ propertyId: "title", type: "title", value: "   " }],
    };
    expect(
      createNotionClipDraft(blankDefault, schema, { hint: "readFailed" }).input
        .title
    ).toBe("");
  });

  it("falls back to the URL when the mapped source has no value", () => {
    const authorTitle: NotionForm = {
      ...form,
      fieldSources: [{ propertyId: "title", source: "author", type: "title" }],
    };
    expect(
      createNotionClipDraft(authorTitle, schema, { url: PAGE_URL }, {}).input
        .title
    ).toBe(PAGE_URL);
  });

  it("keeps the query, the fragment and the credentials of the URL out of the title", () => {
    const { input } = createNotionClipDraft(form, schema, {
      url: "https://user:pass@example.test/share?access_token=demo#private",
    });
    expect(input.title).toBe("https://example.test/share");
  });

  it("leaves the title empty when the URL cannot be parsed", () => {
    expect(
      createNotionClipDraft(form, schema, { url: "not a url" }).input.title
    ).toBe("");
  });

  it("leaves the title empty when the tab has neither title nor URL", () => {
    expect(
      createNotionClipDraft(form, schema, { hint: "readFailed" }).input.title
    ).toBe("");
  });
});
