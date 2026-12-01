import { Icon, type IconName } from "@/components/icon";
import type { NotionProperty } from "@/schemas/notion";

const PROPERTY_TYPE_ICONS: Record<NotionProperty["type"], IconName> = {
  checkbox: "square-check",
  date: "calendar",
  email: "at-sign",
  files: "paperclip",
  multi_select: "list",
  number: "hash",
  phone_number: "phone",
  rich_text: "text",
  select: "circle-chevron-down",
  status: "circle-dot",
  title: "type",
  url: "link",
};

export function notionPropertyIcon(type: NotionProperty["type"]): IconName {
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
