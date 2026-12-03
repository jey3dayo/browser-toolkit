import { useCallback, useRef } from "react";
import { Icon } from "@/components/icon";
import {
  Menu,
  MenuCheckboxItem,
  MenuItem,
  MenuPopup,
  MenuSeparator,
  MenuSubmenu,
  MenuSubmenuTrigger,
  MenuTrigger,
} from "@/components/shared/Menu";
import { t } from "@/i18n";
import { notionPropertyIcon } from "@/popup/panes/notion/NotionFieldLabel";
import type { FieldFlag } from "@/popup/panes/notion/notionFieldRows";
import type {
  NotionFieldSetting,
  NotionFieldSource,
  NotionProperty,
} from "@/schemas/notion";

export function useMenuFocus() {
  const restore = useRef(true);
  const onOpenChange = useCallback((open: boolean) => {
    if (open) {
      restore.current = true;
    }
  }, []);
  const finalFocus = useCallback(() => restore.current, []);
  const keepFocus = useCallback(() => {
    restore.current = false;
  }, []);
  return { finalFocus, keepFocus, onOpenChange };
}

function PropertyChoice({
  onChoose,
  property,
}: {
  onChoose: (property: NotionProperty) => void;
  property: NotionProperty;
}): React.JSX.Element {
  const choose = useCallback(() => onChoose(property), [onChoose, property]);
  return (
    <MenuItem icon={notionPropertyIcon(property.type)} onClick={choose}>
      {property.name}
    </MenuItem>
  );
}

export function NotionFieldMenu({
  disabled,
  onEdit,
  onFlagChange,
  onRemove,
  onReplace,
  property,
  setting,
  source,
  unassigned,
}: {
  disabled: boolean;
  onEdit: (property: NotionProperty) => void;
  onFlagChange: (propertyId: string, flag: FieldFlag, on: boolean) => void;
  onRemove: (property: NotionProperty) => void;
  onReplace: (from: NotionProperty, to: NotionProperty) => void;
  property: NotionProperty;
  setting: NotionFieldSetting | undefined;
  source: NotionFieldSource;
  unassigned: readonly NotionProperty[];
}): React.JSX.Element {
  const { finalFocus, keepFocus, onOpenChange } = useMenuFocus();
  const label = t("settings.notion.rowSettings", { name: property.name });
  const changeRequired = useCallback(
    (checked: boolean) => onFlagChange(property.id, "required", checked),
    [onFlagChange, property.id]
  );
  const changeHidden = useCallback(
    (checked: boolean) => onFlagChange(property.id, "hidden", checked),
    [onFlagChange, property.id]
  );
  const edit = useCallback(() => {
    keepFocus();
    onEdit(property);
  }, [keepFocus, onEdit, property]);
  const remove = useCallback(() => {
    keepFocus();
    onRemove(property);
  }, [keepFocus, onRemove, property]);
  const replace = useCallback(
    (to: NotionProperty) => {
      keepFocus();
      onReplace(property, to);
    },
    [keepFocus, onReplace, property]
  );

  return (
    <Menu onOpenChange={onOpenChange}>
      <MenuTrigger
        aria-label={label}
        className="notion-row-button"
        data-field-menu={property.id}
        disabled={disabled}
        size="small"
        title={label}
        variant="ghost"
      >
        <Icon aria-hidden="true" name="ellipsis" size={16} />
      </MenuTrigger>
      <MenuPopup finalFocus={finalFocus}>
        {property.type === "checkbox" ? null : (
          <MenuCheckboxItem
            checked={Boolean(setting?.required)}
            onCheckedChange={changeRequired}
          >
            {t("settings.notion.menu.required")}
          </MenuCheckboxItem>
        )}
        <MenuCheckboxItem
          checked={Boolean(setting?.hidden)}
          description={
            source === "at-save"
              ? t("settings.notion.menu.hiddenUnavailable")
              : undefined
          }
          disabled={source === "at-save"}
          onCheckedChange={changeHidden}
        >
          {t("settings.notion.menu.hidden")}
        </MenuCheckboxItem>
        <MenuSeparator />
        <MenuItem icon="pencil" onClick={edit}>
          {t("settings.notion.menu.edit")}
        </MenuItem>
        <MenuSubmenu>
          <MenuSubmenuTrigger disabled={unassigned.length === 0} icon="replace">
            {t("settings.notion.menu.replace")}
          </MenuSubmenuTrigger>
          <MenuPopup align="start" finalFocus={finalFocus} side="right">
            {unassigned.map((candidate) => (
              <PropertyChoice
                key={candidate.id}
                onChoose={replace}
                property={candidate}
              />
            ))}
          </MenuPopup>
        </MenuSubmenu>
        <MenuItem icon="close" onClick={remove}>
          {t("settings.notion.menu.remove")}
        </MenuItem>
      </MenuPopup>
    </Menu>
  );
}

export function NotionAddFieldMenu({
  disabled,
  onAdd,
  unassigned,
}: {
  disabled: boolean;
  onAdd: (property: NotionProperty) => void;
  unassigned: readonly NotionProperty[];
}): React.JSX.Element {
  const { finalFocus, keepFocus, onOpenChange } = useMenuFocus();
  const add = useCallback(
    (property: NotionProperty) => {
      keepFocus();
      onAdd(property);
    },
    [keepFocus, onAdd]
  );
  return (
    <Menu onOpenChange={onOpenChange}>
      <MenuTrigger
        className="notion-row-add"
        data-field-add=""
        disabled={disabled}
        size="small"
        variant="ghost"
      >
        <Icon aria-hidden="true" name="plus" size={14} />
        {t("settings.notion.addField")}
      </MenuTrigger>
      <MenuPopup align="start" finalFocus={finalFocus}>
        {unassigned.map((property) => (
          <PropertyChoice
            key={property.id}
            onChoose={add}
            property={property}
          />
        ))}
      </MenuPopup>
    </Menu>
  );
}
