import type { Result } from "@praha/byethrow";
import { useState } from "react";
import { t } from "@/i18n";
import { type ListLoadState, useSyncList } from "@/popup/panes/SyncListPane";
import type { PopupPaneBaseProps } from "@/popup/panes/types";
import { persistWithRollback } from "@/popup/utils/persist";
import { requireTrimmedString } from "@/popup/utils/required-input";
import type { SearchEngine, SearchEngineEncoding } from "@/search_engine_types";
import {
  DEFAULT_SEARCH_ENGINES,
  isValidUrlTemplate,
  MAX_SEARCH_ENGINES,
  normalizeSearchEngines,
} from "@/search_engines";

export type SearchEnginesController = {
  loadState: ListLoadState;
  engines: SearchEngine[];
  nameInput: string;
  setNameInput: (value: string) => void;
  urlInput: string;
  setUrlInput: (value: string) => void;
  encodingInput: SearchEngineEncoding;
  setEncodingInput: (value: SearchEngineEncoding) => void;
  toggleEngineEnabled: (engineId: string, checked: boolean) => Promise<void>;
  addEngine: () => Promise<void>;
  removeEngine: (engineId: string) => Promise<void>;
  resetToDefaults: () => Promise<void>;
  handleReorder: (reorderedEngines: SearchEngine[]) => Promise<void>;
};

export function useSearchEnginesController(
  props: PopupPaneBaseProps
): SearchEnginesController {
  const {
    items: engines,
    setItems: setEngines,
    loadState,
  } = useSyncList(
    props.runtime,
    "searchEngines",
    DEFAULT_SEARCH_ENGINES,
    normalizeSearchEngines
  );
  const [nameInput, setNameInput] = useState("");
  const [urlInput, setUrlInput] = useState("");
  const [encodingInput, setEncodingInput] =
    useState<SearchEngineEncoding>("utf-8");

  const saveEngines = async (
    nextEngines: SearchEngine[]
  ): Promise<Result.Result<void, string>> =>
    await props.runtime.storageSyncSet({
      searchEngines: nextEngines,
    });

  const toggleEngineEnabled = async (
    engineId: string,
    checked: boolean
  ): Promise<void> => {
    const next = engines.map((engine) =>
      engine.id === engineId ? { ...engine, enabled: checked } : engine
    );
    await persistWithRollback({
      applyNext: () => {
        setEngines(next);
      },
      onFailure: () => {
        props.notify.error(t("searchEngines.errors.saveFailed"));
      },
      persist: () => saveEngines(next),
      rollback: () => {
        setEngines(engines);
      },
    });
  };

  const addEngine = async (): Promise<void> => {
    const name = requireTrimmedString({
      emptyMessage: t("searchEngines.errors.nameRequired"),
      notify: props.notify,
      value: nameInput,
    });
    if (!name) {
      return;
    }

    const urlTemplate = requireTrimmedString({
      emptyMessage: t("searchEngines.errors.urlTemplateRequired"),
      notify: props.notify,
      value: urlInput,
    });
    if (!urlTemplate) {
      return;
    }

    if (!isValidUrlTemplate(urlTemplate)) {
      props.notify.error(t("searchEngines.errors.queryRequired"));
      return;
    }

    if (engines.some((engine) => engine.name === name)) {
      props.notify.info(t("searchEngines.info.duplicate"));
      return;
    }

    if (engines.length >= MAX_SEARCH_ENGINES) {
      props.notify.error(
        t("searchEngines.errors.max", { count: MAX_SEARCH_ENGINES })
      );
      return;
    }

    const newEngine: SearchEngine = {
      enabled: true,
      id: `custom:${Date.now()}`,
      name,
      urlTemplate,
      ...(encodingInput === "shift_jis"
        ? { encoding: "shift_jis" as const }
        : {}),
    };

    const next: SearchEngine[] = [...engines, newEngine];
    await persistWithRollback({
      applyNext: () => {
        setEngines(next);
        setNameInput("");
        setUrlInput("");
        setEncodingInput("utf-8");
      },
      onFailure: () => {
        props.notify.error(t("searchEngines.errors.addFailed"));
      },
      onSuccess: () => {
        props.notify.success(t("searchEngines.success.added"));
      },
      persist: () => saveEngines(next),
      rollback: () => {
        setEngines(engines);
      },
    });
  };

  const removeEngine = async (engineId: string): Promise<void> => {
    const next = engines.filter((engine) => engine.id !== engineId);
    await persistWithRollback({
      applyNext: () => {
        setEngines(next);
      },
      onFailure: () => {
        props.notify.error(t("searchEngines.errors.deleteFailed"));
      },
      onSuccess: () => {
        props.notify.success(t("searchEngines.success.deleted"));
      },
      persist: () => saveEngines(next),
      rollback: () => {
        setEngines(engines);
      },
    });
  };

  const resetToDefaults = async (): Promise<void> => {
    await persistWithRollback({
      applyNext: () => {
        setEngines(DEFAULT_SEARCH_ENGINES);
      },
      onFailure: () => {
        props.notify.error(t("searchEngines.errors.resetFailed"));
      },
      onSuccess: () => {
        props.notify.success(t("searchEngines.success.reset"));
      },
      persist: () => saveEngines(DEFAULT_SEARCH_ENGINES),
      rollback: () => {
        setEngines(engines);
      },
    });
  };

  const handleReorder = async (
    reorderedEngines: SearchEngine[]
  ): Promise<void> => {
    await persistWithRollback({
      applyNext: () => {
        setEngines(reorderedEngines);
      },
      onFailure: () => {
        props.notify.error(t("searchEngines.errors.reorderFailed"));
      },
      onSuccess: () => {
        props.notify.success(t("searchEngines.success.reordered"));
      },
      persist: () => saveEngines(reorderedEngines),
      rollback: () => {
        setEngines(engines);
      },
    });
  };

  return {
    addEngine,
    encodingInput,
    engines,
    handleReorder,
    loadState,
    nameInput,
    removeEngine,
    resetToDefaults,
    setEncodingInput,
    setNameInput,
    setUrlInput,
    toggleEngineEnabled,
    urlInput,
  };
}
