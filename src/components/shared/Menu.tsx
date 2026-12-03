import { Menu as BaseMenu } from "@base-ui/react/menu";
import { useId } from "react";
import { Icon, type IconName } from "@/components/icon";
import { Button, type ButtonProps } from "@/components/shared/Button";

export const Menu = BaseMenu.Root;
export const MenuSubmenu = BaseMenu.SubmenuRoot;

type MenuTriggerProps = Omit<
  React.ComponentProps<typeof BaseMenu.Trigger>,
  "className" | "render" | "type"
> &
  Pick<ButtonProps, "className" | "size" | "variant">;

export function MenuTrigger({
  className,
  size,
  variant,
  ...props
}: MenuTriggerProps): React.JSX.Element {
  return (
    <BaseMenu.Trigger
      {...props}
      render={<Button className={className} size={size} variant={variant} />}
      type="button"
    />
  );
}

type MenuPopupProps = Pick<
  React.ComponentProps<typeof BaseMenu.Popup>,
  "children" | "finalFocus"
> &
  Pick<React.ComponentProps<typeof BaseMenu.Positioner>, "align" | "side">;

export function MenuPopup({
  align = "end",
  children,
  finalFocus,
  side,
}: MenuPopupProps): React.JSX.Element {
  return (
    <BaseMenu.Portal>
      <BaseMenu.Positioner
        align={align}
        className="mbu-menu-positioner"
        positionMethod="fixed"
        side={side}
        sideOffset={6}
      >
        <BaseMenu.Popup className="mbu-menu-popup" finalFocus={finalFocus}>
          {children}
        </BaseMenu.Popup>
      </BaseMenu.Positioner>
    </BaseMenu.Portal>
  );
}

type MenuItemProps = Omit<
  React.ComponentProps<typeof BaseMenu.Item>,
  "className"
> & {
  icon?: IconName;
};

export function MenuItem({
  children,
  icon,
  ...props
}: MenuItemProps): React.JSX.Element {
  return (
    <BaseMenu.Item className="mbu-menu-item" {...props}>
      <span aria-hidden="true" className="mbu-menu-leading">
        {icon ? <Icon name={icon} size={14} /> : null}
      </span>
      {children}
    </BaseMenu.Item>
  );
}

type MenuCheckboxItemProps = Omit<
  React.ComponentProps<typeof BaseMenu.CheckboxItem>,
  "className"
> & {
  description?: React.ReactNode;
};

export function MenuCheckboxItem({
  children,
  description,
  ...props
}: MenuCheckboxItemProps): React.JSX.Element {
  const descriptionId = useId();
  return (
    <BaseMenu.CheckboxItem
      aria-describedby={description ? descriptionId : undefined}
      className="mbu-menu-item"
      {...props}
    >
      <span aria-hidden="true" className="mbu-menu-leading">
        <BaseMenu.CheckboxItemIndicator>
          <Icon name="check" size={14} />
        </BaseMenu.CheckboxItemIndicator>
      </span>
      {description ? (
        <span className="mbu-menu-body">
          <span>{children}</span>
          <span
            aria-hidden="true"
            className="mbu-menu-description"
            id={descriptionId}
          >
            {description}
          </span>
        </span>
      ) : (
        children
      )}
    </BaseMenu.CheckboxItem>
  );
}

type MenuSubmenuTriggerProps = Omit<
  React.ComponentProps<typeof BaseMenu.SubmenuTrigger>,
  "className"
> & {
  icon?: IconName;
};

export function MenuSubmenuTrigger({
  children,
  icon,
  ...props
}: MenuSubmenuTriggerProps): React.JSX.Element {
  return (
    <BaseMenu.SubmenuTrigger className="mbu-menu-item" {...props}>
      <span aria-hidden="true" className="mbu-menu-leading">
        {icon ? <Icon name={icon} size={14} /> : null}
      </span>
      <span className="mbu-menu-label">{children}</span>
      <span aria-hidden="true" className="mbu-menu-trailing">
        <Icon name="chevron-right" size={14} />
      </span>
    </BaseMenu.SubmenuTrigger>
  );
}

export function MenuSeparator(): React.JSX.Element {
  return <BaseMenu.Separator className="mbu-menu-separator" />;
}
