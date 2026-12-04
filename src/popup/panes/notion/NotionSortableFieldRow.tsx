import { useCallback } from "react";
import { notionPropertyIcon } from "@/popup/panes/notion/NotionFieldLabel";
import { NotionFieldMenu } from "@/popup/panes/notion/NotionFieldMenu";
import {
  FieldPanel,
  FieldSourceSelect,
  type SourceChange,
} from "@/popup/panes/notion/NotionFieldPanels";
import { NotionFieldRow } from "@/popup/panes/notion/NotionFieldRow";
import type { AdditionalFieldProps } from "@/popup/panes/notion/NotionPropertyInputs";
import type { FieldFlag } from "@/popup/panes/notion/notionFieldRows";
import { fieldRowValue } from "@/popup/panes/notion/notionFieldSummary";
import type {
  NotionFieldMapping,
  NotionFieldSetting,
  NotionProperty,
  NotionPropertyValue,
} from "@/schemas/notion";

export const fieldKey = (propertyId: string) => `field:${propertyId}`;

export function NotionSortableFieldRow({
  disabled,
  entry,
  error,
  expanded,
  onChange,
  onCreateOption,
  onEdit,
  onFieldFlagChange,
  onFieldRemove,
  onFieldReplace,
  onSourceChange,
  onToggle,
  panelId,
  property,
  setting,
  source,
  unassigned,
}: {
  disabled: boolean;
  entry?: NotionPropertyValue;
  error?: string;
  expanded: boolean;
  onChange: (value: NotionPropertyValue) => void;
  onCreateOption: NonNullable<AdditionalFieldProps["onCreateOption"]>;
  onEdit: (property: NotionProperty) => void;
  onFieldFlagChange: (propertyId: string, flag: FieldFlag, on: boolean) => void;
  onFieldRemove: (property: NotionProperty) => void;
  onFieldReplace: (from: NotionProperty, to: NotionProperty) => void;
  onSourceChange: SourceChange;
  onToggle: (key: string) => void;
  panelId: string;
  property: NotionProperty;
  setting: NotionFieldSetting | undefined;
  source: NotionFieldMapping["source"];
  unassigned: NotionProperty[];
}): React.JSX.Element {
  const key = fieldKey(property.id);
  const toggle = useCallback(() => onToggle(key), [key, onToggle]);
  const edit = useCallback(() => onEdit(property), [onEdit, property]);
  return (
    <NotionFieldRow
      expanded={expanded}
      hidden={Boolean(setting?.hidden)}
      icon={notionPropertyIcon(property.type)}
      menu={
        <NotionFieldMenu
          disabled={disabled}
          onEdit={onEdit}
          onFlagChange={onFieldFlagChange}
          onRemove={onFieldRemove}
          onReplace={onFieldReplace}
          property={property}
          setting={setting}
          source={source}
          unassigned={unassigned}
        />
      }
      name={property.name}
      onEdit={edit}
      onToggle={toggle}
      panelId={panelId}
      panelKey={key}
      required={Boolean(setting?.required)}
      value={fieldRowValue(source, property, entry)}
      valueEditor={
        <FieldSourceSelect
          disabled={disabled}
          hidden={Boolean(setting?.hidden)}
          onChange={onSourceChange}
          property={property}
          source={source}
        />
      }
    >
      <FieldPanel
        disabled={disabled}
        entry={entry}
        error={error}
        onChange={onChange}
        onCreateOption={onCreateOption}
        property={property}
        source={source}
      />
    </NotionFieldRow>
  );
}
