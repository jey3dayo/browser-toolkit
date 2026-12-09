import { Icon, type IconName } from "@/components/icon";
import { TruncatedText } from "@/popup/panes/notion/NotionFieldRow";
import type { NotionProperty } from "@/schemas/notion";

const REQUIRED_MARK = " *";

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
  marked = false,
  name,
}: {
  icon?: IconName;
  marked?: boolean;
  name: string;
}): React.JSX.Element {
  if (!icon) {
    return (
      <>
        {name}
        {marked ? REQUIRED_MARK : null}
      </>
    );
  }
  return (
    <span className="notion-field-label">
      <Icon aria-hidden="true" name={icon} size={14} />
      <span className="notion-field-label-name">
        <TruncatedText className="notion-field-label-text" text={name} />
        {marked ? (
          <span className="notion-field-label-mark">{REQUIRED_MARK}</span>
        ) : null}
      </span>
    </span>
  );
}
