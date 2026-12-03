import type { ContextAction } from "@/context_actions";
import type { DomainPatternConfig } from "@/domain-pattern-configs";
import type { FocusOverrideStorageData } from "@/focus-override/patterns";
import type { ChatGptCredentials } from "@/schemas/chatgpt";
import type { NotionForm, NotionSiteForm } from "@/schemas/notion";
import type { NotionCache } from "@/schemas/notion_cache";
import type { SearchEngineGroup } from "@/search_engine_groups";
import type { SearchEngine } from "@/search_engine_types";
import type { SearchBlocklistRule } from "@/search-blocklist/types";
import type { CalendarRegistrationTarget } from "@/shared_types";
import type { TextTemplate } from "@/text_templates";
import type { Theme } from "@/ui/theme";
import type { LinkFormat } from "@/utils/link_format";

export type ActionHistoryEntry = {
  id: string;
  actionTitle: string;
  text: string;
  createdAt: number;
};

export type CopyTitleLinkFailure = {
  occurredAt: number;
  tabId: number;
  pageTitle: string;
  pageUrl: string;
  text: string;
  error: string;
  format?: LinkFormat;
};

export type LocalStorageData = {
  aiProvider?: string;
  aiModel?: string;
  aiCustomPrompt?: string;
  openaiApiToken?: string;
  anthropicApiToken?: string;
  zaiApiToken?: string;
  notionApiToken?: string;
  notionDestinationCache?: NotionCache;
  notionForms?: NotionForm[];
  notionLastFormId?: string;
  notionSiteForms?: NotionSiteForm[];
  // Sign in with ChatGPT。端末ごとの host ID と回転する refresh token を含むため sync に置かない
  chatgptCredentials?: ChatGptCredentials;
  chatgptClientId?: string;
  chatgptClientSubject?: string;
  chatgptHostId?: string;
  // 旧OpenAI専用キー（マイグレーション用に維持）
  openaiCustomPrompt?: string;
  openaiModel?: string;
  theme?: Theme;
  lastCopyTitleLinkFailure?: CopyTitleLinkFailure;
  debugMode?: boolean;
  actionHistory?: ActionHistoryEntry[];
  searchBlocklistRules?: SearchBlocklistRule[];
  // background が採番する単調増加 revision。SW 再起動で巻き戻らないよう永続化する
  searchBlocklistRevision?: number;
  selectedText?: string;
  selectedTextOrigin?: string;
  selectedTextUpdatedAt?: number;
};

export type SyncStorageData = {
  domainPatternConfigs?: DomainPatternConfig[];
  focusOverridePatterns?: FocusOverrideStorageData["focusOverridePatterns"];
  contextActions?: ContextAction[];
  linkFormat?: LinkFormat;
  calendarTargets?: CalendarRegistrationTarget[];
  searchEngines?: SearchEngine[];
  searchEngineGroups?: SearchEngineGroup[];
  textTemplates?: TextTemplate[];
};
