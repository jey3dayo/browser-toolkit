import { Result } from "@praha/byethrow";
import { type GenericSchema, safeParse } from "valibot";
import { normalizeContextActions } from "@/context_actions";
import { normalizeDomainPatternConfigs } from "@/domain-pattern-configs";
import { normalizeFocusOverridePatterns } from "@/focus-override/patterns";
import { MigratingNotionFormsSchema } from "@/schemas/notion";
import { safeParseAiProvider } from "@/schemas/provider";
import {
  TransferContextActionSchema,
  TransferDomainPatternConfigSchema,
  TransferSearchEngineGroupSchema,
  TransferSearchEngineSchema,
  TransferTextTemplateSchema,
} from "@/schemas/settings_transfer";
import { normalizeSearchEngineGroups } from "@/search_engine_groups";
import {
  DEFAULT_SEARCH_ENGINES,
  normalizeSearchEngines,
} from "@/search_engines";
import {
  partitionStoredSearchBlocklistRules,
  SEARCH_BLOCKLIST_RULE_LIMIT,
} from "@/search-blocklist/rules";
import type { SettingsDataAreas } from "@/storage/migrations";
import { isTheme } from "@/ui/theme";
import { resolveCalendarTargets } from "@/utils/calendar_targets";
import { isRecord } from "@/utils/guards";
import { coerceLinkFormat } from "@/utils/link_format";

const STRING_KEYS = [
  "aiCustomPrompt",
  "aiModel",
  "anthropicApiToken",
  "notionApiToken",
  "openaiApiToken",
  "zaiApiToken",
];

function compact(entries: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(entries).filter(([, value]) => value !== undefined)
  );
}

function withUniqueIds<T extends { id: string }>(items: T[]): T[] {
  const used = new Set<string>();
  return items.map((item) => {
    let { id } = item;
    for (let suffix = 2; used.has(id); suffix += 1) {
      id = `${item.id}-${suffix}`;
    }
    used.add(id);
    return { ...item, id };
  });
}

function keepValid<T>(schema: GenericSchema<T>, items: unknown[]): T[] {
  return items.flatMap((item) => {
    const parsed = safeParse(schema, item);
    return parsed.success ? [parsed.output] : [];
  });
}

function normalizeNotion(local: Record<string, unknown>) {
  if (local.notionForms === undefined) {
    return {};
  }
  // 壊れた保存先を黙って落とすと、全置き換えで移行先の保存先まで消える
  const parsed = safeParse(MigratingNotionFormsSchema, local.notionForms);
  if (!parsed.success) {
    throw new Error("Stored Notion forms are invalid");
  }
  const notionForms = parsed.output;
  const hasLastForm = notionForms.some(
    ({ id }) => id === local.notionLastFormId
  );
  return {
    notionForms,
    notionLastFormId: hasLastForm ? local.notionLastFormId : undefined,
  };
}

function normalizeBlocklist(value: unknown) {
  if (value === undefined) {
    return;
  }
  const rules = partitionStoredSearchBlocklistRules(value).valid.map(
    ({ createdAt, id, pattern }) => ({ createdAt, id, pattern })
  );
  return withUniqueIds(rules).slice(0, SEARCH_BLOCKLIST_RULE_LIMIT);
}

// 新キーがない端末では旧キーが実効値なので、新キーとして書き出す
function foldLegacyOpenAiKeys(
  local: Record<string, unknown>
): Record<string, unknown> {
  return {
    ...local,
    aiCustomPrompt: local.aiCustomPrompt ?? local.openaiCustomPrompt,
    aiModel: local.aiModel ?? local.openaiModel,
  };
}

function normalizeLocal(stored: Record<string, unknown>) {
  const local = foldLegacyOpenAiKeys(stored);
  const strings = STRING_KEYS.map((key) => {
    const value = local[key];
    return [key, typeof value === "string" ? value : undefined];
  });
  return compact({
    ...Object.fromEntries(strings),
    ...normalizeNotion(local),
    aiProvider: safeParseAiProvider(local.aiProvider) ?? undefined,
    searchBlocklistRules: normalizeBlocklist(local.searchBlocklistRules),
    theme: isTheme(local.theme) ? local.theme : undefined,
  });
}

function normalizeEngines(value: unknown) {
  return Array.isArray(value)
    ? withUniqueIds(
        keepValid(TransferSearchEngineSchema, normalizeSearchEngines(value))
      )
    : undefined;
}

function normalizeGroups(value: unknown, engines: { id: string }[]) {
  if (!Array.isArray(value)) {
    return;
  }
  const engineIds = new Set(engines.map(({ id }) => id));
  // 検索エンジンを削除してもグループの参照は残るため、ここで取り除く
  const pruned = normalizeSearchEngineGroups(value).map((group) => ({
    ...group,
    engineIds: group.engineIds.filter((id) => engineIds.has(id)),
  }));
  return withUniqueIds(keepValid(TransferSearchEngineGroupSchema, pruned));
}

function normalizeTemplates(value: unknown) {
  if (!Array.isArray(value)) {
    return;
  }
  const templates = value
    .filter(isRecord)
    .map(({ content, hidden, id, title }) => ({
      content,
      hidden: hidden === true,
      id,
      title,
    }));
  return withUniqueIds(keepValid(TransferTextTemplateSchema, templates));
}

function normalizeDomainPatterns(sync: Record<string, unknown>) {
  if (
    sync.domainPatternConfigs === undefined &&
    sync.domainPatterns === undefined
  ) {
    return;
  }
  // 壊れた一覧を黙って落とすと、全置き換えで移行先の一覧まで消える
  const configs = normalizeDomainPatternConfigs(sync);
  if (Result.isFailure(configs)) {
    throw new Error("Stored domain pattern configs are invalid");
  }
  return keepValid(TransferDomainPatternConfigSchema, configs.value);
}

function normalizeFocusPatterns(value: unknown) {
  if (!Array.isArray(value)) {
    return;
  }
  const patterns = normalizeFocusOverridePatterns({
    focusOverridePatterns: value.filter((item) => typeof item === "string"),
  });
  return Result.isSuccess(patterns) ? patterns.value : undefined;
}

function normalizeSync(sync: Record<string, unknown>) {
  const searchEngines = normalizeEngines(sync.searchEngines);
  return compact({
    calendarTargets: Array.isArray(sync.calendarTargets)
      ? resolveCalendarTargets(sync.calendarTargets)
      : undefined,
    contextActions: Array.isArray(sync.contextActions)
      ? withUniqueIds(
          keepValid(
            TransferContextActionSchema,
            normalizeContextActions(sync.contextActions)
          )
        )
      : undefined,
    domainPatternConfigs: normalizeDomainPatterns(sync),
    focusOverridePatterns: normalizeFocusPatterns(sync.focusOverridePatterns),
    linkFormat: coerceLinkFormat(sync.linkFormat) ?? undefined,
    searchEngineGroups: normalizeGroups(
      sync.searchEngineGroups,
      searchEngines ?? DEFAULT_SEARCH_ENGINES
    ),
    searchEngines,
    textTemplates: normalizeTemplates(sync.textTemplates),
  });
}

export function normalizeSettingsForExport(
  areas: SettingsDataAreas
): SettingsDataAreas {
  return {
    local: normalizeLocal(areas.local),
    sync: normalizeSync(areas.sync),
  };
}
