import { useId } from "react";
import { Button } from "@/components/shared/Button";
import { ConfirmDialog } from "@/components/shared/Dialog";
import { Fieldset } from "@/components/shared/Fieldset";
import { Input } from "@/components/shared/Input";
import { ButtonRow } from "@/components/shared/Layout";
import { ProgressStatus } from "@/components/shared/ProgressStatus";
import { Hint } from "@/components/shared/Typography";
import { t } from "@/i18n";
import { SettingsPaneCard } from "@/popup/panes/settings/SettingsPaneLayout";
import type { UseSettingsTransfer } from "@/popup/panes/settings/useSettingsTransfer";

type Props = {
  hasUnsavedEdits: boolean;
  transfer: UseSettingsTransfer;
};

export function SettingsTransferSection({
  hasUnsavedEdits,
  transfer,
}: Props): React.JSX.Element {
  const secretHintId = useId();
  const { state } = transfer;
  const busy = state.phase !== "idle";
  const progress =
    state.phase === "exporting" ||
    state.phase === "validating" ||
    state.phase === "importing"
      ? t(`settings.transfer.progress.${state.phase}`)
      : undefined;
  const pending = state.phase === "confirming" ? state.pending : null;

  return (
    <SettingsPaneCard busy={progress !== undefined} section="transfer">
      <Fieldset legend={t("settings.transfer.legend")} spacing="stack">
        <Hint>{t("settings.transfer.description")}</Hint>
        <Hint id={secretHintId}>{t("settings.transfer.secretHint")}</Hint>
        <ButtonRow>
          <Button
            aria-describedby={secretHintId}
            aria-disabled={busy || undefined}
            onClick={transfer.exportSettings}
            type="button"
            variant="primary"
          >
            {t("settings.transfer.export")}
          </Button>
          <Button
            aria-describedby={secretHintId}
            aria-disabled={busy || undefined}
            onClick={transfer.chooseFile}
            ref={transfer.importButtonRef}
            type="button"
            variant="outline"
          >
            {t("settings.transfer.import")}
          </Button>
        </ButtonRow>
        <Input
          accept=".json,application/json"
          data-testid="settings-transfer-file"
          hidden
          onChange={transfer.handleFileChange}
          ref={transfer.fileInputRef}
          type="file"
        />
        <div className="settings-operation-status settings-transfer-status">
          <div role="status">
            <ProgressStatus label={progress} />
          </div>
          {state.phase === "idle" && state.error ? (
            <Hint className="hint--danger" role="alert">
              {state.error}
            </Hint>
          ) : null}
        </div>
      </Fieldset>
      <ConfirmDialog
        cancelLabel={t("settings.transfer.confirm.cancel")}
        cancelVariant="outline"
        confirmLabel={t("settings.transfer.confirm.confirm")}
        confirmVariant="danger"
        description={t("settings.transfer.confirm.description")}
        finalFocus={transfer.importButtonRef}
        focusCancel
        onCancel={transfer.cancelImport}
        onConfirm={transfer.confirmImport}
        open={pending !== null}
        title={t("settings.transfer.confirm.title")}
      >
        {pending ? (
          <>
            <Hint className="settings-transfer-file">
              {t("settings.transfer.confirm.fileName", {
                name: pending.fileName,
              })}
            </Hint>
            <Hint>
              {t("settings.transfer.confirm.counts", {
                engines: pending.engines,
                forms: pending.forms,
                templates: pending.templates,
              })}
            </Hint>
            {hasUnsavedEdits ? (
              <Hint>{t("settings.transfer.confirm.unsaved")}</Hint>
            ) : null}
          </>
        ) : null}
      </ConfirmDialog>
    </SettingsPaneCard>
  );
}
