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

const TAIL_CHARACTERS = 2;
const MAX_TAIL_WORD_CHARACTERS = 6;
const WORD_SEGMENTER = new Intl.Segmenter("ja", { granularity: "word" });

function tailLength(name: string): number {
  const last = [...WORD_SEGMENTER.segment(name)].at(-1);
  const wordLength = last?.isWordLike ? Array.from(last.segment).length : 0;
  return wordLength > 0 && wordLength <= MAX_TAIL_WORD_CHARACTERS
    ? Math.max(wordLength, TAIL_CHARACTERS)
    : TAIL_CHARACTERS;
}

export function splitTail(name: string): [string, string] {
  const characters = Array.from(name);
  const headLength = Math.max(characters.length - tailLength(name), 0);
  return [
    characters.slice(0, headLength).join(""),
    characters.slice(headLength).join(""),
  ];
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
  const [head, tail] = splitTail(name);
  return (
    <span className="notion-field-label">
      <Icon aria-hidden="true" name={icon} />
      <span className="notion-field-label-name">
        <span className="notion-field-label-text">
          {marked ? (
            <>
              {head}
              <span className="notion-field-label-end">
                {tail}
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
