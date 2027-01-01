import { Result } from "@praha/byethrow";
import { safeParse } from "valibot";
import {
  SETTINGS_TRANSFER_MAX_BYTES,
  type SettingsTransferFile,
  SettingsTransferFileSchema,
  SettingsTransferInputSchema,
  type SettingsTransferParseError,
  SettingsTransferVersionSchema,
} from "@/schemas/settings_transfer";
import {
  LATEST_SCHEMA_VERSION,
  migrateSettingsData,
} from "@/storage/migrations";

function parseJson(
  text: string
): Result.Result<unknown, SettingsTransferParseError> {
  if (new Blob([text]).size > SETTINGS_TRANSFER_MAX_BYTES) {
    return Result.fail("tooLarge");
  }
  try {
    return Result.succeed(JSON.parse(text));
  } catch {
    return Result.fail("read");
  }
}

export async function parseSettingsTransfer(
  text: string
): Promise<Result.Result<SettingsTransferFile, SettingsTransferParseError>> {
  const json = parseJson(text);
  if (Result.isFailure(json)) {
    return json;
  }

  const version = safeParse(SettingsTransferVersionSchema, json.value);
  if (!version.success) {
    return Result.fail("invalid");
  }
  if (version.output.schemaVersion > LATEST_SCHEMA_VERSION) {
    return Result.fail("newer");
  }

  const input = safeParse(SettingsTransferInputSchema, json.value);
  if (!input.success) {
    return Result.fail("invalid");
  }
  const { exportedAt, local, schemaVersion, sync } = input.output;
  // 移行が既定値を足して空ファイルが非空になる前に拒否し、全消去を防ぐ
  if (Object.keys(local).length + Object.keys(sync).length === 0) {
    return Result.fail("invalid");
  }

  const isOutdated = schemaVersion < LATEST_SCHEMA_VERSION;
  let areas: { local: Record<string, unknown>; sync: Record<string, unknown> } =
    { local, sync };
  if (isOutdated) {
    try {
      areas = await migrateSettingsData(areas, schemaVersion);
    } catch {
      return Result.fail("migration");
    }
  }

  const { openaiCustomPrompt, openaiModel, ...currentLocal } = areas.local;
  const aiCustomPrompt = currentLocal.aiCustomPrompt ?? openaiCustomPrompt;
  const aiModel = currentLocal.aiModel ?? openaiModel;
  const file = safeParse(SettingsTransferFileSchema, {
    exportedAt,
    local: {
      ...currentLocal,
      ...(aiCustomPrompt === undefined ? {} : { aiCustomPrompt }),
      ...(aiModel === undefined ? {} : { aiModel }),
    },
    schemaVersion: LATEST_SCHEMA_VERSION,
    sync: areas.sync,
  });
  if (!file.success) {
    return Result.fail(isOutdated ? "migration" : "invalid");
  }
  return Result.succeed(file.output);
}
