import { type MouseEvent, useCallback } from "react";
import { Button } from "@/components/shared/Button";
import { ActionButtonsRow } from "@/components/shared/Layout";
import type { ContextAction } from "@/context_actions";

type Props = {
  actions: ContextAction[];
  onRun: (actionId: string, trigger: HTMLElement) => void;
  busy?: boolean;
};

type ActionButtonProps = {
  action: ContextAction;
  onRun: Props["onRun"];
  busy?: boolean;
};

function ActionButton({
  action,
  busy,
  onRun,
}: ActionButtonProps): React.JSX.Element {
  const handleClick = useCallback(
    (event: MouseEvent<HTMLElement>) => {
      if (!busy) {
        onRun(action.id, event.currentTarget);
      }
    },
    [action.id, busy, onRun]
  );

  return (
    <Button
      aria-disabled={busy}
      data-action-id={action.id}
      onClick={handleClick}
      type="button"
      variant="ghost"
    >
      {action.title}
    </Button>
  );
}

export function ActionButtons(props: Props): React.JSX.Element {
  return (
    <ActionButtonsRow>
      {props.actions.map((action) => (
        <ActionButton
          action={action}
          busy={props.busy}
          key={action.id}
          onRun={props.onRun}
        />
      ))}
    </ActionButtonsRow>
  );
}
