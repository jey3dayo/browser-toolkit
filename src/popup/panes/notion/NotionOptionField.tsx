import { useMemo } from "react";
import type { IconName } from "@/components/icon";
import {
  type ChoiceGroup,
  ChoiceSelect,
} from "@/components/shared/ChoiceSelect";
import { Field } from "@/components/shared/Field";
import { Hint } from "@/components/shared/Typography";
import { t } from "@/i18n";
import { NotionFieldLabel } from "@/popup/panes/notion/NotionFieldLabel";
import type { NotionProperty } from "@/schemas/notion";

type OptionFieldProps = {
  disabled?: boolean;
  error?: string;
  icon?: IconName;
  id: string;
  required?: boolean;
  unselectedLabel: string;
} & (
  | {
      multiple: true;
      property: Extract<NotionProperty, { type: "multi_select" }>;
      selected: string[];
      onSelect: (value: string[]) => void;
    }
  | {
      multiple?: false;
      property: Extract<NotionProperty, { type: "select" | "status" }>;
      selected: string;
      onSelect: (value: string | null) => void;
    }
);

function groupStatusOptions(
  property: Extract<NotionProperty, { type: "select" | "status" }>
): ChoiceGroup[] {
  const remaining = new Map(
    property.options.map((option) => [option.id, option])
  );
  const groups: ChoiceGroup[] = [];
  if (property.type === "status") {
    for (const group of property.groups ?? []) {
      const items = group.option_ids.flatMap((id) => {
        const option = remaining.get(id);
        remaining.delete(id);
        return option ? [option] : [];
      });
      if (items.length > 0) {
        groups.push({ id: group.id, items, name: group.name });
      }
    }
  }
  if (groups.length > 0 && remaining.size > 0) {
    groups.push({
      id: "",
      items: [...remaining.values()],
      name: t("notionPane.choices.ungrouped"),
    });
  }
  return groups;
}

function removeLabel(name: string): string {
  return t("notionPane.choices.remove", { name });
}

export function NotionOptionField(props: OptionFieldProps): React.JSX.Element {
  const { disabled, error, icon, id, property, required } = props;
  const errorId = error ? id.concat("-error") : undefined;
  const { options } = property;
  const groups = useMemo(
    () => (property.type === "status" ? groupStatusOptions(property) : []),
    [property]
  );
  const sharedProps = {
    disabled,
    emptyMessage: t(
      options.length
        ? "notionPane.choices.noMatches"
        : "notionPane.choices.empty"
    ),
    errorId,
    groups,
    id,
    options,
  };
  return (
    <Field
      htmlFor={id}
      label={
        <NotionFieldLabel
          icon={icon}
          name={required ? `${property.name} *` : property.name}
        />
      }
    >
      {props.multiple ? (
        <ChoiceSelect
          {...sharedProps}
          getRemoveLabel={removeLabel}
          multiple
          onSelect={props.onSelect}
          placeholder={t("notionPane.choices.search")}
          selected={props.selected}
        />
      ) : (
        <ChoiceSelect
          {...sharedProps}
          clearLabel={t("notionPane.choices.clear", { name: property.name })}
          onSelect={props.onSelect}
          placeholder={props.unselectedLabel}
          selected={props.selected}
          showLabel={t("notionPane.choices.show", { name: property.name })}
        />
      )}
      {error ? (
        <Hint className="hint--danger" id={errorId} role="alert">
          {error}
        </Hint>
      ) : null}
    </Field>
  );
}
