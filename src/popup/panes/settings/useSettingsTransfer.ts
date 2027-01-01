import { Result } from "@praha/byethrow";
import { type ChangeEvent, type RefObject, useRef, useState } from "react";
import { object, picklist, string } from "valibot";
import type {
  ExportSettingsRequest,
  ImportSettingsRequest,
} from "@/background/runtime_types";
import { t } from "@/i18n";
import type { PopupPaneBaseProps } from "@/popup/panes/types";
import { isResultType } from "@/schemas/result";
import {
  SETTINGS_TRANSFER_MAX_BYTES,
  type SettingsExportError,
  type SettingsImportError,
} from "@/schemas/settings_transfer";
import { DEFAULT_SEARCH_ENGINES } from "@/search_engines";
import { parseSettingsTransfer } from "@/storage/settings_transfer";
import { DEFAULT_TEXT_TEMPLATES } from "@/text_templates";
import { ignoreRejection } from "@/utils/ignore_rejection";

const exportErrorSchema = picklist(["exportFailed", "invalidData"]);
const importErrorSchema = picklist([
  "read",
  "tooLarge",
  "invalid",
  "newer",
  "migration",
  "rolledBack",
  "restoreFailed",
  "unknown",
]);

export type PendingImport = {
  content: string;
  engines: number;
  fileName: string;
  forms: number;
  templates: number;
};

export type SettingsTransferState =
  | { phase: "idle"; error?: string }
  | { phase: "exporting" }
  | { phase: "validating" }
  | { phase: "confirming"; pending: PendingImport }
  | { phase: "importing" };

type Params = PopupPaneBaseProps & {
  onImported: () => void;
  onImportFailed: () => void;
};

export type UseSettingsTransfer = ReturnType<typeof useSettingsTransfer>;

const errorState = (
  error: SettingsExportError | SettingsImportError
): SettingsTransferState => ({
  error: t(`settings.transfer.errors.${error}`),
  phase: "idle",
});

function downloadSettingsFile(content: string): void {
  const url = URL.createObjectURL(
    new Blob([content], { type: "application/json" })
  );
  const link = document.createElement("a");
  link.href = url;
  // sv-SE はローカル日付を YYYY-MM-DD で返す
  link.download = `browser-toolkit-settings-${new Date().toLocaleDateString("sv-SE")}.json`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

async function readPendingImport(
  file: File
): Promise<Result.Result<PendingImport, SettingsImportError>> {
  if (file.size > SETTINGS_TRANSFER_MAX_BYTES) {
    return Result.fail("tooLarge");
  }
  let content: string;
  try {
    content = await file.text();
  } catch {
    return Result.fail("read");
  }
  const parsed = await parseSettingsTransfer(content);
  if (Result.isFailure(parsed)) {
    return parsed;
  }
  const { local, sync } = parsed.value;
  return Result.succeed({
    content,
    engines: (sync.searchEngines ?? DEFAULT_SEARCH_ENGINES).length,
    fileName: file.name,
    forms: local.notionForms?.length ?? 0,
    templates: (sync.textTemplates ?? DEFAULT_TEXT_TEMPLATES).length,
  });
}

export function useSettingsTransfer({
  notify,
  onImported,
  onImportFailed,
  runtime,
}: Params) {
  const [state, render] = useState<SettingsTransferState>({ phase: "idle" });
  const current = useRef(state);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const importButtonRef: RefObject<HTMLElement | null> = useRef(null);

  const transition = (next: SettingsTransferState): void => {
    current.current = next;
    render(next);
  };

  const isIdle = (): boolean => current.current.phase === "idle";

  const exportSettings = async (): Promise<void> => {
    if (!isIdle()) {
      return;
    }
    transition({ phase: "exporting" });
    const response = await runtime.sendMessageToBackground<
      ExportSettingsRequest,
      unknown
    >({ action: "exportSettings" });
    let error: SettingsExportError = "exportFailed";
    if (
      Result.isSuccess(response) &&
      isResultType(
        response.value,
        object({ content: string() }),
        exportErrorSchema
      )
    ) {
      if (Result.isFailure(response.value)) {
        ({ error } = response.value);
      } else {
        try {
          downloadSettingsFile(response.value.value.content);
          transition({ phase: "idle" });
          notify.success(t("settings.transfer.success.exportStarted"));
          return;
        } catch {}
      }
    }
    transition(errorState(error));
  };

  const chooseFile = (): void => {
    if (isIdle()) {
      fileInputRef.current?.click();
    }
  };

  const selectFile = async (file: File): Promise<void> => {
    if (!isIdle()) {
      return;
    }
    transition({ phase: "validating" });
    const pending = await readPendingImport(file);
    transition(
      Result.isSuccess(pending)
        ? { pending: pending.value, phase: "confirming" }
        : errorState(pending.error)
    );
  };

  const cancelImport = (): void => {
    if (current.current.phase === "confirming") {
      transition({ phase: "idle" });
    }
  };

  const confirmImport = async (): Promise<void> => {
    const confirming = current.current;
    if (confirming.phase !== "confirming") {
      return;
    }
    transition({ phase: "importing" });
    const response = await runtime.sendMessageToBackground<
      ImportSettingsRequest,
      unknown
    >({ action: "importSettings", content: confirming.pending.content });
    // 応答がないと書き込みがどこまで進んだか分からない
    let error: SettingsImportError = "unknown";
    if (
      Result.isSuccess(response) &&
      isResultType(response.value, object({}), importErrorSchema)
    ) {
      if (Result.isSuccess(response.value)) {
        transition({ phase: "idle" });
        onImported();
        notify.success(t("settings.transfer.success.imported"));
        return;
      }
      ({ error } = response.value);
    }
    transition(errorState(error));
    onImportFailed();
  };

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>): void => {
    const input = event.currentTarget;
    const file = input.files?.[0];
    // 同じファイルを選び直しても change が発火するように戻す
    input.value = "";
    if (file) {
      ignoreRejection(selectFile(file), "select settings file");
    }
  };

  return {
    cancelImport,
    chooseFile,
    confirmImport: () => ignoreRejection(confirmImport(), "import settings"),
    exportSettings: () => ignoreRejection(exportSettings(), "export settings"),
    fileInputRef,
    handleFileChange,
    importButtonRef,
    state,
  };
}
