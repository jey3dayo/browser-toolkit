import { useCallback, useRef } from "react";
import { CHATGPT_USAGE_URL } from "@/ai/chatgpt/oauth";
import { Button } from "@/components/shared/Button";
import { Fieldset } from "@/components/shared/Fieldset";
import { ButtonRow } from "@/components/shared/Layout";
import { Hint } from "@/components/shared/Typography";
import { t } from "@/i18n";
import {
  SettingsConnectionStatus,
  SettingsPaneCard,
} from "@/popup/panes/settings/SettingsPaneLayout";
import {
  type UseChatGptAccount,
  useChatGptAccount,
} from "@/popup/panes/settings/useChatGptAccount";
import type { ConnectionTest } from "@/popup/panes/settings/useSettingsState";
import type { PopupPaneBaseProps } from "@/popup/panes/types";
import { ignoreRejection } from "@/utils/ignore_rejection";

function runSafely(action: () => Promise<void>): () => void {
  return () => {
    ignoreRejection(
      action(),
      "SettingsChatGptAccountSection: failures are reported through notify"
    );
  };
}

function StatusBody({
  account,
  disabled,
}: {
  account: UseChatGptAccount;
  disabled?: boolean;
}): React.JSX.Element {
  const { auth, authReadError, checkingAuth } = account;
  if (checkingAuth || (auth === null && authReadError === null)) {
    return <Hint>{t("settings.chatgpt.loading")}</Hint>;
  }
  if (auth === null) {
    return (
      <Hint className="hint--danger">
        {t("settings.chatgpt.readFailedTitle")} {authReadError}
      </Hint>
    );
  }
  switch (auth.status) {
    case "signedOut":
      return <Hint>{t("settings.chatgpt.signedOutDescription")}</Hint>;
    case "pending":
      return (
        <p className="chatgpt-account-title">
          {t("settings.chatgpt.pendingTitle")}
        </p>
      );
    case "signedIn":
      return (
        <>
          <p className="chatgpt-account-title">
            {t("settings.chatgpt.signedInTitle")}
          </p>
          {auth.email ? <Hint>{auth.email}</Hint> : null}
          {auth.errorMessage ? (
            <Hint className="hint--danger">{auth.errorMessage}</Hint>
          ) : null}
          <Hint>{t("settings.chatgpt.signedInHint")}</Hint>
          <Hint>
            {disabled ? (
              t("settings.chatgpt.manageUsage")
            ) : (
              <a
                aria-label={t("settings.chatgpt.manageUsageLabel")}
                className="chatgpt-account-link"
                href={CHATGPT_USAGE_URL}
                rel="noopener noreferrer"
                target="_blank"
              >
                {t("settings.chatgpt.manageUsage")}
              </a>
            )}
          </Hint>
        </>
      );
    default:
      return (
        <>
          <p className="chatgpt-account-title">
            {t("settings.chatgpt.failedTitle")}
          </p>
          <Hint className="hint--danger">
            {auth.errorMessage ?? t("settings.chatgpt.errors.failedFallback")}
          </Hint>
        </>
      );
  }
}

function signInLabel(account: UseChatGptAccount): string {
  if (account.opening) {
    return t("settings.chatgpt.openingBrowser");
  }
  if (account.authReadError !== null) {
    return t("settings.chatgpt.retryAuth");
  }
  switch (account.auth?.status) {
    case "pending":
      return t("settings.chatgpt.reopenSignIn");
    case "failed":
      return t("settings.chatgpt.retrySignIn");
    default:
      return t("settings.chatgpt.signIn");
  }
}

function attachActionRef(
  ref: React.Ref<HTMLElement> | undefined,
  button: HTMLElement
): (() => void) | undefined {
  if (typeof ref === "function") {
    const cleanup = ref(button);
    return (
      cleanup ??
      (() => {
        ref(null);
      })
    );
  }
  if (ref) {
    ref.current = button;
    return () => {
      ref.current = null;
    };
  }
  return undefined;
}

function Actions({
  account,
  actionRef,
  disabled,
  retryButtonRef,
  retrying,
  testDisabled,
  testRunning,
}: {
  account: UseChatGptAccount;
  actionRef?: React.Ref<HTMLElement>;
  disabled?: boolean;
  retryButtonRef: React.Ref<HTMLElement>;
  retrying: boolean;
  testDisabled?: boolean;
  testRunning?: boolean;
}): React.JSX.Element {
  const { auth, authReadError, opening, busy } = account;
  const testUnavailable = disabled || busy || (testDisabled && !testRunning);

  if (auth?.status === "signedIn") {
    return (
      <ButtonRow data-testid="chatgpt-actions">
        <Button
          aria-disabled={testRunning || undefined}
          data-testid="chatgpt-test"
          disabled={testUnavailable}
          key="chatgpt-test"
          onClick={testRunning ? undefined : runSafely(account.testConnection)}
          ref={testUnavailable ? undefined : actionRef}
          type="button"
          variant="ghost"
        >
          {t("settings.chatgpt.testConnection")}
        </Button>
        <Button
          data-testid="chatgpt-sign-out"
          disabled={disabled || busy || testRunning}
          onClick={runSafely(account.signOut)}
          type="button"
          variant="danger"
        >
          {t("settings.chatgpt.signOut")}
        </Button>
      </ButtonRow>
    );
  }

  const readFailed = authReadError !== null;
  const actionId = readFailed ? "chatgpt-retry-auth" : "chatgpt-sign-in";
  const hidden = auth === null && !readFailed;
  const unavailable = disabled || opening || hidden;
  const action = readFailed ? account.retryAuth : account.signIn;
  const signInRef = unavailable ? undefined : actionRef;

  return (
    <ButtonRow
      aria-hidden={hidden || undefined}
      data-testid="chatgpt-actions"
      style={hidden ? { visibility: "hidden" } : undefined}
    >
      <Button
        aria-disabled={retrying || undefined}
        data-testid={actionId}
        disabled={unavailable}
        key={actionId}
        onClick={retrying ? undefined : runSafely(action)}
        ref={readFailed ? retryButtonRef : signInRef}
        type="button"
        variant={auth?.status === "pending" ? "ghost" : "primary"}
      >
        {signInLabel(account)}
      </Button>
    </ButtonRow>
  );
}

export function SettingsChatGptAccountSection(
  props: PopupPaneBaseProps & {
    actionRef?: React.Ref<HTMLElement>;
    busy?: boolean;
    disabled?: boolean;
    connection?: ConnectionTest;
    onAuthChange?: () => void;
    testConnection: () => Promise<void>;
    testDisabled?: boolean;
  }
): React.JSX.Element {
  const statusRef = useRef<HTMLDivElement>(null);
  const testRunning = props.connection?.status === "running";
  const account = useChatGptAccount({
    ...props,
    settingsUnavailable: props.disabled,
    testRunning,
  });
  const retryActionRef =
    props.disabled || account.opening || account.checkingAuth
      ? undefined
      : props.actionRef;
  const retryButtonRef = useCallback(
    (button: HTMLElement | null) => {
      if (!button) {
        return;
      }
      const detachAction = attachActionRef(retryActionRef, button);
      return () => {
        detachAction?.();
        const document = button.ownerDocument;
        if (document.activeElement === button) {
          queueMicrotask(() => {
            if (
              !button.isConnected &&
              document.activeElement === document.body
            ) {
              statusRef.current?.focus();
            }
          });
        }
      };
    },
    [retryActionRef]
  );
  const retrying = account.checkingAuth && account.authReadError !== null;
  const accountStatus = account.checkingAuth
    ? "loading"
    : (account.auth?.status ??
      (account.authReadError === null ? "loading" : "readFailed"));

  return (
    <SettingsPaneCard
      busy={props.busy || accountStatus === "loading"}
      section="token"
    >
      <Fieldset
        legend={t(props.busy ? "settings.auth" : "settings.chatgpt.legend")}
        spacing="stack"
      >
        <div
          aria-live="polite"
          className="chatgpt-account-status"
          data-testid="chatgpt-status"
          ref={statusRef}
          tabIndex={-1}
        >
          <div
            className="chatgpt-account-state"
            data-status={accountStatus}
            key={accountStatus}
          >
            {props.busy ? (
              <Hint>{t("settings.progress.waitingForAuth")}</Hint>
            ) : (
              <StatusBody account={account} disabled={props.disabled} />
            )}
          </div>
        </div>
      </Fieldset>
      <Actions
        account={account}
        actionRef={account.checkingAuth ? undefined : props.actionRef}
        disabled={props.disabled || (account.checkingAuth && !retrying)}
        retryButtonRef={retryButtonRef}
        retrying={retrying}
        testDisabled={props.testDisabled}
        testRunning={testRunning}
      />
      {props.connection ? (
        <SettingsConnectionStatus connection={props.connection} />
      ) : null}
    </SettingsPaneCard>
  );
}
