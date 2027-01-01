import { Result } from "@praha/byethrow";
import { cva, type VariantProps } from "class-variance-authority";
import type { ComponentPropsWithoutRef } from "react";
import { ButtonRow } from "@/components/shared/Layout";
import { Hint } from "@/components/shared/Typography";
import { t } from "@/i18n";
import type { ConnectionTest } from "@/popup/panes/settings/useSettingsState";
import { PROVIDER_CONFIGS } from "@/schemas/provider";
import { AI_TOKEN_PROVIDER_CHANGED } from "@/schemas/test-ai-token-response";

type SettingsPaneCardSection =
  "provider" | "token" | "model" | "prompt" | "theme" | "transfer" | "notion";

export type SettingsPaneCardProps = {
  busy?: boolean;
  children: React.ReactNode;
  section: SettingsPaneCardSection;
};

const settingsPaneCardClassName = cva("settings-pane-card");
const settingsPaneOverviewClassName = cva("stack-sm settings-pane-overview");

export function SettingsPaneCard({
  busy,
  children,
  section,
}: SettingsPaneCardProps): React.JSX.Element {
  return (
    <section
      aria-busy={busy}
      className={settingsPaneCardClassName()}
      data-section={section}
      data-testid="settings-card"
    >
      {children}
    </section>
  );
}

export function SettingsPaneOverview({
  className,
  ...props
}: ComponentPropsWithoutRef<"section">): React.JSX.Element {
  return (
    <section
      className={settingsPaneOverviewClassName({ className })}
      data-testid="settings-overview"
      {...props}
    />
  );
}

const settingsTokenActionRowVariants = cva("", {
  variants: {
    tone: {
      danger: "settings-token-danger-actions",
      primary: "settings-token-primary-actions",
    },
  },
});

export type SettingsTokenActionRowProps = React.ComponentProps<
  typeof ButtonRow
> &
  VariantProps<typeof settingsTokenActionRowVariants>;

export function SettingsTokenActionRow({
  className,
  tone,
  ...props
}: SettingsTokenActionRowProps): React.JSX.Element {
  return (
    <ButtonRow
      className={settingsTokenActionRowVariants({ className, tone })}
      {...props}
    />
  );
}

export function SettingsConnectionStatus({
  connection,
}: {
  connection: ConnectionTest;
}): React.JSX.Element {
  let message: React.ReactNode;
  if (connection.status !== "idle") {
    const provider = PROVIDER_CONFIGS[connection.provider].label;
    if (connection.status === "running") {
      message = t("settings.progress.testingConnection", { provider });
    } else if (Result.isSuccess(connection.result)) {
      message = t("settings.success.tokenOk", { provider });
    } else {
      message = (
        <Hint className="hint--danger">
          {t("settings.errors.tokenTestFailed", { provider })}{" "}
          {connection.result.error === AI_TOKEN_PROVIDER_CHANGED
            ? t("settings.errors.connectionRequiresReload")
            : connection.result.error}
        </Hint>
      );
    }
  }
  return (
    <div className="settings-operation-status" role="status">
      {message}
    </div>
  );
}
