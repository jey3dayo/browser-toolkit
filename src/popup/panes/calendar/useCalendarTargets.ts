import { Result } from "@praha/byethrow";
import { useEffect, useState } from "react";
import { t } from "@/i18n";
import type { PopupRuntime } from "@/popup/runtime";
import { createVerifiedMutationRunner } from "@/popup/utils/verified_mutation";
import { watchSyncSettings } from "@/popup/utils/watch_sync_settings";
import type { CalendarRegistrationTarget } from "@/shared_types";
import type { Notifier } from "@/ui/toast";
import {
  DEFAULT_CALENDAR_TARGETS,
  resolveCalendarTargets,
} from "@/utils/calendar_targets";
import { debugLog } from "@/utils/debug_log";
import { formatErrorLog } from "@/utils/errors";

export function useCalendarTargets(params: {
  runtime: PopupRuntime;
  notify: Notifier;
}): {
  targets: CalendarRegistrationTarget[];
  hasGoogle: boolean;
  hasIcs: boolean;
  toggleTarget: (target: CalendarRegistrationTarget) => void;
} {
  const { runtime, notify } = params;
  const [targets, setTargets] = useState<CalendarRegistrationTarget[]>(
    DEFAULT_CALENDAR_TARGETS
  );

  const hasGoogle = targets.includes("google");
  const hasIcs = targets.includes("ics");

  useEffect(
    () =>
      watchSyncSettings(runtime, ["calendarTargets"], {
        apply: (data) =>
          setTargets(resolveCalendarTargets(data.calendarTargets)),
        reportError: async (error) => {
          try {
            await debugLog(
              "CalendarPane.useEffect[runtime]",
              "failed",
              { error: formatErrorLog("", {}, error) },
              "error"
            );
          } catch {}
        },
      }).stop,
    [runtime]
  );

  const runTargetMutation = createVerifiedMutationRunner<
    CalendarRegistrationTarget[]
  >({
    applyRollback: setTargets,
    getCurrent: () => targets,
    isPersisted: (stored, next) =>
      JSON.stringify(stored) === JSON.stringify(resolveCalendarTargets(next)),
    lockName: "calendarTargets",
    readLatest: async () => {
      const data = await runtime.storageSyncGet(["calendarTargets"]);
      return Result.isFailure(data)
        ? null
        : resolveCalendarTargets(data.value.calendarTargets);
    },
    save: (next) => runtime.storageSyncSet({ calendarTargets: next }),
  });

  const toggleTarget = (target: CalendarRegistrationTarget): void => {
    // オン・オフは画面の表示で決め、最新の一覧にはその結果だけを反映する
    const include = !targets.includes(target);
    runTargetMutation((base) => {
      const others = base.filter((item) => item !== target);
      const next = include ? [...others, target] : others;
      return {
        applyNext: () => {
          setTargets(next);
        },
        next,
        onFailure: () => {
          notify.error(t("calendarPane.errors.saveFailed"));
        },
        onSuccess: () => {
          notify.success(t("calendarPane.success.saved"));
        },
      };
    }).catch(() => {});
  };

  return { hasGoogle, hasIcs, targets, toggleTarget };
}
