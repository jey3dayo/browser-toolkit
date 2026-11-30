import { Dialog as BaseDialog } from "@base-ui/react/dialog";
import { useCallback } from "react";
import { Button } from "@/components/shared/Button";
import { ButtonRow, Stack } from "@/components/shared/Layout";
import { Hint, PaneTitle } from "@/components/shared/Typography";

type DialogPortalContainer = React.ComponentProps<
  typeof BaseDialog.Portal
>["container"];

type DrawerDialogInitialFocus = React.ComponentProps<
  typeof BaseDialog.Popup
>["initialFocus"];

export type DrawerDialogProps = Omit<
  React.ComponentProps<typeof BaseDialog.Root>,
  "children"
> & {
  children: React.ReactNode;
  initialFocus?: DrawerDialogInitialFocus;
  popupAriaLabel: string;
  popupClassName?: string;
  popupRef?: React.Ref<HTMLDivElement>;
  portalContainer?: DialogPortalContainer;
  trigger: React.ReactNode;
  triggerAriaLabel: string;
  triggerClassName?: string;
  triggerRef?: React.Ref<HTMLButtonElement>;
};

export function DrawerDialog({
  children,
  initialFocus,
  popupAriaLabel,
  popupClassName,
  popupRef,
  portalContainer,
  trigger,
  triggerAriaLabel,
  triggerClassName,
  triggerRef,
  ...props
}: DrawerDialogProps): React.JSX.Element {
  return (
    <BaseDialog.Root {...props}>
      <BaseDialog.Trigger
        aria-label={triggerAriaLabel}
        className={triggerClassName}
        ref={triggerRef}
      >
        {trigger}
      </BaseDialog.Trigger>
      <BaseDialog.Portal container={portalContainer}>
        <BaseDialog.Popup
          aria-label={popupAriaLabel}
          className={popupClassName}
          initialFocus={initialFocus}
          ref={popupRef}
        >
          {children}
        </BaseDialog.Popup>
      </BaseDialog.Portal>
    </BaseDialog.Root>
  );
}

type ConfirmDialogProps = {
  cancelLabel: string;
  confirmLabel: string;
  description: string;
  finalFocus?: React.ComponentProps<typeof BaseDialog.Popup>["finalFocus"];
  onCancel: () => void;
  onConfirm: () => void;
  open: boolean;
  title: string;
};

export function ConfirmDialog({
  cancelLabel,
  confirmLabel,
  description,
  finalFocus,
  onCancel,
  onConfirm,
  open,
  title,
}: ConfirmDialogProps): React.JSX.Element {
  const handleOpenChange = useCallback(
    (nextOpen: boolean) => {
      if (!nextOpen) {
        onCancel();
      }
    },
    [onCancel]
  );
  return (
    <BaseDialog.Root open={open} onOpenChange={handleOpenChange}>
      <BaseDialog.Portal>
        <BaseDialog.Backdrop className="confirm-dialog-backdrop" />
        <BaseDialog.Popup
          finalFocus={finalFocus}
          render={<Stack className="confirm-dialog" />}
        >
          <BaseDialog.Title render={<PaneTitle />}>{title}</BaseDialog.Title>
          <BaseDialog.Description render={<Hint />}>
            {description}
          </BaseDialog.Description>
          <ButtonRow>
            <Button onClick={onCancel} type="button" variant="ghost">
              {cancelLabel}
            </Button>
            <Button onClick={onConfirm} type="button" variant="danger">
              {confirmLabel}
            </Button>
          </ButtonRow>
        </BaseDialog.Popup>
      </BaseDialog.Portal>
    </BaseDialog.Root>
  );
}
