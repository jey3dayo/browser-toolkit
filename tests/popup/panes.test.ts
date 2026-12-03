import { describe, expect, it } from "vitest";
import {
  canSurfaceRender,
  coercePaneId,
  getDefaultPane,
  getPaneSurface,
  getPaneSurfacePage,
  paneHashQuery,
  parsePaneHash,
  redirectPaneForSurface,
  resolvePaneIdForSurface,
} from "@/popup/panes";

describe("pane surfaces", () => {
  it("assigns the daily panes to the popup and the manage panes to the options page", () => {
    expect(getPaneSurface("pane-actions")).toBe("popup");
    expect(getPaneSurface("pane-calendar")).toBe("popup");
    expect(getPaneSurface("pane-create-link")).toBe("popup");
    expect(getPaneSurface("pane-home")).toBe("popup");
    expect(getPaneSurface("pane-search-blocklist")).toBe("popup");
    expect(getPaneSurface("pane-table")).toBe("popup");

    expect(getPaneSurface("pane-notion")).toBe("options");
    expect(getPaneSurface("pane-search-engines")).toBe("options");
    expect(getPaneSurface("pane-search-groups")).toBe("options");
    expect(getPaneSurface("pane-templates")).toBe("options");
    expect(getPaneSurface("pane-history")).toBe("options");
    expect(getPaneSurface("pane-settings")).toBe("options");
  });

  it("exposes the page that hosts each surface", () => {
    expect(getPaneSurfacePage("pane-actions")).toBe("popup.html");
    expect(getPaneSurfacePage("pane-settings")).toBe("options.html");
    expect(getPaneSurfacePage("pane-history")).toBe("options.html");
  });

  it("defines a default pane per surface", () => {
    expect(getDefaultPane("popup")).toBe("pane-home");
    expect(getDefaultPane("options")).toBe("pane-settings");
  });
});

describe("surface rendering scope", () => {
  it("keeps the popup limited to the daily panes", () => {
    expect(canSurfaceRender("popup", "pane-actions")).toBe(true);
    expect(canSurfaceRender("popup", "pane-table")).toBe(true);
    expect(canSurfaceRender("popup", "pane-home")).toBe(true);

    expect(canSurfaceRender("popup", "pane-notion")).toBe(false);
    expect(canSurfaceRender("popup", "pane-settings")).toBe(false);
    expect(canSurfaceRender("popup", "pane-history")).toBe(false);
    expect(canSurfaceRender("popup", "pane-templates")).toBe(false);
  });

  it("limits the options page to management panes", () => {
    expect(canSurfaceRender("options", "pane-actions")).toBe(false);
    expect(canSurfaceRender("options", "pane-calendar")).toBe(false);
    expect(canSurfaceRender("options", "pane-create-link")).toBe(false);
    expect(canSurfaceRender("options", "pane-home")).toBe(false);
    expect(canSurfaceRender("options", "pane-notion")).toBe(true);
    expect(canSurfaceRender("options", "pane-search-blocklist")).toBe(false);
    expect(canSurfaceRender("options", "pane-table")).toBe(false);
    expect(canSurfaceRender("options", "pane-search-engines")).toBe(true);
    expect(canSurfaceRender("options", "pane-search-groups")).toBe(true);
    expect(canSurfaceRender("options", "pane-templates")).toBe(true);
    expect(canSurfaceRender("options", "pane-history")).toBe(true);
    expect(canSurfaceRender("options", "pane-settings")).toBe(true);
  });
});

describe("pane hash parsing", () => {
  it("reads supported settings focus targets and ignores unknown values", () => {
    expect(parsePaneHash("#pane-settings?focus=token")).toEqual({
      focus: "token",
      formId: null,
      paneId: "pane-settings",
      section: null,
    });
    expect(parsePaneHash("#pane-settings")).toEqual({
      focus: null,
      formId: null,
      paneId: "pane-settings",
      section: null,
    });
    expect(parsePaneHash("#pane-settings?focus=other")).toEqual({
      focus: null,
      formId: null,
      paneId: "pane-settings",
      section: null,
    });
    expect(parsePaneHash("#pane-home?focus=notion-clip")).toEqual({
      focus: "notion-clip",
      formId: null,
      paneId: "pane-home",
      section: null,
    });
    expect(parsePaneHash("#pane-settings?focus=notion-token").focus).toBe(
      "notion-token"
    );
    expect(parsePaneHash("#pane-settings?focus=notion-forms").focus).toBe(
      "notion-forms"
    );
  });

  it("reads the form to edit only as a valid id on the edit entry", () => {
    const formId = "b7c65d60-0c76-4482-b715-2a42e98070fe";
    expect(
      parsePaneHash(`#pane-notion?focus=notion-edit-form&form=${formId}`)
    ).toEqual({
      focus: "notion-edit-form",
      formId,
      paneId: "pane-notion",
      section: null,
    });
    expect(
      parsePaneHash(
        `#pane-notion?focus=notion-edit-form&form=${formId.toUpperCase()}`
      ).formId
    ).toBe(formId);
    expect(
      parsePaneHash("#pane-notion?focus=notion-edit-form&form=not-an-id")
    ).toEqual({
      focus: "notion-edit-form",
      formId: null,
      paneId: "pane-notion",
      section: null,
    });
    expect(
      parsePaneHash("#pane-notion?focus=notion-edit-form").formId
    ).toBeNull();
    expect(
      parsePaneHash(`#pane-notion?focus=notion-forms&form=${formId}`).formId
    ).toBeNull();
  });

  it("reads the editor section only as a known name beside a valid form id", () => {
    const formId = "b7c65d60-0c76-4482-b715-2a42e98070fe";
    const edit = `#pane-notion?focus=notion-edit-form&form=${formId}`;
    expect(parsePaneHash(`${edit}&section=content`).section).toBe("content");
    expect(parsePaneHash(`${edit}&section=fields`).section).toBeNull();
    expect(
      parsePaneHash(
        "#pane-notion?focus=notion-edit-form&form=not-an-id&section=content"
      ).section
    ).toBeNull();
    expect(
      parsePaneHash(
        `#pane-notion?focus=notion-forms&form=${formId}&section=content`
      ).section
    ).toBeNull();
  });

  it("writes the editor section that the parser reads back", () => {
    const formId = "b7c65d60-0c76-4482-b715-2a42e98070fe";
    const query = paneHashQuery({
      focus: "notion-edit-form",
      formId,
      section: "content",
    });
    expect(query).toBe(
      `?focus=notion-edit-form&form=${formId}&section=content`
    );
    expect(parsePaneHash(`#pane-notion${query}`)).toEqual({
      focus: "notion-edit-form",
      formId,
      paneId: "pane-notion",
      section: "content",
    });
    expect(
      paneHashQuery({ focus: "notion-edit-form", section: "content" })
    ).toBe("?focus=notion-edit-form");
    expect(
      paneHashQuery({ focus: "notion-forms", formId, section: "content" })
    ).toBe("?focus=notion-forms");
  });

  it("writes the edit entry that the parser reads back", () => {
    const formId = "b7c65d60-0c76-4482-b715-2a42e98070fe";
    const query = paneHashQuery({ focus: "notion-edit-form", formId });
    expect(query).toBe(`?focus=notion-edit-form&form=${formId}`);
    expect(parsePaneHash(`#pane-notion${query}`).formId).toBe(formId);
    expect(paneHashQuery({ focus: "notion-forms", formId })).toBe(
      "?focus=notion-forms"
    );
    expect(paneHashQuery()).toBe("");
  });

  it("rejects unknown panes and keeps the legacy debug hash", () => {
    expect(parsePaneHash("#pane-unknown").paneId).toBeNull();
    expect(parsePaneHash("#toString").paneId).toBeNull();
    expect(parsePaneHash("#pane-debug").paneId).toBe("pane-settings");
    expect(coercePaneId("pane-debug")).toBe("pane-settings");
  });
});

describe("pane resolution per surface", () => {
  it("keeps a pane the surface can render", () => {
    expect(resolvePaneIdForSurface("pane-table", "popup")).toBe("pane-table");
    expect(resolvePaneIdForSurface("pane-history", "options")).toBe(
      "pane-history"
    );
    expect(resolvePaneIdForSurface("pane-notion", "options")).toBe(
      "pane-notion"
    );
  });

  it("falls back to the popup default for a manage pane", () => {
    expect(resolvePaneIdForSurface("pane-settings", "popup")).toBe("pane-home");
  });

  it("falls back to the surface default for an unresolved hash", () => {
    expect(resolvePaneIdForSurface(null, "options")).toBe("pane-settings");
    expect(resolvePaneIdForSurface(null, "popup")).toBe("pane-home");
  });

  it("reads the legacy popup Notion pane as the home pane", () => {
    expect(resolvePaneIdForSurface("pane-notion", "popup")).toBe("pane-home");
    expect(redirectPaneForSurface("pane-notion", "popup")).toBe("pane-home");
    expect(redirectPaneForSurface("pane-notion", "options")).toBe(
      "pane-notion"
    );
    expect(redirectPaneForSurface("pane-table", "popup")).toBe("pane-table");
  });

  it("falls back to settings for a known popup-only pane on Options", () => {
    expect(resolvePaneIdForSurface("pane-actions", "options")).toBe(
      "pane-settings"
    );
    expect(resolvePaneIdForSurface("pane-table", "options")).toBe(
      "pane-settings"
    );
  });
});
