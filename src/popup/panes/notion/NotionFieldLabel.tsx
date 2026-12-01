import { Icon, type IconName } from "@/components/icon";
import type { NotionProperty } from "@/schemas/notion";

type LabeledPropertyType = Exclude<NotionProperty["type"], "checkbox">;

const PROPERTY_TYPE_ICONS: Record<LabeledPropertyType, IconName> = {
  date: "calendar",
  multi_select: "list",
  rich_text: "text",
  select: "circle-chevron-down",
  status: "circle-dot",
  title: "type",
  url: "link",
};

export function notionPropertyIcon(type: LabeledPropertyType): IconName {
  return PROPERTY_TYPE_ICONS[type];
}

export function NotionFieldLabel({
  icon,
  name,
}: {
  icon?: IconName;
  name: string;
}): React.JSX.Element {
  if (!icon) {
    return <>{name}</>;
  }
  return (
    <span className="notion-field-label">
      <Icon aria-hidden="true" name={icon} size={14} />
      {name}
    </span>
  );
}
