import { Result } from "@praha/byethrow";
import { useCallback } from "react";
import { Button } from "@/components/shared/Button";
import type { PaneNavigator } from "@/popup/panes";
import type { PopupPaneBaseProps } from "@/popup/panes/types";
import {
  ensureNotionTokenConfigured,
  type TokenGuardDeps,
} from "@/popup/token_guard";

type NotionTokenGuardInput = Pick<PopupPaneBaseProps, "notify" | "runtime"> & {
  openTokenSettings: () => void;
};

export function useNotionTokenGuard({
  notify,
  openTokenSettings,
  runtime,
}: NotionTokenGuardInput) {
  const navigateFromGuard = useCallback<PaneNavigator>(
    () => openTokenSettings(),
    [openTokenSettings]
  );
  const showGuardNotification = useCallback<TokenGuardDeps["showNotification"]>(
    (options) => {
      if (typeof options === "string") {
        notify.error(options);
        return;
      }
      notify.error({
        description: options.action ? (
          <Button
            onClick={options.action.onClick}
            type="button"
            variant="toastActionLink"
          >
            {options.action.label}
          </Button>
        ) : undefined,
        title: options.message,
      });
    },
    [notify]
  );
  return useCallback(async () => {
    const token = await ensureNotionTokenConfigured({
      navigate: navigateFromGuard,
      showNotification: showGuardNotification,
      storageLocalGet: runtime.storageLocalGet,
    });
    return Result.isSuccess(token)
      ? token
      : Result.fail(
          token.error === "missing-token" ? "token-missing" : "storage"
        );
  }, [navigateFromGuard, runtime, showGuardNotification]);
}
