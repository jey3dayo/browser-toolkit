import { Result } from "@praha/byethrow";
import { useEffect, useMemo, useRef, useState } from "react";
import { t } from "@/i18n";
import type { PopupPaneBaseProps } from "@/popup/panes/types";
import { requireTrimmedString } from "@/popup/utils/required-input";
import { createVerifiedMutationRunner } from "@/popup/utils/verified_mutation";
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
import { addSyncSettingsListener } from "@/storage/sync_fallback";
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

  const updateEditingNameGroupId = (value: string | null): void => {
    editingNameGroupIdRef.current = value;
    setEditingNameGroupId(value);
  };

  const setNewGroupNameInput = (value: string): void => {
    setNewGroupNameInputValue(value);
    setNewGroupNameError(null);
  };

  useEffect(() => {
    let cancelled = false;

    // 読み取りが追い越されても、後から始めた読み取りの結果を残す
    let startedReads = 0;
    let appliedRead = 0;
    const startRead = (): number => {
      startedReads += 1;
      return startedReads;
    };
    const claimRead = (read: number): boolean => {
      if (cancelled || read < appliedRead) {
        return false;
      }
      appliedRead = read;
      return true;
    };

    const loadGroups = async (): Promise<void> => {
      const read = startRead();
      const data = await props.runtime.storageSyncGet([
        "searchEngineGroups",
        "searchEngines",
      ]);
      if (cancelled) {
        return;
      }

      if (Result.isFailure(data)) {
        if (appliedRead === 0) {
          setGroups(DEFAULT_SEARCH_ENGINE_GROUPS);
        }
        setEngines(DEFAULT_SEARCH_ENGINES);
        return;
      }

      const { searchEngineGroups, searchEngines } = data.value;
      if (claimRead(read)) {
        setGroups(resolveGroups(searchEngineGroups));
      }
      setEngines(
        searchEngines === undefined
          ? DEFAULT_SEARCH_ENGINES
          : normalizeSearchEngines(searchEngines)
      );
    };

    const reloadGroups = async (): Promise<void> => {
      const read = startRead();
      const data = await props.runtime.storageSyncGet(["searchEngineGroups"]);
      if (
        Result.isSuccess(data) &&
        claimRead(read) &&
        editingNameGroupIdRef.current === null
      ) {
        setGroups(resolveGroups(data.value.searchEngineGroups));
      }
    };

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

    loadGroups().catch(reportLoadFailure);

    const stopListening = addSyncSettingsListener(
      ["searchEngineGroups"],
      () => {
        reloadGroups().catch(reportLoadFailure);
      }
    );

    return () => {
      cancelled = true;
      stopListening();
    };
  }, [props.runtime]);

  const readLatestGroups = async (): Promise<SearchEngineGroup[] | null> => {
    const data = await props.runtime.storageSyncGet(["searchEngineGroups"]);
    if (Result.isFailure(data)) {
      return null;
    }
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
          setGroups(next);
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
    updateEditingNameGroupId(group.id);
    setEditingNameValue(group.name);
  };

  const cancelEditingGroupName = (): void => {
    updateEditingNameGroupId(null);
    setEditingNameValue("");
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
      if (base.some((g) => g.name === name && g.id !== groupId)) {
        props.notify.info(t("searchGroups.info.duplicate"));
        return null;
      }

      const next = base.map((g) => (g.id === groupId ? { ...g, name } : g));
      return {
        applyNext: () => {
          setGroups(next);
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
          setGroups(next);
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

      const newGroup: SearchEngineGroup = {
        enabled: true,
        engineIds: [engines[0].id],
        id: generateGroupId(name),
        name,
      };

      const next = [...base, newGroup];
      return {
        applyNext: () => {
          setGroups(next);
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
          setGroups(next);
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
        setGroups(DEFAULT_SEARCH_ENGINE_GROUPS);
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
      const byId = new Map(base.map((group) => [group.id, group]));
      const consumed = new Set<string>();
      const next: SearchEngineGroup[] = [];
      for (const group of reorderedGroups) {
        if (consumed.has(group.id)) {
          continue;
        }
        const latest = byId.get(group.id);
        if (!latest) {
          continue;
        }
        consumed.add(group.id);
        next.push(latest);
      }
      for (const group of base) {
        if (!consumed.has(group.id)) {
          next.push(group);
        }
      }
      return {
        applyNext: () => {
          setGroups(next);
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
