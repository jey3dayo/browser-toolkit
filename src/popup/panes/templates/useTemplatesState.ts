import { Result } from "@praha/byethrow";
import { useEffect, useRef, useState } from "react";
import { t } from "@/i18n";
import type { PopupRuntime } from "@/popup/runtime";
import { applyOrder } from "@/popup/utils/reorder";
import { requireTrimmedString } from "@/popup/utils/required-input";
import { createVerifiedMutationRunner } from "@/popup/utils/verified_mutation";
import { watchSyncSettings } from "@/popup/utils/watch_sync_settings";
import {
  DEFAULT_TEXT_TEMPLATES,
  generateTemplateId,
  type TextTemplate,
} from "@/text_templates";
import type { Notifier } from "@/ui/toast";
import { debugLog } from "@/utils/debug_log";
import { formatErrorLog } from "@/utils/errors";

type TemplateDraft = Pick<TextTemplate, "id" | "title" | "content">;

function serializeTemplates(templates: TextTemplate[]): string {
  return JSON.stringify(
    templates.map(({ id, title, content, hidden }) => [
      id,
      title,
      content,
      hidden,
    ])
  );
}

export function useTemplatesState(params: {
  runtime: PopupRuntime;
  notify: Notifier;
}): {
  templates: TextTemplate[];
  editingId: string | null;
  titleInput: string;
  contentInput: string;
  isSaving: boolean;
  setTitleInput: (value: string) => void;
  setContentInput: (value: string) => void;
  toggleTemplateHidden: (templateId: string, hidden: boolean) => Promise<void>;
  startEdit: (template: TextTemplate) => void;
  startNew: () => void;
  cancelEdit: () => void;
  saveEdit: () => Promise<void>;
  removeTemplate: (templateId: string) => Promise<void>;
  resetToDefaults: () => Promise<void>;
  handleReorder: (reorderedTemplates: TextTemplate[]) => Promise<void>;
} {
  const { runtime, notify } = params;
  const [templates, setTemplates] = useState<TextTemplate[]>([]);
  const [draft, setDraft] = useState<TemplateDraft | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const draftRef = useRef<TemplateDraft | null>(null);

  // 編集中に届いた一覧は保留し、編集を閉じるか切り替えるときに反映する
  const heldTemplatesRef = useRef<TextTemplate[] | null>(null);

  const updateDraft = (value: TemplateDraft | null): void => {
    draftRef.current = value;
    setDraft(value);
  };

  const showTemplates = (next: TextTemplate[]): void => {
    heldTemplatesRef.current = null;
    setTemplates(next);
  };

  const showHeldTemplates = (): TextTemplate[] | null => {
    const held = heldTemplatesRef.current;
    if (held) {
      showTemplates(held);
    }
    return held;
  };

  useEffect(() => {
    let loaded = false;

    const reportLoadFailure = async (error: unknown): Promise<void> => {
      try {
        await debugLog(
          "TemplatesPane.useEffect[props.runtime]",
          "failed",
          { error: formatErrorLog("", {}, error) },
          "error"
        );
      } catch {}
    };

    return watchSyncSettings(runtime, ["textTemplates"], {
      apply: ({ textTemplates }) => {
        const next = Array.isArray(textTemplates)
          ? textTemplates
          : DEFAULT_TEXT_TEMPLATES;
        if (loaded && draftRef.current !== null) {
          heldTemplatesRef.current = next;
          return;
        }
        loaded = true;
        heldTemplatesRef.current = null;
        setTemplates(next);
      },
      fail: () => setTemplates(DEFAULT_TEXT_TEMPLATES),
      reportError: reportLoadFailure,
    }).stop;
  }, [runtime]);

  const readLatestTemplates = async (): Promise<TextTemplate[] | null> => {
    const data = await runtime.storageSyncGet(["textTemplates"]);
    if (Result.isFailure(data)) {
      return null;
    }
    const existing = data.value.textTemplates;
    return Array.isArray(existing) ? existing : DEFAULT_TEXT_TEMPLATES;
  };

  const saveTemplates = async (
    nextTemplates: TextTemplate[]
  ): Promise<Result.Result<void, string>> =>
    await runtime.storageSyncSet({
      textTemplates: nextTemplates,
    });

  const runTemplateMutation = createVerifiedMutationRunner<TextTemplate[]>({
    applyRollback: (previous) => {
      setTemplates(previous);
    },
    getCurrent: () => templates,
    // chrome.storage はキーの順を保たないため、項目の値で比べる
    isPersisted: (stored, next) =>
      serializeTemplates(stored) === serializeTemplates(next),
    lockName: "textTemplates",
    readLatest: readLatestTemplates,
    save: saveTemplates,
  });

  const toggleTemplateHidden = (templateId: string, hidden: boolean) =>
    runTemplateMutation((base) => {
      const next = base.map((template) =>
        template.id === templateId ? { ...template, hidden } : template
      );
      return {
        applyNext: () => {
          showTemplates(next);
        },
        next,
        onFailure: () => {
          notify.error(t("templatesPane.errors.saveFailed"));
        },
      };
    });

  const startEdit = (template: TextTemplate): void => {
    const latest = showHeldTemplates()?.find((item) => item.id === template.id);
    const { id, title, content } = latest ?? template;
    updateDraft({ content, id, title });
  };

  const startNew = (): void => {
    updateDraft({ content: "", id: "new", title: "" });
  };

  const cancelEdit = (): void => {
    updateDraft(null);
    showHeldTemplates();
  };

  const parseTemplateInput = (
    current: TemplateDraft
  ): { title: string; content: string } | null => {
    const title = requireTrimmedString({
      emptyMessage: t("templatesPane.errors.titleRequired"),
      notify,
      value: current.title,
    });
    if (!title) {
      return null;
    }
    const content = requireTrimmedString({
      emptyMessage: t("templatesPane.errors.contentRequired"),
      notify,
      value: current.content,
    });
    if (!content) {
      return null;
    }
    return { content, title };
  };

  const buildNextTemplates = (
    editingId: string,
    params2: {
      title: string;
      content: string;
    },
    base: TextTemplate[]
  ): Result.Result<
    { next: TextTemplate[]; successMessage: string },
    string
  > => {
    if (editingId === "new") {
      const id = generateTemplateId(params2.title);
      if (base.some((template) => template.id === id)) {
        return Result.fail(t("templatesPane.errors.duplicateTitle"));
      }
      const newTemplate: TextTemplate = {
        content: params2.content,
        hidden: false,
        id,
        title: params2.title,
      };
      return Result.succeed({
        next: [...base, newTemplate],
        successMessage: t("templatesPane.success.added"),
      });
    }

    // 取り込みなどで対象が消えていたら、保存できたことにしない
    if (!base.some((template) => template.id === editingId)) {
      return Result.fail(t("templatesPane.errors.saveFailed"));
    }

    return Result.succeed({
      next: base.map((template) =>
        template.id === editingId
          ? { ...template, content: params2.content, title: params2.title }
          : template
      ),
      successMessage: t("templatesPane.success.updated"),
    });
  };

  const saveEdit = (): Promise<void> => {
    const { current } = draftRef;
    if (isSaving || !current) {
      return Promise.resolve();
    }
    const input = parseTemplateInput(current);
    if (!input) {
      return Promise.resolve();
    }

    setIsSaving(true);
    return runTemplateMutation((base) => {
      const nextResult = buildNextTemplates(current.id, input, base);
      if (Result.isFailure(nextResult)) {
        notify.error(nextResult.error);
        return null;
      }
      const { next } = nextResult.value;
      return {
        applyNext: () => {
          showTemplates(next);
        },
        next,
        onFailure: () => {
          notify.error(t("templatesPane.errors.saveFailed"));
        },
        onSuccess: () => {
          if (draftRef.current === current) {
            cancelEdit();
          }
          notify.success(nextResult.value.successMessage);
        },
      };
    }).finally(() => {
      setIsSaving(false);
    });
  };

  const removeTemplate = (templateId: string) =>
    runTemplateMutation((base) => {
      const next = base.filter((template) => template.id !== templateId);
      return {
        applyNext: () => {
          showTemplates(next);
          if (draftRef.current?.id === templateId) {
            cancelEdit();
          }
        },
        next,
        onFailure: () => {
          notify.error(t("templatesPane.errors.deleteFailed"));
        },
        onSuccess: () => {
          notify.success(t("templatesPane.success.deleted"));
        },
      };
    });

  const resetToDefaults = () =>
    runTemplateMutation(() => ({
      applyNext: () => {
        showTemplates(DEFAULT_TEXT_TEMPLATES);
        cancelEdit();
      },
      next: DEFAULT_TEXT_TEMPLATES,
      onFailure: () => {
        notify.error(t("templatesPane.errors.resetFailed"));
      },
      onSuccess: () => {
        notify.success(t("templatesPane.success.reset"));
      },
    }));

  const handleReorder = (reorderedTemplates: TextTemplate[]) =>
    runTemplateMutation((base) => {
      const next = applyOrder(base, reorderedTemplates);
      return {
        applyNext: () => {
          showTemplates(next);
        },
        next,
        onFailure: () => {
          notify.error(t("templatesPane.errors.reorderFailed"));
        },
        onSuccess: () => {
          notify.success(t("templatesPane.success.reordered"));
        },
      };
    });

  return {
    cancelEdit,
    contentInput: draft?.content ?? "",
    editingId: draft?.id ?? null,
    handleReorder,
    isSaving,
    removeTemplate,
    resetToDefaults,
    saveEdit,
    setContentInput: (content) => {
      const { current } = draftRef;
      if (current) {
        updateDraft({ ...current, content });
      }
    },
    setTitleInput: (title) => {
      const { current } = draftRef;
      if (current) {
        updateDraft({ ...current, title });
      }
    },
    startEdit,
    startNew,
    templates,
    titleInput: draft?.title ?? "",
    toggleTemplateHidden,
  };
}
