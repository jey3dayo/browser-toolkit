/**
 * 検索エンジングループ機能
 *
 * 複数の検索エンジンをまとめて検索するグループ機能です。
 * 例: 「通販・価格比較」グループでAmazon、楽天、価格.comなどを一括検索
 */

import type { SearchEngine } from "@/search_engine_types";
import { BUILTIN_SEARCH_ENGINE_IDS } from "@/search_engines";
import { isRecord } from "@/utils/guards";
import { generateId } from "@/utils/id_generator";
import { normalizeOptionalText } from "@/utils/text";

/**
 * 検索エンジングループ型
 */
export type SearchEngineGroup = {
  /**
   * グループID (例: "group:shopping-e8c8a7d5")
   */
  id: string;

  /**
   * コンテキストメニューに表示する名前
   */
  name: string;

  /**
   * グループに含まれる検索エンジンのIDリスト
   */
  engineIds: string[];

  /**
   * コンテキストメニューで有効にするかどうか
   */
  enabled: boolean;
};

/**
 * デフォルトの検索エンジングループID
 * 既存ストレージデータとの互換性のため、ID文字列自体は変更しない
 */
export const SEARCH_ENGINE_GROUP_IDS = {
  RETAIL_AND_FLEA_COMPARE: "group:deep-comparison-9a4c6d27",
  RETAIL_COMPARE: "group:daily-needs-5e2b8f14",
  SHOPPING: "group:shopping-e8c8a7d5",
  SNS_AND_VIDEO: "group:trend-9f3b2d1a",
} as const;

export const DEFAULT_SEARCH_ENGINE_GROUPS: SearchEngineGroup[] = [
  {
    enabled: true,
    engineIds: [
      BUILTIN_SEARCH_ENGINE_IDS.AMAZON_JP,
      BUILTIN_SEARCH_ENGINE_IDS.RAKUTEN,
      BUILTIN_SEARCH_ENGINE_IDS.KAKAKU,
      BUILTIN_SEARCH_ENGINE_IDS.YODOBASHI,
      BUILTIN_SEARCH_ENGINE_IDS.BICCAMERA,
    ],
    id: SEARCH_ENGINE_GROUP_IDS.RETAIL_COMPARE,
    name: "通販・価格比較",
  },
  {
    enabled: true,
    engineIds: [
      BUILTIN_SEARCH_ENGINE_IDS.KAKAKU,
      BUILTIN_SEARCH_ENGINE_IDS.AMAZON_JP,
      BUILTIN_SEARCH_ENGINE_IDS.RAKUTEN,
      BUILTIN_SEARCH_ENGINE_IDS.SOUNDHOUSE,
      BUILTIN_SEARCH_ENGINE_IDS.MERCARI,
      BUILTIN_SEARCH_ENGINE_IDS.YAHOO_AUCTIONS,
      BUILTIN_SEARCH_ENGINE_IDS.RAKUMA,
      BUILTIN_SEARCH_ENGINE_IDS.PAYPAY_FLEAMARKET,
    ],
    id: SEARCH_ENGINE_GROUP_IDS.RETAIL_AND_FLEA_COMPARE,
    name: "通販・フリマ比較",
  },
  {
    enabled: true,
    engineIds: [
      BUILTIN_SEARCH_ENGINE_IDS.X_TWITTER,
      BUILTIN_SEARCH_ENGINE_IDS.YOUTUBE,
      BUILTIN_SEARCH_ENGINE_IDS.GOOGLE,
    ],
    id: SEARCH_ENGINE_GROUP_IDS.SNS_AND_VIDEO,
    name: "SNS・動画",
  },
];

/**
 * 最大グループ数
 */
export const MAX_SEARCH_ENGINE_GROUPS = 10;

/**
 * グループIDを生成
 * @param name グループ名
 * @returns "group:xxx" 形式のID
 *
 * 名前の衝突を防ぐため、slugの末尾にハッシュsuffixを追加します。
 * 例: "お買い物" → "group:<8桁ハッシュ>"
 */
export function generateGroupId(name: string): string {
  return generateId(name, "group");
}

export function resolveGroupSearchEngines(
  group: SearchEngineGroup,
  engines: SearchEngine[]
): SearchEngine[] {
  return group.engineIds
    .map((engineId) => engines.find((engine) => engine.id === engineId))
    .filter((engine): engine is SearchEngine => engine?.enabled ?? false);
}

type SearchEngineGroupParts = {
  id: string | undefined;
  name: string | undefined;
  engineIds: string[] | undefined;
  enabled: boolean;
};

function buildSearchEngineGroup(
  parts: SearchEngineGroupParts
): SearchEngineGroup | null {
  if (!(parts.id && parts.name && parts.engineIds)) {
    return null;
  }
  return {
    enabled: parts.enabled,
    engineIds: parts.engineIds,
    id: parts.id,
    name: parts.name,
  };
}

/** Coerces an unknown stored value into a SearchEngineGroup, or null when it is invalid. */
function coerceSearchEngineGroup(value: unknown): SearchEngineGroup | null {
  if (!isRecord(value)) {
    return null;
  }
  const raw = value as Partial<SearchEngineGroup>;

  // engineIds のバリデーション
  let engineIds: string[] | undefined;
  if (Array.isArray(raw.engineIds)) {
    engineIds = raw.engineIds.filter(
      (id): id is string => typeof id === "string" && id.length > 0
    );
    if (engineIds.length === 0) {
      engineIds = undefined;
    }
  }

  return buildSearchEngineGroup({
    enabled: raw.enabled !== false,
    engineIds,
    id: normalizeOptionalText(raw.id),
    name: normalizeOptionalText(raw.name),
  });
}

/**
 * Normalizes search engine groups array from storage
 */
export function normalizeSearchEngineGroups(
  value: unknown
): SearchEngineGroup[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const groups: SearchEngineGroup[] = [];
  for (const item of value) {
    const group = coerceSearchEngineGroup(item);
    if (group) {
      groups.push(group);
    }
  }
  return groups.slice(0, MAX_SEARCH_ENGINE_GROUPS);
}
