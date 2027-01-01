const FORM_ID = "00000000-0000-4000-8000-000000000004";

export const TRANSFER_LOCAL = {
  aiCustomPrompt: "dummy prompt",
  aiModel: "dummy-model",
  aiProvider: "anthropic",
  anthropicApiToken: "dummy-anthropic-token",
  notionApiToken: "dummy-notion-token",
  notionForms: [
    {
      clipAction: "bookmark",
      databaseId: "00000000-0000-4000-8000-000000000001",
      dataSourceId: "00000000-0000-4000-8000-000000000002",
      defaults: [],
      detectExistingPages: false,
      id: FORM_ID,
      revision: 1,
      schemaVersion: 2,
    },
  ],
  notionLastFormId: FORM_ID,
  openaiApiToken: "dummy-openai-token",
  searchBlocklistRules: [
    { createdAt: 1, id: "rule-1", pattern: "*://a.test/*" },
  ],
  theme: "dark",
  zaiApiToken: "dummy-zai-token",
};

export const TRANSFER_SYNC = {
  calendarTargets: ["google"],
  contextActions: [
    { id: "custom:1", kind: "text", prompt: "prompt", title: "action" },
  ],
  domainPatternConfigs: [{ enableRowFilter: true, pattern: "a.test/*" }],
  focusOverridePatterns: ["*://a.test/*"],
  linkFormat: "markdown",
  searchEngineGroups: [
    { enabled: true, engineIds: ["custom:e1"], id: "group-1", name: "group" },
  ],
  searchEngines: [
    {
      enabled: true,
      id: "custom:e1",
      name: "engine",
      urlTemplate: "https://a.test/?q={query}",
    },
  ],
  textTemplates: [
    { content: "body", hidden: false, id: "template-1", title: "title" },
  ],
};

export function transferFile(
  overrides: Partial<{
    local: Record<string, unknown>;
    schemaVersion: number;
    sync: Record<string, unknown>;
  }> = {}
): string {
  return JSON.stringify({
    exportedAt: "2027-01-02T00:00:00.000Z",
    local: TRANSFER_LOCAL,
    schemaVersion: 6,
    sync: TRANSFER_SYNC,
    ...overrides,
  });
}
