import { Result } from "@praha/byethrow";
import type {
  ExportSettingsRequest,
  ImportSettingsRequest,
  RuntimeSendResponse,
} from "@/background/runtime_types";
import { exportSettings, importSettings } from "@/background/settings_transfer";

function handleExportSettingsRequest(
  _request: ExportSettingsRequest,
  sendResponse: RuntimeSendResponse
): boolean {
  exportSettings().then(sendResponse, () =>
    sendResponse(Result.fail("exportFailed"))
  );
  return true;
}

function handleImportSettingsRequest(
  request: ImportSettingsRequest,
  sendResponse: RuntimeSendResponse
): boolean {
  importSettings(request.content).then(sendResponse, () =>
    sendResponse(Result.fail("restoreFailed"))
  );
  return true;
}

export const settingsTransferRuntimeHandlers = {
  exportSettings: handleExportSettingsRequest,
  importSettings: handleImportSettingsRequest,
} as const;
