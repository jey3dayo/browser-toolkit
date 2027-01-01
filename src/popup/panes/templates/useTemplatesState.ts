import { Result } from "@praha/byethrow";
import { useEffect, useRef, useState } from "react";
import { t } from "@/i18n";
import type { PopupRuntime } from "@/popup/runtime";
import { requireTrimmedString } from "@/popup/utils/required-input";
import { createVerifiedMutationRunner } from "@/popup/utils/verified_mutation";
import { addSyncSettingsListener } from "@/storage/sync_fallback";
import {
  DEFAULT_TEXT_TEMPLATES,
  generateTemplateId,
  type TextTemplate,
} from "@/text_templates";
import type { Notifier } from "@/ui/toast";
import { debugLog } from "@/utils/debug_log";
import { formatErrorLog } from "@/utils/errors";

type TemplateDraft = Pick<TextTemplate, "id" | "title" | "content">;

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

  const updateDraft = (value: TemplateDraft | null): void => {
    draftRef.current = value;
    setDraft(value);
  };

  useEffect(() => {
    let cancelled = false;

    // 読み取りが追い越されても、後から始めた読み取りの結果を残す
    let startedReads = 0;
    let appliedRead = 0;

    const readStored = async (): Promise<TextTemplate[] | null> => {
      startedReads += 1;
      const read = startedReads;
      const data = await runtime.storageSyncGet(["textTemplates"]);
      if (cancelled || read < appliedRead || Result.isFailure(data)) {
        return null;
      }
      appliedRead = read;
      const existing = data.value.textTemplates;
      return Array.isArray(existing) ? existing : DEFAULT_TEXT_TEMPLATES;
    };

    const loadTemplates = async (): Promise<void> => {
      const loaded = await readStored();
      if (loaded) {
        setTemplates(loaded);
      } else if (!cancelled && appliedRead === 0) {
        setTemplates(DEFAULT_TEXT_TEMPLATES);
      }
    };

    const reloadTemplates = async (): Promise<void> => {
      const latest = await readStored();
      if (latest && draftRef.current === null) {
        setTemplates(latest);
      }
    };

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

    loadTemplates().catch(reportLoadFailure);

    const stopListening = addSyncSettingsListener(["textTemplates"], () => {
      reloadTemplates().catch(reportLoadFailure);
    });

    return () => {
      cancelled = true;
      stopListening();
    };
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
    isPersisted: (stored, next) =>
      JSON.stringify(stored) === JSON.stringify(next),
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
          setTemplates(next);
        },
        next,
        onFailure: () => {
          notify.error(t("templatesPane.errors.saveFailed"));
        },
      };
    });

  const startEdit = (template: TextTemplate): void => {
    const { id, title, content } = template;
    updateDraft({ content, id, title });
  };

  const startNew = (): void => {
    updateDraft({ content: "", id: "new", title: "" });
  };

  const cancelEdit = (): void => {
    updateDraft(null);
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
          setTemplates(next);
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
          setTemplates(next);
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
        setTemplates(DEFAULT_TEXT_TEMPLATES);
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
      const byId = new Map(base.map((template) => [template.id, template]));
      const consumed = new Set<string>();
      const next: TextTemplate[] = [];
      for (const template of reorderedTemplates) {
        if (consumed.has(template.id)) {
          continue;
        }
        const latest = byId.get(template.id);
        if (!latest) {
          continue;
        }
        consumed.add(template.id);
        next.push(latest);
      }
      for (const template of base) {
        if (!consumed.has(template.id)) {
          next.push(template);
        }
      }
      return {
        applyNext: () => {
          setTemplates(next);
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
