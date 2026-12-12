import { cva, type VariantProps } from "class-variance-authority";
import type { ComponentPropsWithoutRef } from "react";
import { ButtonRow } from "@/components/shared/Layout";

type SettingsPaneCardSection =
  | "provider"
  | "token"
  | "model"
  | "prompt"
  | "theme"
  | "notion";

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
