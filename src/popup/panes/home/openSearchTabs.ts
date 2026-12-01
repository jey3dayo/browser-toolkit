import { Result } from "@praha/byethrow";
import type { PopupRuntime } from "@/popup/runtime";
import type { SearchEngine } from "@/search_engine_types";
import { buildEngineSearchUrl } from "@/search_engines";

export async function openSearchTabs(
  runtime: Pick<PopupRuntime, "getActiveTab" | "openUrl">,
  engines: SearchEngine[],
  rawQuery: string
): Promise<void> {
  const query = rawQuery.trim();
  if (!query || engines.length === 0) {
    return;
  }
  const activeTab = await runtime.getActiveTab();
  const tab = Result.isSuccess(activeTab) ? activeTab.value : null;
  const urls = engines.map((engine) =>
    buildEngineSearchUrl(engine, {
      query,
      title: tab?.title,
      url: tab?.url,
    })
  );
  for (const url of urls) {
    runtime.openUrl(url);
  }
}
