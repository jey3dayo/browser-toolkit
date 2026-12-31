import { Result } from "@praha/byethrow";
import type { JSDOM } from "jsdom";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vite-plus/test";
import { TemplatesPane } from "@/popup/panes/TemplatesPane";
import { useTemplatesState } from "@/popup/panes/templates/useTemplatesState";
import type { PopupRuntime } from "@/popup/runtime";
import {
  DEFAULT_TEXT_TEMPLATES,
  generateTemplateId,
  type TextTemplate,
} from "@/text_templates";
import { flush } from "../helpers/async";
import { inputValue } from "../helpers/forms";
import { createPopupDom } from "../helpers/popupDom";
import { createPopupStateHookMount } from "../helpers/popupStateHook";
import {
  createNotifierStub,
  createPopupRuntimeStub,
  createSyncStorageStub,
} from "../helpers/popupSyncStorageStub";

(
  globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

type TemplatesProbe = ReturnType<typeof useTemplatesState>;
type NotifierStub = ReturnType<typeof createNotifierStub>;

const Probe = (props: {
  notify: NotifierStub;
  output: { current: TemplatesProbe | null };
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

describe("popup templates state inventory (characterization)", () => {
  let dom: JSDOM;

  beforeEach(() => {
    vi.resetModules();
    dom = createPopupDom("chrome-extension://test/popup.html#pane-actions");
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    dom.window.close();
  });

  it("keeps a template's inputs and selection locked until its save finishes", async () => {
    vi.stubGlobal("window", dom.window);
    vi.stubGlobal("document", dom.window.document);
    const initial = createInitialTemplates();
    const storageStub = createSyncStorageStub({ textTemplates: initial });
    const finishSave = Promise.withResolvers<void>();
    const runtime = createPopupRuntimeStub({
      storageSyncGet: storageStub.get,
      storageSyncSet: vi
        .fn(storageStub.set)
        .mockImplementationOnce(async (items) => {
          await finishSave.promise;
          return storageStub.set(items);
        }),
    });
    const container = dom.window.document.body;
    const root = createRoot(container);
    await act(async () => {
      root.render(
        createElement(TemplatesPane, { notify: createNotifierStub(), runtime })
      );
      await flush(dom.window);
    });

    function control<T extends HTMLElement>(id: string): T {
      const node = container.querySelector<T>(`[data-testid="${id}"]`);
      if (!node) {
        throw new Error(`Missing template control: ${id}`);
      }
      return node;
    }

    const first = control<HTMLButtonElement>(`edit-template-${initial[0].id}`);
    const second = control<HTMLButtonElement>(`edit-template-${initial[1].id}`);
    await act(async () => {
      first.click();
      await flush(dom.window);
    });

    const title = control<HTMLInputElement>("template-title-input");
    const content = control<HTMLTextAreaElement>("template-content-input");
    const save = control<HTMLButtonElement>("save-template");
    await act(async () => {
      inputValue(dom.window, content, "保存する本文");
      save.click();
      await flush(dom.window);
    });
    await act(async () => {
      second.click();
      await flush(dom.window);
    });

    const pending = {
      content: content.value,
      disabled: [second, title, content, save].every((node) => node.disabled),
      title: title.value,
    };

    await act(async () => {
      finishSave.resolve();
      await flush(dom.window);
    });
    expect(pending).toEqual({
      content: "保存する本文",
      disabled: true,
      title: "first",
    });
    expect(storageStub.store.textTemplates).toEqual([
      { ...initial[0], content: "保存する本文" },
      initial[1],
    ]);
    expect(container.querySelector('[data-testid="save-template"]')).toBeNull();

    await act(async () => {
      second.click();
      await flush(dom.window);
    });
    expect(control<HTMLInputElement>("template-title-input").value).toBe(
      "second"
    );
    expect(control<HTMLTextAreaElement>("template-content-input").value).toBe(
      "second body"
    );
    await act(async () => {
      root.unmount();
      await flush(dom.window);
    });
  });

  it("persists a hidden toggle without touching other templates", async () => {
    const storageStub = createSyncStorageStub({
      textTemplates: createInitialTemplates(),
    });
    const notify = createNotifierStub();
    const { output, root } = await mountHook({ dom, notify, storageStub });

    const initial = createInitialTemplates();
    await act(async () => {
      await output.current?.toggleTemplateHidden(initial[0].id, true);
      await flush(dom.window);
    });

    expect(notify.error).not.toHaveBeenCalled();
    expect(storageStub.store.textTemplates).toEqual([
      { ...initial[0], hidden: true },
      initial[1],
    ]);
    expect(output.current?.templates).toEqual([
      { ...initial[0], hidden: true },
      initial[1],
    ]);

    await act(async () => {
      await root.unmount();
      await flush(dom.window);
    });
  });

  it("appends a new template from the editor inputs and clears editing state", async () => {
    const storageStub = createSyncStorageStub({
      textTemplates: createInitialTemplates(),
    });
    const notify = createNotifierStub();
    const { output, root } = await mountHook({ dom, notify, storageStub });

    await act(async () => {
      output.current?.startNew();
      output.current?.setTitleInput("new title");
      output.current?.setContentInput("new content");
      await flush(dom.window);
    });
    await act(async () => {
      await output.current?.saveEdit();
      await flush(dom.window);
    });

    const expectedNext: TextTemplate[] = [
      ...createInitialTemplates(),
      {
        content: "new content",
        hidden: false,
        id: generateTemplateId("new title"),
        title: "new title",
      },
    ];
    expect(storageStub.store.textTemplates).toEqual(expectedNext);
    expect(output.current?.templates).toEqual(expectedNext);
    expect(output.current?.editingId).toBeNull();
    expect(notify.success).toHaveBeenCalled();
    expect(notify.error).not.toHaveBeenCalled();

    await act(async () => {
      await root.unmount();
      await flush(dom.window);
    });
  });

  it("renames an existing template in place", async () => {
    const storageStub = createSyncStorageStub({
      textTemplates: createInitialTemplates(),
    });
    const notify = createNotifierStub();
    const { output, root } = await mountHook({ dom, notify, storageStub });

    const initial = createInitialTemplates();
    await act(async () => {
      output.current?.startEdit(initial[0]);
      output.current?.setTitleInput("renamed");
      output.current?.setContentInput("renamed body");
      await flush(dom.window);
    });
    await act(async () => {
      await output.current?.saveEdit();
      await flush(dom.window);
    });

    const expectedNext = [
      { ...initial[0], content: "renamed body", title: "renamed" },
      initial[1],
    ];
    expect(storageStub.store.textTemplates).toEqual(expectedNext);
    expect(notify.success).toHaveBeenCalled();
    expect(notify.error).not.toHaveBeenCalled();

    await act(async () => {
      await root.unmount();
      await flush(dom.window);
    });
  });

  it("removes only the targeted template", async () => {
    const storageStub = createSyncStorageStub({
      textTemplates: createInitialTemplates(),
    });
    const notify = createNotifierStub();
    const { output, root } = await mountHook({ dom, notify, storageStub });

    const initial = createInitialTemplates();
    await act(async () => {
      await output.current?.removeTemplate(initial[0].id);
      await flush(dom.window);
    });

    expect(storageStub.store.textTemplates).toEqual([initial[1]]);
    expect(output.current?.templates).toEqual([initial[1]]);
    expect(notify.success).toHaveBeenCalled();
    expect(notify.error).not.toHaveBeenCalled();

    await act(async () => {
      await root.unmount();
      await flush(dom.window);
    });
  });

  it("persists the exact order given by a reorder", async () => {
    const storageStub = createSyncStorageStub({
      textTemplates: createInitialTemplates(),
    });
    const notify = createNotifierStub();
    const { output, root } = await mountHook({ dom, notify, storageStub });

    const initial = createInitialTemplates();
    const reordered = [initial[1], initial[0]];
    await act(async () => {
      await output.current?.handleReorder(reordered);
      await flush(dom.window);
    });

    expect(storageStub.store.textTemplates).toEqual(reordered);
    expect(notify.success).toHaveBeenCalled();
    expect(notify.error).not.toHaveBeenCalled();

    await act(async () => {
      await root.unmount();
      await flush(dom.window);
    });
  });

  it("resets storage to the default templates", async () => {
    const storageStub = createSyncStorageStub({
      textTemplates: createInitialTemplates(),
    });
    const notify = createNotifierStub();
    const { output, root } = await mountHook({ dom, notify, storageStub });

    await act(async () => {
      await output.current?.resetToDefaults();
      await flush(dom.window);
    });

    expect(storageStub.store.textTemplates).toEqual(DEFAULT_TEXT_TEMPLATES);
    expect(notify.success).toHaveBeenCalled();
    expect(notify.error).not.toHaveBeenCalled();

    await act(async () => {
      await root.unmount();
      await flush(dom.window);
    });
  });

  it("rejects adding a template whose title duplicates an existing one", async () => {
    const initial = createInitialTemplates();
    const storageStub = createSyncStorageStub({
      textTemplates: initial,
    });
    const notify = createNotifierStub();
    const { output, root } = await mountHook({ dom, notify, storageStub });

    await act(async () => {
      output.current?.startNew();
      output.current?.setTitleInput("second");
      output.current?.setContentInput("dup content");
      await flush(dom.window);
    });
    await act(async () => {
      await output.current?.saveEdit();
      await flush(dom.window);
    });

    expect(notify.error).toHaveBeenCalledTimes(1);
    expect(notify.success).not.toHaveBeenCalled();
    expect(storageStub.store.textTemplates).toEqual(initial);

    await act(async () => {
      await root.unmount();
      await flush(dom.window);
    });
  });

  it("rejects a whitespace-only title without saving", async () => {
    const initial = createInitialTemplates();
    const storageStub = createSyncStorageStub({
      textTemplates: initial,
    });
    const notify = createNotifierStub();
    const { output, root } = await mountHook({ dom, notify, storageStub });

    await act(async () => {
      output.current?.startNew();
      output.current?.setTitleInput("   ");
      output.current?.setContentInput("content");
      await flush(dom.window);
    });
    await act(async () => {
      await output.current?.saveEdit();
      await flush(dom.window);
    });

    expect(notify.error).toHaveBeenCalled();
    expect(storageStub.store.textTemplates).toEqual(initial);

    await act(async () => {
      await root.unmount();
      await flush(dom.window);
    });
  });

  it("keeps a failed new template draft and adds it once on retry", async () => {
    const initial = createInitialTemplates();
    const storageStub = createSyncStorageStub({
      textTemplates: initial,
    });
    const notify = createNotifierStub();
    const { output, root } = await mountHook({
      dom,
      notify,
      storageStub,
      storageSyncSet: vi
        .fn(storageStub.set)
        .mockResolvedValueOnce(Result.fail("save failed")),
    });

    await act(async () => {
      output.current?.startNew();
      output.current?.setTitleInput("added");
      output.current?.setContentInput("added body");
      await flush(dom.window);
    });
    await act(async () => {
      await output.current?.saveEdit();
      await flush(dom.window);
    });

    expect(notify.error).toHaveBeenCalledTimes(1);
    expect(notify.success).not.toHaveBeenCalled();
    expect(storageStub.store.textTemplates).toEqual(initial);
    expect(output.current?.templates).toEqual(initial);
    expect(output.current?.editingId).toBe("new");
    expect(output.current?.titleInput).toBe("added");
    expect(output.current?.contentInput).toBe("added body");

    await act(async () => {
      await output.current?.saveEdit();
      await flush(dom.window);
    });

    const expected = [...initial, template("added")];
    expect(storageStub.store.textTemplates).toEqual(expected);
    expect(output.current?.templates).toEqual(expected);
    expect(output.current?.editingId).toBeNull();
    expect(notify.success).toHaveBeenCalledTimes(1);

    await act(async () => {
      await root.unmount();
      await flush(dom.window);
    });
  });

  it("rejects a blank body and saves trimmed text after correction", async () => {
    const storageStub = createSyncStorageStub({ textTemplates: [] });
    const notify = createNotifierStub();
    const storageSyncSet = vi.fn(storageStub.set);
    const { output, root } = await mountHook({
      dom,
      notify,
      storageStub,
      storageSyncSet,
    });

    act(() => {
      output.current?.startNew();
      output.current?.setTitleInput("  title  ");
      output.current?.setContentInput(" \t ");
    });
    await act(async () => {
      await output.current?.saveEdit();
    });

    expect(storageSyncSet).not.toHaveBeenCalled();
    expect(notify.error).toHaveBeenCalled();
    expect(output.current?.editingId).toBe("new");

    await act(async () => {
      output.current?.setContentInput("  body  ");
      await output.current?.saveEdit();
    });

    expect(storageStub.store.textTemplates).toEqual([
      expect.objectContaining({ content: "body", title: "title" }),
    ]);
    await act(async () => root.unmount());
  });

  it("keeps a draft when another template is deleted and closes it when its own template is deleted", async () => {
    const initial = createInitialTemplates();
    const storageStub = createSyncStorageStub({ textTemplates: initial });
    const { output, root } = await mountHook({ dom, storageStub });

    await act(async () => {
      output.current?.startEdit(initial[0]);
      output.current?.setContentInput("unsaved draft");
      await output.current?.removeTemplate(initial[1].id);
    });
    expect(output.current?.editingId).toBe(initial[0].id);
    expect(output.current?.contentInput).toBe("unsaved draft");

    await act(async () => {
      await output.current?.removeTemplate(initial[0].id);
    });
    expect(storageStub.store.textTemplates).toEqual([]);
    expect(output.current?.editingId).toBeNull();

    await act(async () => root.unmount());
  });
});
