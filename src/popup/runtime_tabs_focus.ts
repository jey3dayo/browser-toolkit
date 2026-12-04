import { Result } from "@praha/byethrow";
import type {
  FocusOverrideDiagnosticSnapshot,
  PopupRuntime,
} from "@/popup/runtime";
import { hasChromeApi } from "@/popup/runtime_chrome";
import { toErrorMessage } from "@/utils/errors";
import { matchesAnyPattern } from "@/utils/url-pattern";

export function createFocusOverrideTabs(
  isExtensionPage: boolean
): Pick<
  PopupRuntime,
  "matchesFocusOverridePatterns" | "diagnoseFocusOverride"
> {
  const matchesFocusOverridePatterns: PopupRuntime["matchesFocusOverridePatterns"] =
    (patterns, url) => {
      if (!url.trim()) {
        return false;
      }
      return matchesAnyPattern(patterns, url);
    };

  const diagnoseFocusOverride: PopupRuntime["diagnoseFocusOverride"] = async (
    tabId
  ) => {
    if (!hasChromeApi(isExtensionPage, "scripting")) {
      return Result.fail(
        "拡張機能として開いてください（chrome-extension://...）"
      );
    }

    return await Result.try({
      catch: (error) =>
        toErrorMessage(error, "フォーカス維持の診断に失敗しました"),
      try: async () => {
        const injected = await chrome.scripting.executeScript<
          [],
          FocusOverrideDiagnosticSnapshot
        >({
          func: () => ({
            hasFocus: document.hasFocus(),
            hidden: document.hidden,
            markerPresent:
              document.documentElement?.getAttribute(
                "data-mbu-focus-override-applied"
              ) === "true",
            visibilityState: document.visibilityState,
          }),
          target: { tabId },
          world: "MAIN",
        });

        const snapshot = injected.at(0)?.result;
        if (!snapshot) {
          throw new Error("診断結果を取得できませんでした");
        }
        return snapshot;
      },
    });
  };

  return { diagnoseFocusOverride, matchesFocusOverridePatterns };
}
