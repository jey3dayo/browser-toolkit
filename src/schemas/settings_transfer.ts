import { Result } from "@praha/byethrow";
import {
  array,
  boolean,
  check,
  type GenericSchema,
  type InferOutput,
  integer,
  isoTimestamp,
  maxLength,
  minLength,
  minValue,
  nonEmpty,
  number,
  object,
  optional,
  picklist,
  pipe,
  safeInteger,
  strictObject,
  string,
  transform,
} from "valibot";
import type { ContextAction } from "@/context_actions";
import type { DomainPatternConfig } from "@/domain-pattern-configs";
import { FOCUS_OVERRIDE_PATTERN_LIMIT } from "@/focus-override/patterns";
import {
  MigratingNotionFormsSchema,
  NotionFormsSchema,
  NotionLastFormIdSchema,
} from "@/schemas/notion";
import { AI_PROVIDERS } from "@/schemas/provider";
import {
  DEFAULT_SEARCH_ENGINE_GROUPS,
  MAX_SEARCH_ENGINE_GROUPS,
  type SearchEngineGroup,
} from "@/search_engine_groups";
import { SEARCH_ENGINE_ENCODINGS } from "@/search_engine_types";
import {
  DEFAULT_SEARCH_ENGINES,
  isValidUrlTemplate,
  MAX_SEARCH_ENGINES,
} from "@/search_engines";
import {
  compileSearchBlocklistPattern,
  normalizeSearchBlocklistPattern,
  SEARCH_BLOCKLIST_RULE_LIMIT,
} from "@/search-blocklist/rules";
import type { TextTemplate } from "@/text_templates";
import { LINK_FORMATS } from "@/utils/link_format";

export const SETTINGS_TRANSFER_MAX_BYTES = 5 * 1024 * 1024;

const SCRIPT_URL_PATTERN = /^\s*(?:javascript|data):/iu;

const requiredId = pipe(string(), nonEmpty());

function hasUniqueValues(values: readonly string[]): boolean {
  return new Set(values).size === values.length;
}

const hasUniqueIds = (items: { id: string }[]): boolean =>
  hasUniqueValues(items.map(({ id }) => id));

export const TransferSearchEngineSchema = strictObject({
  enabled: boolean(),
  encoding: optional(picklist(SEARCH_ENGINE_ENCODINGS)),
  id: requiredId,
  name: requiredId,
  urlTemplate: pipe(
    string(),
    check(isValidUrlTemplate),
    check((value) => !SCRIPT_URL_PATTERN.test(value))
  ),
});

export const TransferSearchEngineGroupSchema = strictObject({
  enabled: boolean(),
  engineIds: pipe(array(requiredId), minLength(1)),
  id: requiredId,
  name: requiredId,
}) satisfies GenericSchema<SearchEngineGroup>;

export const TransferTextTemplateSchema = strictObject({
  content: string(),
  hidden: boolean(),
  id: requiredId,
  title: string(),
}) satisfies GenericSchema<TextTemplate>;

export const TransferContextActionSchema = strictObject({
  id: pipe(
    requiredId,
    check((id) => id !== "builtin:calendar")
  ),
  kind: picklist(["text", "event"]),
  prompt: string(),
  title: requiredId,
}) satisfies GenericSchema<ContextAction>;

export const TransferDomainPatternConfigSchema = strictObject({
  enableRowFilter: boolean(),
  pattern: requiredId,
}) satisfies GenericSchema<DomainPatternConfig>;

const TransferSearchBlocklistRuleSchema = strictObject({
  createdAt: pipe(
    number(),
    check((value) => Number.isFinite(value))
  ),
  id: requiredId,
  pattern: pipe(
    string(),
    check((value) => {
      const normalized = normalizeSearchBlocklistPattern(value);
      return (
        Result.isSuccess(normalized) &&
        Result.isSuccess(compileSearchBlocklistPattern(normalized.value))
      );
    }),
    transform((value) => {
      const normalized = normalizeSearchBlocklistPattern(value);
      return Result.isSuccess(normalized) ? normalized.value : value;
    })
  ),
});

const localEntries = {
  aiCustomPrompt: optional(string()),
  aiModel: optional(string()),
  aiProvider: optional(picklist(AI_PROVIDERS)),
  anthropicApiToken: optional(string()),
  notionApiToken: optional(string()),
  notionForms: optional(NotionFormsSchema),
  notionLastFormId: optional(NotionLastFormIdSchema),
  openaiApiToken: optional(string()),
  searchBlocklistRules: optional(
    pipe(
      array(TransferSearchBlocklistRuleSchema),
      maxLength(SEARCH_BLOCKLIST_RULE_LIMIT),
      check((items) => hasUniqueIds(items))
    )
  ),
  theme: optional(picklist(["auto", "dark", "light"])),
  zaiApiToken: optional(string()),
};

const syncEntries = {
  calendarTargets: optional(
    pipe(
      array(picklist(["google", "ics"])),
      check((items) => hasUniqueValues(items))
    )
  ),
  contextActions: optional(
    pipe(
      array(TransferContextActionSchema),
      check((items) => hasUniqueIds(items))
    )
  ),
  domainPatternConfigs: optional(array(TransferDomainPatternConfigSchema)),
  focusOverridePatterns: optional(
    pipe(
      array(requiredId),
      maxLength(FOCUS_OVERRIDE_PATTERN_LIMIT),
      check((items) => hasUniqueValues(items))
    )
  ),
  linkFormat: optional(picklist(LINK_FORMATS)),
  searchEngineGroups: optional(
    pipe(
      array(TransferSearchEngineGroupSchema),
      maxLength(MAX_SEARCH_ENGINE_GROUPS),
      check((items) => hasUniqueIds(items))
    )
  ),
  searchEngines: optional(
    pipe(
      array(TransferSearchEngineSchema),
      maxLength(MAX_SEARCH_ENGINES),
      check((items) => hasUniqueIds(items))
    )
  ),
  textTemplates: optional(
    pipe(
      array(TransferTextTemplateSchema),
      check((items) => hasUniqueIds(items))
    )
  ),
};

export const SETTINGS_TRANSFER_LOCAL_KEYS = Object.keys(localEntries);
export const SETTINGS_TRANSFER_SYNC_KEYS = Object.keys(syncEntries);
export const SETTINGS_TRANSFER_LEGACY_LOCAL_KEYS = [
  "openaiModel",
  "openaiCustomPrompt",
];
export const SETTINGS_TRANSFER_LEGACY_SYNC_KEYS = ["domainPatterns"];

const envelopeEntries = {
  exportedAt: pipe(string(), isoTimestamp()),
  schemaVersion: pipe(number(), integer(), minValue(0)),
};

const SettingsTransferSyncSchema = strictObject(syncEntries);

export const SettingsTransferVersionSchema = object({
  schemaVersion: pipe(number(), safeInteger(), minValue(0)),
});

export const SettingsTransferInputSchema = strictObject({
  ...envelopeEntries,
  local: strictObject({
    ...localEntries,
    notionForms: optional(MigratingNotionFormsSchema),
    openaiCustomPrompt: optional(string()),
    openaiModel: optional(string()),
  }),
  sync: SettingsTransferSyncSchema,
});

function referencesAreConsistent({
  local,
  sync,
}: {
  local: { notionForms?: { id: string }[]; notionLastFormId?: string };
  sync: InferOutput<typeof SettingsTransferSyncSchema>;
}): boolean {
  const engineIds = new Set(
    (sync.searchEngines ?? DEFAULT_SEARCH_ENGINES).map(({ id }) => id)
  );
  const groupsAreResolvable = (
    sync.searchEngineGroups ??
    (sync.searchEngines ? [] : DEFAULT_SEARCH_ENGINE_GROUPS)
  ).every((group) => group.engineIds.every((id) => engineIds.has(id)));
  const lastFormExists =
    local.notionLastFormId === undefined ||
    (local.notionForms ?? []).some(({ id }) => id === local.notionLastFormId);
  return groupsAreResolvable && lastFormExists;
}

export const SettingsTransferFileSchema = pipe(
  strictObject({
    ...envelopeEntries,
    local: strictObject(localEntries),
    sync: SettingsTransferSyncSchema,
  }),
  check((file) => referencesAreConsistent(file))
);

export type SettingsTransferFile = InferOutput<
  typeof SettingsTransferFileSchema
>;

export type SettingsTransferParseError =
  "read" | "tooLarge" | "invalid" | "newer" | "migration";

export type SettingsExportError = "exportFailed" | "invalidData";

export type SettingsImportError =
  SettingsTransferParseError | "rolledBack" | "restoreFailed" | "unknown";
