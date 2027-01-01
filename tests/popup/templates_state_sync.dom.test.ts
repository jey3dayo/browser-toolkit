import type { JSDOM } from "jsdom";
import { act } from "react";
import type { Root } from "react-dom/client";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vite-plus/test";
import { useTemplatesState } from "@/popup/panes/templates/useTemplatesState";
import type { PopupRuntime } from "@/popup/runtime";
import { createPopupStorage } from "@/popup/runtime_storage";
import {
  DEFAULT_TEXT_TEMPLATES,
  generateTemplateId,
  type TextTemplate,
} from "@/text_templates";
import { flush } from "../helpers/async";
import { createPopupDom } from "../helpers/popupDom";
import { createPopupStateHookMount } from "../helpers/popupStateHook";
import {
  type createNotifierStub,
  createSyncStorageStub,
} from "../helpers/popupSyncStorageStub";
import { installSettingsStorage } from "../helpers/settingsStorage";

(
  globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

type TemplatesProbe = ReturnType<typeof useTemplatesState>;

const Probe = (props: {
  output: { current: TemplatesProbe | null };
  notify: ReturnType<typeof createNotifierStub>;
  runtime: PopupRuntime;
}): null => {
  props.output.current = useTemplatesState({
    notify: props.notify,
    runtime: props.runtime,
  });
  return null;
};

const template = (title: string, content = `${title} body`): TextTemplate => ({
  content,
  hidden: false,
  id: generateTemplateId(title),
  title,
});

function createInitialTemplates(): TextTemplate[] {
  return [template("first"), template("second")];
}

const mountHook = createPopupStateHookMount(Probe);

async function unmountHook(params: { dom: JSDOM; root: Root }): Promise<void> {
  await act(async () => {
    await params.root.unmount();
    await flush(params.dom.window);
  });
}

describe("popup templates state across two instances (onChanged rehydration)", () => {
  let dom: JSDOM;

  beforeEach(() => {
    vi.resetModules();
    dom = createPopupDom("chrome-extension://test/popup.html#pane-actions");
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    dom.window.close();
  });

  it("shows templates that an import moved to local storage", async () => {
    const storageStub = createSyncStorageStub({});
    const imported = [template("imported", "x".repeat(9000))];
    const values: Record<string, Record<string, unknown>> = {
      local: {
        __storage_fallback_keys__: ["textTemplates"],
        textTemplates: imported,
      },
      sync: { textTemplates: createInitialTemplates() },
    };
    const area = (name: string) => ({
      get: (keys: string[], callback: (items: unknown) => void) => {
        callback(
          Object.fromEntries(
            keys
              .filter((key) => key in (values[name] ?? {}))
              .map((key) => [key, values[name]?.[key]])
          )
        );
      },
    });
    vi.stubGlobal("chrome", {
      runtime: {},
      storage: {
        local: area("local"),
        onChanged: storageStub.onChanged,
        sync: area("sync"),
      },
    });

    const { output, root } = await mountHook({
      dom,
      storageStub: {
        ...storageStub,
        get: createPopupStorage(true).storageSyncGet,
      },
    });

    expect(output.current?.templates).toEqual(imported);
    await unmountHook({ dom, root });
  });

  it("propagates one instance's save into the other without silent revert", async () => {
    const storageStub = createSyncStorageStub({
      textTemplates: createInitialTemplates(),
    });
    vi.stubGlobal("chrome", { storage: { onChanged: storageStub.onChanged } });

    const first = await mountHook({ dom, storageStub });
    const second = await mountHook({ dom, storageStub });

    const initial = createInitialTemplates();
    await act(async () => {
      await first.output.current?.toggleTemplateHidden(initial[0].id, true);
      await flush(dom.window);
    });

    expect(second.output.current?.templates).toEqual([
      { ...initial[0], hidden: true },
      initial[1],
    ]);

    await act(async () => {
      second.output.current?.startNew();
      second.output.current?.setTitleInput("added");
      second.output.current?.setContentInput("added body");
      await flush(dom.window);
    });
    await act(async () => {
      await second.output.current?.saveEdit();
      await flush(dom.window);
    });

    const expected: TextTemplate[] = [
      { ...initial[0], hidden: true },
      initial[1],
      {
        content: "added body",
        hidden: false,
        id: generateTemplateId("added"),
        title: "added",
      },
    ];
    expect(storageStub.store.textTemplates).toEqual(expected);
    expect(first.output.current?.templates).toEqual(expected);
    expect(second.output.current?.templates).toEqual(expected);

    await unmountHook({ dom, root: first.root });
    await unmountHook({ dom, root: second.root });
  });

  it("keeps both mutations when two instances mutate concurrently", async () => {
    const initial = createInitialTemplates();
    const storageStub = createSyncStorageStub({ textTemplates: initial });
    vi.stubGlobal("chrome", { storage: { onChanged: storageStub.onChanged } });

    const first = await mountHook({ dom, storageStub });
    const second = await mountHook({ dom, storageStub });

    await act(async () => {
      second.output.current?.startNew();
      second.output.current?.setTitleInput("added");
      second.output.current?.setContentInput("added body");
      await flush(dom.window);
    });

    await act(async () => {
      const toggle = first.output.current?.toggleTemplateHidden(
        initial[0].id,
        true
      );
      const save = second.output.current?.saveEdit();
      await Promise.all([
        toggle ?? Promise.resolve(),
        save ?? Promise.resolve(),
      ]);
      await flush(dom.window);
    });

    const expected: TextTemplate[] = [
      { ...initial[0], hidden: true },
      initial[1],
      {
        content: "added body",
        hidden: false,
        id: generateTemplateId("added"),
        title: "added",
      },
    ];
    expect(storageStub.store.textTemplates).toEqual(expected);
    expect(first.output.current?.templates).toEqual(expected);

    await unmountHook({ dom, root: first.root });
    await unmountHook({ dom, root: second.root });
  });

  it("keeps a concurrent hidden toggle when another instance reorders", async () => {
    const initial = createInitialTemplates();
    const storageStub = createSyncStorageStub({
      textTemplates: initial,
    });
    vi.stubGlobal("chrome", { storage: { onChanged: storageStub.onChanged } });

    const first = await mountHook({ dom, storageStub });
    const second = await mountHook({ dom, storageStub });

    const staleForDrag = createInitialTemplates();
    await act(async () => {
      const toggle = first.output.current?.toggleTemplateHidden(
        initial[0].id,
        true
      );
      const reorder = second.output.current?.handleReorder([
        staleForDrag[1],
        staleForDrag[0],
      ]);
      await Promise.all([
        toggle ?? Promise.resolve(),
        reorder ?? Promise.resolve(),
      ]);
      await flush(dom.window);
    });

    const expected: TextTemplate[] = [
      initial[1],
      { ...initial[0], hidden: true },
    ];
    expect(storageStub.store.textTemplates).toEqual(expected);
    expect(first.output.current?.templates).toEqual(expected);
    expect(second.output.current?.templates).toEqual(expected);

    await unmountHook({ dom, root: first.root });
    await unmountHook({ dom, root: second.root });
  });

  it("rebases a save onto the latest storage after events skipped during editing", async () => {
    const storageStub = createSyncStorageStub({
      textTemplates: createInitialTemplates(),
    });
    vi.stubGlobal("chrome", { storage: { onChanged: storageStub.onChanged } });

    const first = await mountHook({ dom, storageStub });
    const second = await mountHook({ dom, storageStub });

    await act(async () => {
      second.output.current?.startNew();
      second.output.current?.setTitleInput("added");
      second.output.current?.setContentInput("added body");
      await flush(dom.window);
    });

    const initial = createInitialTemplates();
    await act(async () => {
      await first.output.current?.toggleTemplateHidden(initial[0].id, true);
      await flush(dom.window);
    });

    await act(async () => {
      await second.output.current?.saveEdit();
      await flush(dom.window);
    });

    expect(storageStub.store.textTemplates).toEqual([
      { ...initial[0], hidden: true },
      initial[1],
      {
        content: "added body",
        hidden: false,
        id: generateTemplateId("added"),
        title: "added",
      },
    ]);

    await unmountHook({ dom, root: first.root });
    await unmountHook({ dom, root: second.root });
  });

  it("does not replace the list while a template is being edited", async () => {
    const storageStub = createSyncStorageStub({
      textTemplates: createInitialTemplates(),
    });
    vi.stubGlobal("chrome", { storage: { onChanged: storageStub.onChanged } });

    const { output, root } = await mountHook({ dom, storageStub });

    await act(async () => {
      output.current?.startNew();
      output.current?.setTitleInput("in progress");
      await flush(dom.window);
    });

    const foreignTemplates = [template("foreign")];
    await act(async () => {
      await storageStub.set({ textTemplates: foreignTemplates });
      await flush(dom.window);
    });

    expect(output.current?.editingId).toBe("new");
    expect(output.current?.templates).toEqual(createInitialTemplates());

    await act(async () => {
      output.current?.cancelEdit();
      await storageStub.set({ textTemplates: [template("later")] });
      await flush(dom.window);
    });

    expect(output.current?.templates).toEqual([template("later")]);

    await unmountHook({ dom, root });
  });

  it("keeps a concurrent addition and does not resurrect a concurrent deletion when reordering", async () => {
    const [firstTemplate, secondTemplate] = createInitialTemplates();
    const removed = template("removed during drag");
    const added = template("added during drag");
    const storageStub = createSyncStorageStub({
      textTemplates: [firstTemplate, secondTemplate, removed],
    });
    vi.stubGlobal("chrome", { storage: { onChanged: storageStub.onChanged } });
    const dragging = await mountHook({ dom, storageStub });
    const editing = await mountHook({ dom, storageStub });
    const dragOrder = [secondTemplate, removed, firstTemplate];

    await act(async () => {
      editing.output.current?.startNew();
      editing.output.current?.setTitleInput(added.title);
      editing.output.current?.setContentInput(added.content);
      const edits = editing.output.current;
      if (!edits) {
        throw new Error("Missing template editor");
      }
      await Promise.all([
        edits.removeTemplate(removed.id),
        edits.saveEdit(),
        dragging.output.current?.handleReorder(dragOrder),
      ]);
    });

    const expected = [secondTemplate, firstTemplate, added];
    expect(storageStub.store.textTemplates).toEqual(expected);
    expect(dragging.output.current?.templates).toEqual(expected);
    expect(editing.output.current?.templates).toEqual(expected);
    await unmountHook({ dom, root: dragging.root });
    await unmountHook({ dom, root: editing.root });
  });

  async function mountWithListener() {
    const initial = createInitialTemplates();
    const storageStub = createSyncStorageStub({ textTemplates: initial });
    const addListener =
      vi.fn<
        (
          listener: Parameters<typeof chrome.storage.onChanged.addListener>[0]
        ) => void
      >();
    vi.stubGlobal("chrome", {
      runtime: {},
      storage: {
        local: {
          get: (_keys: string[], callback: (items: unknown) => void) =>
            callback({}),
        },
        onChanged: { addListener, removeListener: vi.fn() },
      },
    });
    const { output, root } = await mountHook({ dom, storageStub });
    const listener = addListener.mock.calls[0]?.[0];
    const emit = async (
      changes: Record<string, chrome.storage.StorageChange>,
      area: "local" | "sync"
    ): Promise<void> => {
      await act(async () => {
        listener?.(changes, area);
        await flush(dom.window);
      });
    };
    return { emit, initial, output, root, storageStub };
  }

  it.each([
    {
      area: "local" as const,
      changes: { textTemplates: { newValue: [template("foreign")] } },
      reason: "a local change of an unmarked key",
    },
    {
      area: "sync" as const,
      changes: { theme: { newValue: "dark" } },
      reason: "an unrelated sync key",
    },
  ])("does not read again after $reason", async ({ area, changes }) => {
    const { emit, initial, output, root, storageStub } =
      await mountWithListener();
    storageStub.store.textTemplates = [template("foreign")];

    await emit(changes, area);

    expect(output.current?.templates).toEqual(initial);
    await unmountHook({ dom, root });
  });

  it.each([
    { reason: "deleted", stored: { textTemplates: undefined } },
    { reason: "malformed", stored: { textTemplates: "invalid" } },
  ])(
    "shows the defaults when the sync value is $reason",
    async ({ stored }) => {
      const { emit, output, root, storageStub } = await mountWithListener();
      Object.assign(storageStub.store, stored);

      await emit({ textTemplates: { oldValue: [] } }, "sync");

      expect(output.current?.templates).toEqual(DEFAULT_TEXT_TEMPLATES);
      await unmountHook({ dom, root });
    }
  );
});

describe("popup templates state with a fallback copy in local storage", () => {
  let dom: JSDOM;

  beforeEach(() => {
    vi.resetModules();
    dom = createPopupDom("chrome-extension://test/popup.html#pane-actions");
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    dom.window.close();
  });

  async function mountWithFallback() {
    const synced = [template("synced")];
    const fallback = [template("fallback")];
    const defaults = DEFAULT_TEXT_TEMPLATES;

    const storage = installSettingsStorage();
    Object.assign(chrome.storage.onChanged, { removeListener: vi.fn() });
    storage.seed("sync", { textTemplates: synced });
    storage.seed("local", {
      __storage_fallback_keys__: ["textTemplates"],
      textTemplates: fallback,
    });
    const { output, root } = await mountHook({
      dom,
      storageStub: {
        ...createSyncStorageStub({}),
        get: createPopupStorage(true).storageSyncGet,
      },
    });
    const [listener] = vi.mocked(chrome.storage.onChanged.addListener).mock
      .calls[0] ?? [undefined];
    const emit = async (
      changes: Record<string, chrome.storage.StorageChange>,
      area: "local" | "sync"
    ): Promise<void> => {
      await act(async () => {
        listener?.(changes, area);
        await flush(dom.window);
      });
    };
    const removeFallback = async (): Promise<void> => {
      storage.areas.local.clear();
      await emit({ textTemplates: { oldValue: fallback } }, "local");
    };
    return {
      defaults,
      emit,
      fallback,
      output,
      removeFallback,
      root,
      storage,
      synced,
    };
  }

  it("keeps the fallback value when a sync change arrives", async () => {
    const { emit, fallback, output, root, synced } = await mountWithFallback();

    await emit({ textTemplates: { newValue: synced } }, "sync");

    expect(output.current?.templates).toEqual(fallback);
    await unmountHook({ dom, root });
  });

  it("shows the sync value after the fallback copy is removed", async () => {
    const { output, removeFallback, root, synced } = await mountWithFallback();

    await removeFallback();

    expect(output.current?.templates).toEqual(synced);
    await unmountHook({ dom, root });
  });

  it("shows the defaults when no sync value remains", async () => {
    const { defaults, output, removeFallback, root, storage } =
      await mountWithFallback();
    storage.areas.sync.clear();

    await removeFallback();

    expect(output.current?.templates).toEqual(defaults);
    await unmountHook({ dom, root });
  });

  it("keeps the current value when it cannot be read again", async () => {
    const { fallback, output, removeFallback, root, storage } =
      await mountWithFallback();
    storage.control.shouldFail = ({ area, op }) =>
      area === "sync" && op === "get";

    await removeFallback();

    expect(output.current?.templates).toEqual(fallback);
    await unmountHook({ dom, root });
  });
});
