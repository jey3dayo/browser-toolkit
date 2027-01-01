import { Result } from "@praha/byethrow";
import { useEffect, useMemo, useRef, useState } from "react";
import { t } from "@/i18n";
import type { PopupPaneBaseProps } from "@/popup/panes/types";
import { applyOrder } from "@/popup/utils/reorder";
import { requireTrimmedString } from "@/popup/utils/required-input";
import { createVerifiedMutationRunner } from "@/popup/utils/verified_mutation";
import { watchSyncSettings } from "@/popup/utils/watch_sync_settings";
import {
  DEFAULT_SEARCH_ENGINE_GROUPS,
  generateGroupId,
  MAX_SEARCH_ENGINE_GROUPS,
  normalizeSearchEngineGroups,
  type SearchEngineGroup,
} from "@/search_engine_groups";
import type { SearchEngine } from "@/search_engine_types";
import {
  DEFAULT_SEARCH_ENGINES,
  normalizeSearchEngines,
} from "@/search_engines";
import { debugLog } from "@/utils/debug_log";
import { formatErrorLog } from "@/utils/errors";

export type SearchGroupsState = {
  groups: SearchEngineGroup[];
  engines: SearchEngine[];
  enginesById: Map<string, SearchEngine>;
  expandedGroupId: string | null;
  editingNameGroupId: string | null;
  editingNameValue: string;
  newGroupNameInput: string;
  newGroupNameError: string | null;
  setEditingNameValue: (value: string) => void;
  setNewGroupNameInput: (value: string) => void;
  toggleGroupEnabled: (groupId: string, checked: boolean) => Promise<void>;
  toggleGroupExpand: (groupId: string) => void;
  startEditingGroupName: (group: SearchEngineGroup) => void;
  cancelEditingGroupName: () => void;
  saveGroupName: (groupId: string) => Promise<void>;
  toggleEngineInGroup: (
    groupId: string,
    engineId: string,
    isIncluded: boolean
  ) => Promise<void>;
  addNewGroup: () => Promise<void>;
  removeGroup: (groupId: string) => Promise<void>;
  resetToDefaults: () => Promise<void>;
  handleReorder: (reorderedGroups: SearchEngineGroup[]) => Promise<void>;
};

function resolveGroups(raw: unknown): SearchEngineGroup[] {
  return raw === undefined
    ? DEFAULT_SEARCH_ENGINE_GROUPS
    : normalizeSearchEngineGroups(raw);
}

function resolveEngines(raw: unknown): SearchEngine[] {
  return raw === undefined
    ? DEFAULT_SEARCH_ENGINES
    : normalizeSearchEngines(raw);
}

export function useSearchGroupsState(
  props: PopupPaneBaseProps
): SearchGroupsState {
  const [groups, setGroups] = useState<SearchEngineGroup[]>([]);
  const [engines, setEngines] = useState<SearchEngine[]>([]);
  const [expandedGroupId, setExpandedGroupId] = useState<string | null>(null);
  const [editingNameGroupId, setEditingNameGroupId] = useState<string | null>(
    null
  );
  const [editingNameValue, setEditingNameValue] = useState("");
  const [newGroupNameInput, setNewGroupNameInputValue] = useState("");
  const [newGroupNameError, setNewGroupNameError] = useState<string | null>(
    null
  );
  const editingNameGroupIdRef = useRef<string | null>(null);

  // 名前の編集中に届いた一覧は保留し、編集を閉じるか切り替えるときに反映する
  const heldGroupsRef = useRef<SearchEngineGroup[] | null>(null);

  const updateEditingNameGroupId = (value: string | null): void => {
    editingNameGroupIdRef.current = value;
    setEditingNameGroupId(value);
  };

  const showGroups = (next: SearchEngineGroup[]): void => {
    heldGroupsRef.current = null;
    setGroups(next);
  };

  const showHeldGroups = (): SearchEngineGroup[] | null => {
    const held = heldGroupsRef.current;
    if (held) {
      showGroups(held);
    }
    return held;
  };

  const setNewGroupNameInput = (value: string): void => {
    setNewGroupNameInputValue(value);
    setNewGroupNameError(null);
  };

  // 追加するグループには、保存の直前に読んだ検索エンジンを使う
  const latestEnginesRef = useRef<SearchEngine[]>([]);

  useEffect(() => {
    let loaded = false;

    const reportLoadFailure = async (error: unknown): Promise<void> => {
      try {
        await debugLog(
          "SearchGroupsPane.useEffect[props.runtime]",
          "failed",
          { error: formatErrorLog("", {}, error) },
          "error"
        );
      } catch {}
    };

    return watchSyncSettings(
      props.runtime,
      ["searchEngineGroups", "searchEngines"],
      {
        apply: ({ searchEngineGroups, searchEngines }) => {
          setEngines(resolveEngines(searchEngines));
          const next = resolveGroups(searchEngineGroups);
          if (loaded && editingNameGroupIdRef.current !== null) {
            heldGroupsRef.current = next;
            return;
          }
          loaded = true;
          heldGroupsRef.current = null;
          setGroups(next);
        },
        fail: () => {
          setGroups(DEFAULT_SEARCH_ENGINE_GROUPS);
          setEngines(DEFAULT_SEARCH_ENGINES);
        },
        reportError: reportLoadFailure,
      }
    ).stop;
  }, [props.runtime]);

  const readLatestGroups = async (): Promise<SearchEngineGroup[] | null> => {
    const data = await props.runtime.storageSyncGet([
      "searchEngineGroups",
      "searchEngines",
    ]);
    if (Result.isFailure(data)) {
      latestEnginesRef.current = engines;
      return null;
    }
    latestEnginesRef.current = resolveEngines(data.value.searchEngines);
    return resolveGroups(data.value.searchEngineGroups);
  };

  const enginesById = useMemo(
    () => new Map(engines.map((engine) => [engine.id, engine])),
    [engines]
  );

  const saveGroups = async (
    nextGroups: SearchEngineGroup[]
  ): Promise<Result.Result<void, string>> =>
    await props.runtime.storageSyncSet({
      searchEngineGroups: nextGroups,
    });

  const runGroupMutation = createVerifiedMutationRunner<SearchEngineGroup[]>({
    applyRollback: (previous) => {
      setGroups(previous);
    },
    getCurrent: () => groups,
    isPersisted: (stored, next) =>
      JSON.stringify(normalizeSearchEngineGroups(stored)) ===
      JSON.stringify(normalizeSearchEngineGroups(next)),
    lockName: "searchEngineGroups",
    readLatest: readLatestGroups,
    save: saveGroups,
  });

  const toggleGroupEnabled = (groupId: string, checked: boolean) =>
    runGroupMutation((base) => {
      const next = base.map((group) =>
        group.id === groupId ? { ...group, enabled: checked } : group
      );
      return {
        applyNext: () => {
          showGroups(next);
        },
        next,
        onFailure: () => {
          props.notify.error(t("searchGroups.errors.saveFailed"));
        },
      };
    });

  const toggleGroupExpand = (groupId: string): void => {
    setExpandedGroupId((prev) => (prev === groupId ? null : groupId));
  };

  const startEditingGroupName = (group: SearchEngineGroup): void => {
    const latest = showHeldGroups()?.find((item) => item.id === group.id);
    updateEditingNameGroupId(group.id);
    setEditingNameValue((latest ?? group).name);
  };

  const cancelEditingGroupName = (): void => {
    updateEditingNameGroupId(null);
    setEditingNameValue("");
    showHeldGroups();
  };

  const saveGroupName = (groupId: string): Promise<void> => {
    const name = requireTrimmedString({
      emptyMessage: t("searchGroups.errors.nameRequired"),
      notify: props.notify,
      value: editingNameValue,
    });
    if (!name) {
      return Promise.resolve();
    }

    return runGroupMutation((base) => {
      // 取り込みなどで対象が消えていたら、保存できたことにしない
      if (!base.some((g) => g.id === groupId)) {
        props.notify.error(t("searchGroups.errors.updateFailed"));
        return null;
      }

      if (base.some((g) => g.name === name && g.id !== groupId)) {
        props.notify.info(t("searchGroups.info.duplicate"));
        return null;
      }

      const next = base.map((g) => (g.id === groupId ? { ...g, name } : g));
      return {
        applyNext: () => {
          showGroups(next);
          cancelEditingGroupName();
        },
        next,
        onFailure: () => {
          props.notify.error(t("searchGroups.errors.updateFailed"));
        },
      };
    });
  };

  const toggleEngineInGroup = (
    groupId: string,
    engineId: string,
    isIncluded: boolean
  ) =>
    runGroupMutation((base) => {
      const group = base.find((g) => g.id === groupId);
      if (!group) {
        return null;
      }

      if (!isIncluded && group.engineIds.length <= 1) {
        props.notify.error(t("searchGroups.errors.minEngine"));
        return null;
      }

      let nextEngineIds: string[];
      if (isIncluded) {
        nextEngineIds = group.engineIds.includes(engineId)
          ? group.engineIds
          : [...group.engineIds, engineId];
      } else {
        nextEngineIds = group.engineIds.filter((id) => id !== engineId);
      }

      const next = base.map((g) =>
        g.id === groupId ? { ...g, engineIds: nextEngineIds } : g
      );
      return {
        applyNext: () => {
          showGroups(next);
        },
        next,
        onFailure: () => {
          props.notify.error(t("searchGroups.errors.saveFailed"));
        },
      };
    });

  const addNewGroup = (): Promise<void> => {
    const name = newGroupNameInput.trim();
    if (!name) {
      setNewGroupNameError(t("searchGroups.errors.nameRequired"));
      return Promise.resolve();
    }

    if (engines.length === 0) {
      props.notify.error(t("searchGroups.errors.enginesNotLoaded"));
      return Promise.resolve();
    }

    return runGroupMutation((base) => {
      if (base.some((g) => g.name === name)) {
        setNewGroupNameError(t("searchGroups.info.duplicate"));
        return null;
      }

      if (base.length >= MAX_SEARCH_ENGINE_GROUPS) {
        props.notify.error(
          t("searchGroups.errors.max", { count: MAX_SEARCH_ENGINE_GROUPS })
        );
        return null;
      }

      const [firstEngine] = latestEnginesRef.current;
      if (!firstEngine) {
        props.notify.error(t("searchGroups.errors.enginesNotLoaded"));
        return null;
      }

      const newGroup: SearchEngineGroup = {
        enabled: true,
        engineIds: [firstEngine.id],
        id: generateGroupId(name),
        name,
      };

      const next = [...base, newGroup];
      return {
        applyNext: () => {
          showGroups(next);
          setNewGroupNameInput("");
          setExpandedGroupId(newGroup.id);
        },
        next,
        onFailure: () => {
          props.notify.error(t("searchGroups.errors.addFailed"));
        },
        onSuccess: () => {
          props.notify.success(t("searchGroups.success.added"));
        },
      };
    });
  };

  const removeGroup = (groupId: string) =>
    runGroupMutation((base) => {
      const next = base.filter((group) => group.id !== groupId);
      return {
        applyNext: () => {
          showGroups(next);
          if (expandedGroupId === groupId) {
            setExpandedGroupId(null);
          }
        },
        next,
        onFailure: () => {
          props.notify.error(t("searchGroups.errors.deleteFailed"));
        },
        onSuccess: () => {
          props.notify.success(t("searchGroups.success.deleted"));
        },
      };
    });

  const resetToDefaults = () =>
    runGroupMutation(() => ({
      applyNext: () => {
        showGroups(DEFAULT_SEARCH_ENGINE_GROUPS);
        setExpandedGroupId(null);
        cancelEditingGroupName();
      },
      next: DEFAULT_SEARCH_ENGINE_GROUPS,
      onFailure: () => {
        props.notify.error(t("searchGroups.errors.resetFailed"));
      },
      onSuccess: () => {
        props.notify.success(t("searchGroups.success.reset"));
      },
    }));

  const handleReorder = (reorderedGroups: SearchEngineGroup[]) =>
    runGroupMutation((base) => {
      const next = applyOrder(base, reorderedGroups);
      return {
        applyNext: () => {
          showGroups(next);
        },
        next,
        onFailure: () => {
          props.notify.error(t("searchGroups.errors.reorderFailed"));
        },
        onSuccess: () => {
          props.notify.success(t("searchGroups.success.reordered"));
        },
      };
    });

  return {
    addNewGroup,
    cancelEditingGroupName,
    editingNameGroupId,
    editingNameValue,
    engines,
    enginesById,
    expandedGroupId,
    groups,
    handleReorder,
    newGroupNameError,
    newGroupNameInput,
    removeGroup,
    resetToDefaults,
    saveGroupName,
    setEditingNameValue,
    setNewGroupNameInput,
    startEditingGroupName,
    toggleEngineInGroup,
    toggleGroupEnabled,
    toggleGroupExpand,
  };
}
