import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Button } from "@/components/shared/Button";
import { Field } from "@/components/shared/Field";
import { Fieldset } from "@/components/shared/Fieldset";
import { Input } from "@/components/shared/Input";
import { ButtonRow, PaneCard } from "@/components/shared/Layout";
import { t } from "@/i18n";
import { openSearchTabs } from "@/popup/panes/home/openSearchTabs";
import { useSearchTargets } from "@/popup/panes/home/useSearchTargets";
import type { PopupPaneBaseProps } from "@/popup/panes/types";
import type { SearchEngine } from "@/search_engine_types";
import { toErrorMessage } from "@/utils/errors";

type HomeSearchBarProps = PopupPaneBaseProps & {
  isActive: boolean;
};

type SearchButtonProps = {
  disabled: boolean;
  engines: SearchEngine[];
  label: string;
  onSearch: (engines: SearchEngine[]) => void;
};

function SearchButton({
  disabled,
  engines,
  label,
  onSearch,
}: SearchButtonProps): React.JSX.Element {
  const handleClick = useCallback(() => onSearch(engines), [engines, onSearch]);
  return (
    <Button
      disabled={disabled}
      onClick={handleClick}
      size="small"
      type="button"
      variant="outline"
    >
      {label}
    </Button>
  );
}

export function HomeSearchBar({
  isActive,
  notify,
  runtime,
}: HomeSearchBarProps): React.JSX.Element {
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [query, setQuery] = useState("");
  const targets = useSearchTargets(runtime);
  const canSearch = query.trim().length > 0;

  useEffect(() => {
    if (isActive) {
      inputRef.current?.focus();
    }
  }, [isActive]);

  const search = useCallback(
    (engines: SearchEngine[]) => {
      openSearchTabs(runtime, engines, query).catch((error: unknown) => {
        notify.error(toErrorMessage(error, t("homeSearch.openFailed")));
      });
    },
    [notify, query, runtime]
  );

  const handleKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLInputElement>) => {
      if (
        event.key !== "Enter" ||
        event.nativeEvent.isComposing ||
        event.keyCode === 229
      ) {
        return;
      }
      const [firstEngine] = targets.engines;
      if (firstEngine) {
        search([firstEngine]);
      }
    },
    [search, targets.engines]
  );

  return (
    <PaneCard>
      <Field htmlFor={inputId} label={t("homeSearch.label")}>
        <Input
          id={inputId}
          onKeyDown={handleKeyDown}
          onValueChange={setQuery}
          placeholder={t("homeSearch.placeholder")}
          ref={inputRef}
          type="search"
          value={query}
        />
      </Field>
      {targets.engines.length > 0 ? (
        <Fieldset legend={t("homeSearch.enginesLegend")} spacing="stack">
          <ButtonRow>
            {targets.engines.map((engine) => (
              <SearchButton
                disabled={!canSearch}
                engines={[engine]}
                key={engine.id}
                label={engine.name}
                onSearch={search}
              />
            ))}
          </ButtonRow>
        </Fieldset>
      ) : null}
      {targets.groups.length > 0 ? (
        <Fieldset legend={t("homeSearch.groupsLegend")} spacing="stack">
          <ButtonRow>
            {targets.groups.map(({ engines, group }) => (
              <SearchButton
                disabled={!canSearch}
                engines={engines}
                key={group.id}
                label={group.name}
                onSearch={search}
              />
            ))}
          </ButtonRow>
        </Fieldset>
      ) : null}
    </PaneCard>
  );
}
