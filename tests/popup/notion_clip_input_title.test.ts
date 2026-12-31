import { describe, expect, it } from "vite-plus/test";
import {
  createNotionClipDraft,
  updateNotionClipSchema,
} from "@/popup/panes/notion/notionClipInput";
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
  it("normalizes title line breaks and truncates before splitting an emoji", () => {
    const rest = "a".repeat(1995);
    const { input } = createNotionClipDraft(form, schema, {
      title: `A\r\nB ${rest}😀tail`,
      url: PAGE_URL,
    });

    expect(input.title).toBe(`A B ${rest}`);
  });

  it("leaves the title blank when its mapping points to a deleted column", () => {
    const staleMapping: NotionForm = {
      ...form,
      fieldSources: [
        { propertyId: "old-title", source: "author", type: "title" },
      ],
    };
    const { input } = createNotionClipDraft(
      staleMapping,
      schema,
      { title: "Article", url: PAGE_URL },
      { author: "Author" }
    );

    expect(input.title).toBe("");
  });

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

describe("updating a clip draft after a form or schema change", () => {
  it("clears a draft cover when the form no longer saves a cover", () => {
    const coverUrl = "https://images.example.test/article.jpg";
    const draft = createNotionClipDraft(
      { ...form, coverSource: "main-image" },
      schema,
      { title: "Article", url: PAGE_URL },
      { images: { "main-image": coverUrl } }
    );

    expect(draft.input.coverUrl).toBe(coverUrl);
    expect(
      updateNotionClipSchema(draft, form, schema).input.coverUrl
    ).toBeUndefined();
  });

  it("flags the new title column for review when the title column changes", () => {
    const draft = createNotionClipDraft(form, schema, {
      title: "Article",
      url: PAGE_URL,
    });
    const updated = updateNotionClipSchema(draft, form, {
      ...schema,
      properties: [{ id: "replacement", name: "Headline", type: "title" }],
    });

    expect(updated.review.get("replacement")).toEqual({
      kind: "column",
      name: "Headline",
    });
  });
});
