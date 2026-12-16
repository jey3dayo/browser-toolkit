import { Result } from "@praha/byethrow";
import { t } from "@/i18n";
import { isRecord } from "@/utils/guards";
import { generateId } from "@/utils/id_generator";
import {
  compileSearchBlocklistPattern,
  normalizeSearchBlocklistPattern,
} from "./patterns";
import type { SearchBlocklistRule } from "./types";

export type { CompiledSearchBlocklistPattern } from "./patterns";
// biome-ignore lint/performance/noBarrelFile: Preserve the existing rules import path for pattern matching.
export {
  compileSearchBlocklistPattern,
  matchesCompiledSearchBlocklistPattern,
  matchesCompiledSearchBlocklistSchemeAndPath,
  matchesSearchBlocklistPattern,
  normalizeSearchBlocklistPattern,
  parseSearchBlocklistUrl,
} from "./patterns";

const SEARCH_BLOCKLIST_RULE_ID_PREFIX = "sbl";

const SEARCH_BLOCKLIST_RULE_LIMIT = 2000;

export function isSearchBlocklistRuleList(
  value: unknown
): value is SearchBlocklistRule[] {
  return Array.isArray(value) && value.every(isSearchBlocklistRule);
}

function isSearchBlocklistRule(value: unknown): value is SearchBlocklistRule {
  if (!isRecord(value)) {
    return false;
  }
  return (
    typeof value.id === "string" &&
    value.id.length > 0 &&
    typeof value.pattern === "string" &&
    typeof value.createdAt === "number" &&
    Number.isFinite(value.createdAt)
  );
}

export type SearchBlocklistRulePartition = {
  valid: SearchBlocklistRule[];
  invalid: unknown[];
  skippedCount: number;
};

export function partitionStoredSearchBlocklistRules(
  value: unknown
): SearchBlocklistRulePartition {
  if (!Array.isArray(value)) {
    return { invalid: [], skippedCount: 0, valid: [] };
  }

  const valid: SearchBlocklistRule[] = [];
  const invalid: unknown[] = [];
  for (const storedRule of value) {
    if (!isSearchBlocklistRule(storedRule)) {
      invalid.push(storedRule);
      continue;
    }
    const normalized = normalizeSearchBlocklistPattern(storedRule.pattern);
    if (Result.isFailure(normalized)) {
      invalid.push(storedRule);
      continue;
    }
    if (Result.isFailure(compileSearchBlocklistPattern(normalized.value))) {
      invalid.push(storedRule);
      continue;
    }
    valid.push({ ...storedRule, pattern: normalized.value });
  }
  return { invalid, skippedCount: invalid.length, valid };
}

export function listDisplayableSearchBlocklistRules(
  value: unknown
): SearchBlocklistRule[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.filter(isSearchBlocklistRule);
}

export type SearchBlocklistRuleMutation = {
  op: "add" | "remove" | "update" | "purgeCorrupted";
  pattern?: string;
  ruleIds?: string[];
  ruleId?: string;
};

function addSearchBlocklistRule(
  rules: SearchBlocklistRule[],
  pattern: string | undefined
): Result.Result<SearchBlocklistRule[], string> {
  if (typeof pattern !== "string") {
    return Result.fail(t("searchBlocklist.errors.patternRequired"));
  }
  const normalized = normalizeSearchBlocklistPattern(pattern);
  if (Result.isFailure(normalized)) {
    return normalized;
  }
  if (rules.some((rule) => rule.pattern === normalized.value)) {
    return Result.fail(t("searchBlocklist.info.duplicate"));
  }

  const nextRules = [
    ...rules,
    {
      createdAt: Date.now(),
      id: generateId(normalized.value, SEARCH_BLOCKLIST_RULE_ID_PREFIX),
      pattern: normalized.value,
    },
  ];
  const validated = validateSearchBlocklistRules(nextRules);
  if (Result.isFailure(validated)) {
    return validated;
  }
  return Result.succeed(nextRules);
}

function storedEntryId(entry: unknown): string | undefined {
  if (!isRecord(entry)) {
    return undefined;
  }
  return typeof entry.id === "string" && entry.id.length > 0
    ? entry.id
    : undefined;
}

function storedEntryCreatedAt(entry: unknown): number {
  if (
    isRecord(entry) &&
    typeof entry.createdAt === "number" &&
    Number.isFinite(entry.createdAt)
  ) {
    return entry.createdAt;
  }
  return Date.now();
}

function removeSearchBlocklistRules(
  partition: SearchBlocklistRulePartition,
  ruleIds: string[] | undefined
): Result.Result<SearchBlocklistRulePartition, string> {
  if (!Array.isArray(ruleIds)) {
    return Result.fail(t("searchBlocklist.errors.deleteFailed"));
  }
  const idsToRemove = new Set(ruleIds);
  const invalid = partition.invalid.filter((entry) => {
    const id = storedEntryId(entry);
    return id === undefined || !idsToRemove.has(id);
  });
  return Result.succeed({
    invalid,
    skippedCount: invalid.length,
    valid: partition.valid.filter((rule) => !idsToRemove.has(rule.id)),
  });
}

function updateSearchBlocklistRule(
  partition: SearchBlocklistRulePartition,
  ruleId: string | undefined,
  pattern: string | undefined
): Result.Result<SearchBlocklistRulePartition, string> {
  if (typeof pattern !== "string" || typeof ruleId !== "string") {
    return Result.fail(t("searchBlocklist.errors.saveFailed"));
  }
  const normalized = normalizeSearchBlocklistPattern(pattern);
  if (Result.isFailure(normalized)) {
    return normalized;
  }

  if (partition.valid.some((rule) => rule.id === ruleId)) {
    return Result.succeed({
      ...partition,
      valid: partition.valid.map((rule) =>
        rule.id === ruleId ? { ...rule, pattern: normalized.value } : rule
      ),
    });
  }

  const repairTarget = partition.invalid.find(
    (entry) => storedEntryId(entry) === ruleId
  );
  if (repairTarget === undefined) {
    return Result.fail(t("searchBlocklist.errors.saveFailed"));
  }
  const invalid = partition.invalid.filter((entry) => entry !== repairTarget);
  return Result.succeed({
    invalid,
    skippedCount: invalid.length,
    valid: [
      ...partition.valid,
      {
        createdAt: storedEntryCreatedAt(repairTarget),
        id: ruleId,
        pattern: normalized.value,
      },
    ],
  });
}

function purgeCorruptedSearchBlocklistRules(
  partition: SearchBlocklistRulePartition
): Result.Result<SearchBlocklistRulePartition, string> {
  // Drop every entry the partition counted as skipped (invalid) and keep
  // only the valid rules. This is the only way to remove stored entries
  // whose shape is too broken to appear in the popup list, since those
  // entries cannot be targeted by id.
  return Result.succeed({
    invalid: [],
    skippedCount: 0,
    valid: partition.valid,
  });
}

export type SearchBlocklistMutationOutcome = {
  persisted: unknown[];
  rules: SearchBlocklistRule[];
  skippedCount: number;
};

export function applySearchBlocklistRuleMutation(
  partition: SearchBlocklistRulePartition,
  mutation: SearchBlocklistRuleMutation
): Result.Result<SearchBlocklistMutationOutcome, string> {
  let next: Result.Result<SearchBlocklistRulePartition, string>;
  if (mutation.op === "add") {
    const added = addSearchBlocklistRule(partition.valid, mutation.pattern);
    next = Result.isFailure(added)
      ? added
      : Result.succeed({ ...partition, valid: added.value });
  } else if (mutation.op === "remove") {
    next = removeSearchBlocklistRules(partition, mutation.ruleIds);
  } else if (mutation.op === "purgeCorrupted") {
    next = purgeCorruptedSearchBlocklistRules(partition);
  } else {
    next = updateSearchBlocklistRule(
      partition,
      mutation.ruleId,
      mutation.pattern
    );
  }
  if (Result.isFailure(next)) {
    return next;
  }

  const persisted: unknown[] = [...next.value.valid, ...next.value.invalid];
  return Result.succeed({
    persisted,
    rules: listDisplayableSearchBlocklistRules(persisted),
    skippedCount: next.value.skippedCount,
  });
}

export function validateSearchBlocklistRules(
  rules: SearchBlocklistRule[]
): Result.Result<SearchBlocklistRule[], string> {
  if (rules.length > SEARCH_BLOCKLIST_RULE_LIMIT) {
    return Result.fail(
      t("searchBlocklist.errors.tooManyRules", {
        max: SEARCH_BLOCKLIST_RULE_LIMIT,
      })
    );
  }
  return Result.succeed(rules);
}
