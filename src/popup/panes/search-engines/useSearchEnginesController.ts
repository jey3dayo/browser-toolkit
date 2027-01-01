import { useCallback, useState } from "react";
import { t } from "@/i18n";
import { type ListLoadState, useSyncList } from "@/popup/panes/SyncListPane";
import type { PopupPaneBaseProps } from "@/popup/panes/types";
import { applyOrder } from "@/popup/utils/reorder";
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
  const saveEngines = useCallback(
    (nextEngines: SearchEngine[]) =>
      props.runtime.storageSyncSet({ searchEngines: nextEngines }),
    [props.runtime]
  );
  const {
    items: engines,
    setItems: setEngines,
    loadState,
    mutate,
  } = useSyncList(
    props.runtime,
    "searchEngines",
    DEFAULT_SEARCH_ENGINES,
    normalizeSearchEngines,
    saveEngines
  );
  const [nameInput, setNameInput] = useState("");
  const [urlInput, setUrlInput] = useState("");
  const [encodingInput, setEncodingInput] =
    useState<SearchEngineEncoding>("utf-8");

  const toggleEngineEnabled = (
    engineId: string,
    checked: boolean
  ): Promise<void> =>
    mutate((base) => {
      const next = base.map((engine) =>
        engine.id === engineId ? { ...engine, enabled: checked } : engine
      );
      return {
        applyNext: () => {
          setEngines(next);
        },
        next,
        onFailure: () => {
          props.notify.error(t("searchEngines.errors.saveFailed"));
        },
      };
    });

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

    const newEngine: SearchEngine = {
      enabled: true,
      id: `custom:${Date.now()}`,
      name,
      urlTemplate,
      ...(encodingInput === "shift_jis"
        ? { encoding: "shift_jis" as const }
        : {}),
    };

    await mutate((base) => {
      const added = base.some((engine) => engine.id === newEngine.id);
      if (!added && base.some((engine) => engine.name === name)) {
        props.notify.info(t("searchEngines.info.duplicate"));
        return null;
      }
      if (!added && base.length >= MAX_SEARCH_ENGINES) {
        props.notify.error(
          t("searchEngines.errors.max", { count: MAX_SEARCH_ENGINES })
        );
        return null;
      }

      const next = added ? base : [...base, newEngine];
      return {
        applyNext: () => {
          setEngines(next);
          setNameInput("");
          setUrlInput("");
          setEncodingInput("utf-8");
        },
        next,
        onFailure: () => {
          props.notify.error(t("searchEngines.errors.addFailed"));
        },
        onSuccess: () => {
          props.notify.success(t("searchEngines.success.added"));
        },
      };
    });
  };

  const removeEngine = (engineId: string): Promise<void> =>
    mutate((base) => {
      const next = base.filter((engine) => engine.id !== engineId);
      return {
        applyNext: () => {
          setEngines(next);
        },
        next,
        onFailure: () => {
          props.notify.error(t("searchEngines.errors.deleteFailed"));
        },
        onSuccess: () => {
          props.notify.success(t("searchEngines.success.deleted"));
        },
      };
    });

  const resetToDefaults = (): Promise<void> =>
    mutate(() => ({
      applyNext: () => {
        setEngines(DEFAULT_SEARCH_ENGINES);
      },
      next: DEFAULT_SEARCH_ENGINES,
      onFailure: () => {
        props.notify.error(t("searchEngines.errors.resetFailed"));
      },
      onSuccess: () => {
        props.notify.success(t("searchEngines.success.reset"));
      },
    }));

  const handleReorder = (reorderedEngines: SearchEngine[]): Promise<void> =>
    mutate((base) => {
      const next = applyOrder(base, reorderedEngines);
      return {
        applyNext: () => {
          setEngines(next);
        },
        next,
        onFailure: () => {
          props.notify.error(t("searchEngines.errors.reorderFailed"));
        },
        onSuccess: () => {
          props.notify.success(t("searchEngines.success.reordered"));
        },
      };
    });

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
