import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/shared/Button";
import { ButtonRow, PaneCard } from "@/components/shared/Layout";
import { ListItemRow } from "@/components/shared/ListItemRow";
import { Hint } from "@/components/shared/Typography";
import { t } from "@/i18n";
import type { PaneNavigator, PaneSurface } from "@/popup/panes";
import {
  loadNotionLocalState,
  type NotionLocalState,
} from "@/popup/panes/notion/notionLocalState";
import type { PopupPaneBaseProps } from "@/popup/panes/types";

export type NotionPaneProps = PopupPaneBaseProps & {
  navigate: PaneNavigator;
  surface: PaneSurface;
};

export function NotionPane({
  navigate,
  runtime,
}: NotionPaneProps): React.JSX.Element {
  const [local, setLocal] = useState<NotionLocalState>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    loadNotionLocalState(runtime).then((result) => {
      if (active) {
        setLocal(result);
      }
    });
    return () => {
      active = false;
    };
  }, [attempt, runtime]);

  const retry = useCallback(() => {
    setLocal({ status: "loading" });
    setAttempt((revision) => revision + 1);
  }, []);
  const openTokenSettings = useCallback(
    () => navigate("pane-settings", { focus: "notion-token" }),
    [navigate]
  );
  const manageForms = useCallback(
    () => navigate("pane-settings", { focus: "notion-forms" }),
    [navigate]
  );

  if (local.status === "loading") {
    return <Hint role="status">{t("notionPane.loading")}</Hint>;
  }
  if (
    local.status !== "ready" ||
    local.token === null ||
    local.forms === null
  ) {
    return (
      <PaneCard>
        <Hint role="alert">{t("notionPane.errors.storage")}</Hint>
        <ButtonRow>
          <Button type="button" onClick={retry}>
            {t("notionPane.retry")}
          </Button>
        </ButtonRow>
      </PaneCard>
    );
  }
  if (!local.token) {
    return (
      <PaneCard>
        <Hint>{t("notionPane.tokenMissing")}</Hint>
        <ButtonRow>
          <Button type="button" onClick={openTokenSettings}>
            {t("notionPane.openSettings")}
          </Button>
        </ButtonRow>
      </PaneCard>
    );
  }
  return (
    <PaneCard>
      {local.forms.length ? (
        local.forms.map((form) => (
          <ListItemRow
            key={form.id}
            meta={form.destinationLabel}
            title={form.name}
          />
        ))
      ) : (
        <Hint>{t("notionPane.empty")}</Hint>
      )}
      <ButtonRow>
        <Button type="button" onClick={manageForms}>
          {t(
            local.forms.length ? "notionPane.manage" : "notionPane.createForm"
          )}
        </Button>
      </ButtonRow>
    </PaneCard>
  );
}
