import { Icon, type IconName } from "@/components/icon";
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

function splitLastWord(name: string): [string, string] {
  const spaceAt = name.lastIndexOf(" ");
  if (spaceAt >= 0 && spaceAt < name.length - 1) {
    return [name.slice(0, spaceAt + 1), name.slice(spaceAt + 1)];
  }
  const characters = Array.from(name);
  return [characters.slice(0, -1).join(""), characters.at(-1) ?? ""];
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
  const [head, last] = splitLastWord(name);
  return (
    <span className="notion-field-label">
      <Icon aria-hidden="true" name={icon} />
      <span className="notion-field-label-name">
        <span className="notion-field-label-text">
          {marked ? (
            <>
              {head}
              <span className="notion-field-label-end">
                {last}
                <span className="notion-field-label-mark">{REQUIRED_MARK}</span>
              </span>
            </>
          ) : (
            name
          )}
        </span>
      </span>
    </span>
  );
}
