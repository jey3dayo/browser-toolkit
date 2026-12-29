import { Result } from "@praha/byethrow";
import type { JSDOM } from "jsdom";
import { act } from "react";
import { safeParse } from "valibot";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vite-plus/test";
import { bootstrapSurface } from "@/popup/bootstrap";
import { type NotionForm, NotionRequestSchema } from "@/schemas/notion";
import {
  NOTION_CLIP_LAUNCH_KEY,
  NOTION_CLIP_LAUNCH_MAX_AGE_MS,
} from "@/schemas/notion_clip_launch";
import { flush } from "../helpers/async";
import {
  createPopupChromeStub,
  type PopupChromeStub,
} from "../helpers/popupChromeStub";
import { createPopupDom } from "../helpers/popupDom";
import {
  cleanupPopupTestHooks,
  registerPopupTestHooks,
} from "../helpers/popupTestHooks";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const FORM: NotionForm = {
  clipAction: "bookmark",
  databaseId: "295ea6a4-eaa8-4aac-836e-70f58b27a4a4",
  dataSourceId: "7a0f31ae-5cca-42d9-9ef5-0235c21b9508",
  defaults: [],
  detectExistingPages: false,
  id: "b7c65d60-0c76-4482-b715-2a42e98070fe",
  revision: 1,
  schemaVersion: 2,
};
const LAUNCHED_TAB = {
  id: 7,
  title: "起動時の記事",
  url: "https://example.test/launched",
};

async function mountPopup(dom: JSDOM): Promise<void> {
  await act(async () => {
    bootstrapSurface("popup");
    await flush(dom.window);
  });
}

describe("popup bootstrap with a Notion clip launch", () => {
  let dom: JSDOM;
  let chromeStub: PopupChromeStub;

  const stubNotion = (copyFailure?: {
    pageUrl: string;
    tabId: number;
  }): void => {
    chromeStub.storage.local.get.mockImplementation(
      (_keys: string[], respond: (data: unknown) => void) =>
        respond({
          ...(copyFailure && {
            lastCopyTitleLinkFailure: {
              ...copyFailure,
              error: "Permission denied",
              occurredAt: Date.now(),
              pageTitle: "コピーできなかった記事",
              text: "コピーできなかった記事",
            },
          }),
          notionApiToken: "ntn_dummy",
          notionForms: [FORM],
        })
    );
    chromeStub.runtime.sendMessage.mockImplementation(
      (message: unknown, respond: (data: unknown) => void) => {
        const parsed = safeParse(NotionRequestSchema, message);
        const action = parsed.success ? parsed.output.action : undefined;
        if (action === "notionReadForms") {
          respond(Result.succeed([FORM]));
        } else if (action === "notionResolveDestinations") {
          respond(
            Result.succeed([
              {
                connectionId: "a".repeat(64),
                databaseId: FORM.databaseId,
                dataSourceId: FORM.dataSourceId,
                label: "記事一覧",
              },
            ])
          );
        } else if (action === "notionGetDatabaseSchema") {
          respond(
            Result.succeed({
              databaseId: FORM.databaseId,
              dataSourceId: FORM.dataSourceId,
              properties: [{ id: "title", name: "Title", type: "title" }],
            })
          );
        } else {
          respond({ ok: true });
        }
      }
    );
  };

  const stubTabs = (): void => {
    chromeStub.tabs.query.mockImplementation(
      (_query: unknown, respond?: (tabs: unknown[]) => void) => {
        respond?.([LAUNCHED_TAB]);
        return Promise.resolve([LAUNCHED_TAB]);
      }
    );
    chromeStub.tabs.get.mockResolvedValue(LAUNCHED_TAB);
  };

  const bootstrapWithLaunch = async (requestedAt: number): Promise<void> => {
    chromeStub.storage.session.get.mockResolvedValue({
      [NOTION_CLIP_LAUNCH_KEY]: {
        requestedAt,
        tabId: LAUNCHED_TAB.id,
        url: LAUNCHED_TAB.url,
      },
    });
    await mountPopup(dom);
  };

  const homeElement = (selector: string): Element | null | undefined =>
    dom.window.document
      .querySelector('[data-pane="pane-home"]')
      ?.querySelector(selector);

  beforeEach(() => {
    vi.resetModules();
    dom = createPopupDom("chrome-extension://test/popup.html");
    chromeStub = createPopupChromeStub();
    vi.stubGlobal("window", dom.window);
    vi.stubGlobal("document", dom.window.document);
    vi.stubGlobal("navigator", dom.window.navigator);
    vi.stubGlobal("chrome", chromeStub);
    registerPopupTestHooks();
    stubNotion();
    stubTabs();
  });

  afterEach(() => {
    act(() => cleanupPopupTestHooks());
    vi.unstubAllGlobals();
  });

  it("opens and focuses the explicitly launched clip despite a pending copy failure", async () => {
    stubNotion({ pageUrl: LAUNCHED_TAB.url, tabId: LAUNCHED_TAB.id });
    await bootstrapWithLaunch(Date.now());

    expect(homeElement("h1")?.textContent).toBe("記事一覧");
    expect(dom.window.document.activeElement).toBe(
      homeElement(".notion-editor-inputs input")
    );
    expect(chromeStub.tabs.get).toHaveBeenCalledWith(LAUNCHED_TAB.id);
    expect(
      [...dom.window.document.querySelectorAll("input")].map(
        (input) => input.value
      )
    ).toEqual(expect.arrayContaining([LAUNCHED_TAB.title, LAUNCHED_TAB.url]));
    expect(chromeStub.storage.session.remove).toHaveBeenCalledWith(
      NOTION_CLIP_LAUNCH_KEY
    );
    expect(dom.window.location.hash).toBe("#pane-home");
  });

  it("opens link creation with the failed copy on the same tab and URL", async () => {
    stubNotion({ pageUrl: LAUNCHED_TAB.url, tabId: LAUNCHED_TAB.id });
    await mountPopup(dom);

    const doc = dom.window.document;
    expect(
      doc.querySelector<HTMLInputElement>('[data-testid="create-link-title"]')
        ?.value
    ).toBe("コピーできなかった記事");
    expect(doc.body.textContent).toContain("自動コピーできませんでした");
  });

  it.each([
    { pageUrl: "https://example.test/previous", tabId: LAUNCHED_TAB.id },
    { pageUrl: LAUNCHED_TAB.url, tabId: LAUNCHED_TAB.id + 1 },
  ])(
    "keeps the usual home for a copy failure from $pageUrl on tab $tabId",
    async (failure) => {
      stubNotion(failure);
      await mountPopup(dom);

      expect(dom.window.location.hash).toBe("#pane-home");
    }
  );

  it("keeps the requested pane when a matching copy failure exists", async () => {
    dom.window.history.replaceState(null, "", "#pane-table");
    stubNotion({ pageUrl: LAUNCHED_TAB.url, tabId: LAUNCHED_TAB.id });
    await mountPopup(dom);

    expect(dom.window.location.hash).toBe("#pane-table");
  });

  it("opens the usual home when the launch has expired", async () => {
    const activeTab = {
      id: 8,
      title: "表示中の記事",
      url: "https://example.test/active",
    };
    chromeStub.tabs.query.mockImplementation(
      (_query: unknown, respond?: (tabs: unknown[]) => void) => {
        respond?.([activeTab]);
        return Promise.resolve([activeTab]);
      }
    );

    await bootstrapWithLaunch(Date.now() - NOTION_CLIP_LAUNCH_MAX_AGE_MS - 1);

    expect(homeElement("h1")?.textContent).toBe("記事一覧");
    expect(dom.window.document.activeElement).not.toBe(homeElement("h1"));
    expect(chromeStub.tabs.get).not.toHaveBeenCalledWith(LAUNCHED_TAB.id);
    const inputValues = [...dom.window.document.querySelectorAll("input")].map(
      (input) => input.value
    );
    expect(inputValues).toEqual(
      expect.arrayContaining([activeTab.title, activeTab.url])
    );
    expect(inputValues).not.toContain(LAUNCHED_TAB.title);
  });
});
