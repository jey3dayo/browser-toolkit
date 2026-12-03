import { useCallback, useEffect, useId, useRef, useState } from "react";
import { SortableList } from "@/components/SortableList";
import { Fieldset } from "@/components/shared/Fieldset";
import { t } from "@/i18n";
import { notionPropertyIcon } from "@/popup/panes/notion/NotionFieldLabel";
import {
  NotionAddFieldMenu,
  NotionFieldMenu,
} from "@/popup/panes/notion/NotionFieldMenu";
import {
  CoverSourceSelect,
  FieldPanel,
  FieldSourceSelect,
  type SourceChange,
  TitlePanel,
  UrlPanel,
} from "@/popup/panes/notion/NotionFieldPanels";
import { NotionFieldRow } from "@/popup/panes/notion/NotionFieldRow";
import type { AdditionalFieldProps } from "@/popup/panes/notion/NotionPropertyInputs";
import type { FieldFlag } from "@/popup/panes/notion/notionFieldRows";
import {
  coverRowValue,
  fieldRowValue,
  titleRowValue,
  urlRowName,
  urlRowValue,
} from "@/popup/panes/notion/notionFieldSummary";
import type { NotionPropertyErrors } from "@/popup/panes/notion/notionPropertyValues";
import {
  focusRowEditor,
  useRowPanelReveal,
} from "@/popup/panes/notion/notionRowFocus";
import type {
  NotionCreatePageInput,
  NotionFieldMapping,
  NotionFieldSetting,
  NotionForm,
  NotionProperty,
  NotionPropertyValue,
} from "@/schemas/notion";

const TITLE_KEY = "fixed:title";
const URL_KEY = "fixed:url";
const COVER_KEY = "fixed:cover";

const fieldKey = (propertyId: string) => `field:${propertyId}`;

type FocusTarget =
  | { kind: "add" }
  | { kind: "menu"; propertyId: string }
  | { key: string; kind: "editor" };

type NotionFormMappingsProps = {
  coverSource?: NotionForm["coverSource"];
  disabled: boolean;
  errors?: NotionPropertyErrors;
  fieldRows: NotionProperty[];
  fieldSettings: NotionFieldSetting[];
  fieldSources: NotionFieldMapping[];
  input: NotionCreatePageInput;
  needsUrlColumn: boolean;
  onChange: (input: NotionCreatePageInput) => void;
  onCoverChange: (source: NotionForm["coverSource"]) => void;
  onCreateOption: NonNullable<AdditionalFieldProps["onCreateOption"]>;
  onFieldAdd: (property: NotionProperty) => void;
  onFieldFlagChange: (propertyId: string, flag: FieldFlag, on: boolean) => void;
  onFieldRemove: (property: NotionProperty) => void;
  onFieldReplace: (from: NotionProperty, to: NotionProperty) => void;
  onFieldsReorder: (orderedIds: string[], draggedId?: string) => void;
  onSourceChange: SourceChange;
  properties: NotionProperty[];
  submitAttempt: number;
  unassigned: NotionProperty[];
  urlColumn: React.ReactNode;
  urlColumnNotice: React.ReactNode;
  urlPropertyId?: string;
};

function focusTargetElement(root: HTMLElement, target: FocusTarget): void {
  const byAttribute = (selector: string, attribute: string, value: string) =>
    [...root.querySelectorAll<HTMLElement>(selector)].find(
      (element) => element.getAttribute(attribute) === value
    );
  switch (target.kind) {
    case "add":
      root.querySelector<HTMLElement>("[data-field-add]")?.focus();
      return;
    case "menu":
      byAttribute(
        "[data-field-menu]",
        "data-field-menu",
        target.propertyId
      )?.focus();
      return;
    case "editor":
      focusRowEditor(root, target.key);
      return;
    default:
      return;
  }
}

function errorRowKeys(
  errors: NotionPropertyErrors | undefined,
  fieldRows: readonly NotionProperty[]
): string[] {
  if (!errors) {
    return [];
  }
  return [
    ...(errors.title ? [TITLE_KEY] : []),
    ...(errors.url ? [URL_KEY] : []),
    ...fieldRows
      .filter(({ id }) => errors.properties.has(id))
      .map(({ id }) => fieldKey(id)),
  ];
}

function SortableFieldRow({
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
  onCreateOption: NotionFormMappingsProps["onCreateOption"];
  onEdit: (property: NotionProperty) => void;
  onFieldFlagChange: NotionFormMappingsProps["onFieldFlagChange"];
  onFieldRemove: (property: NotionProperty) => void;
  onFieldReplace: NotionFormMappingsProps["onFieldReplace"];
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

export function NotionFormMappings({
  coverSource,
  disabled,
  errors,
  fieldRows,
  fieldSettings,
  fieldSources,
  input,
  needsUrlColumn,
  onChange,
  onCoverChange,
  onCreateOption,
  onFieldAdd,
  onFieldFlagChange,
  onFieldRemove,
  onFieldReplace,
  onFieldsReorder,
  onSourceChange,
  properties,
  submitAttempt,
  unassigned,
  urlColumn,
  urlColumnNotice,
  urlPropertyId,
}: NotionFormMappingsProps): React.JSX.Element {
  const id = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const [seenAttempt, setSeenAttempt] = useState(submitAttempt);
  const [focusTarget, setFocusTarget] = useState<FocusTarget | null>(null);
  const title = properties.find(({ type }) => type === "title");
  const sources = new Map(
    fieldSources.map(({ propertyId, source }) => [propertyId, source])
  );
  const entries = new Map(
    input.values.map((entry) => [entry.propertyId, entry])
  );
  const settings = new Map(
    fieldSettings.map((setting) => [setting.propertyId, setting])
  );
  const titleSource = title
    ? (sources.get(title.id) ?? "page-title")
    : "page-title";
  const urlName = urlRowName({
    columnName: properties.find(
      ({ id: propertyId }) => propertyId === urlPropertyId
    )?.name,
    needsColumn: needsUrlColumn,
  });

  const attempted = submitAttempt !== seenAttempt;
  const forced = [
    ...(attempted ? errorRowKeys(errors, fieldRows) : []),
    ...(needsUrlColumn ? [URL_KEY] : []),
  ];
  if (attempted) {
    setSeenAttempt(submitAttempt);
  }
  if (forced.some((key) => !open.has(key))) {
    setOpen(new Set([...open, ...forced]));
  }

  useEffect(() => {
    if (focusTarget && rootRef.current) {
      focusTargetElement(rootRef.current, focusTarget);
      setFocusTarget(null);
    }
  }, [focusTarget]);
  const showPanel = useRowPanelReveal(rootRef);

  const toggle = useCallback(
    (key: string) => {
      setOpen((current) => {
        const next = new Set(current);
        if (!next.delete(key)) {
          next.add(key);
        }
        return next;
      });
      showPanel(key);
    },
    [showPanel]
  );
  const reveal = useCallback(
    (key: string) => {
      setOpen((current) => new Set([...current, key]));
      setFocusTarget({ key, kind: "editor" });
      showPanel(key);
    },
    [showPanel]
  );
  const editField = useCallback(
    (property: NotionProperty) => reveal(fieldKey(property.id)),
    [reveal]
  );
  const addField = useCallback(
    (property: NotionProperty) => {
      onFieldAdd(property);
      reveal(fieldKey(property.id));
    },
    [onFieldAdd, reveal]
  );
  const replaceField = useCallback(
    (from: NotionProperty, to: NotionProperty) => {
      onFieldReplace(from, to);
      setOpen((current) => new Set([...current, fieldKey(to.id)]));
      setFocusTarget({ kind: "menu", propertyId: to.id });
      showPanel(fieldKey(to.id));
    },
    [onFieldReplace, showPanel]
  );
  const removeField = useCallback(
    (property: NotionProperty) => {
      const index = fieldRows.findIndex(
        ({ id: rowId }) => rowId === property.id
      );
      const neighbor = fieldRows[index + 1] ?? fieldRows[index - 1];
      onFieldRemove(property);
      setFocusTarget(
        neighbor ? { kind: "menu", propertyId: neighbor.id } : { kind: "add" }
      );
    },
    [fieldRows, onFieldRemove]
  );
  const reorder = useCallback(
    (reordered: NotionProperty[], draggedId?: string) =>
      onFieldsReorder(
        reordered.map(({ id: rowId }) => rowId),
        draggedId
      ),
    [onFieldsReorder]
  );
  const handleLabel = useCallback(
    ({ name }: NotionProperty) => t("common.dragRowToReorder", { name }),
    []
  );
  const changeValue = useCallback(
    (entry: NotionPropertyValue) =>
      onChange({
        ...input,
        values: [
          ...input.values.filter(
            ({ propertyId }) => propertyId !== entry.propertyId
          ),
          entry,
        ],
      }),
    [input, onChange]
  );
  const changeTitle = useCallback(
    (value: string) => onChange({ ...input, title: value }),
    [input, onChange]
  );
  const changeUrl = useCallback(
    (url: string) => onChange({ ...input, url }),
    [input, onChange]
  );
  const toggleTitle = useCallback(() => toggle(TITLE_KEY), [toggle]);
  const toggleUrl = useCallback(() => toggle(URL_KEY), [toggle]);
  const toggleCover = useCallback(() => toggle(COVER_KEY), [toggle]);
  const editTitle = useCallback(() => reveal(TITLE_KEY), [reveal]);
  const editUrl = useCallback(() => reveal(URL_KEY), [reveal]);
  const editCover = useCallback(() => reveal(COVER_KEY), [reveal]);
  const panelId = (key: string) => `${id}-${key}`;
  const leadingItems = [
    ...(title
      ? [
          {
            content: (
              <NotionFieldRow
                expanded={open.has(TITLE_KEY)}
                icon={notionPropertyIcon("title")}
                name={title.name}
                onEdit={editTitle}
                onToggle={toggleTitle}
                panelId={panelId(TITLE_KEY)}
                panelKey={TITLE_KEY}
                required
                value={titleRowValue(titleSource, input.title)}
                valueEditor={
                  <FieldSourceSelect
                    disabled={disabled}
                    onChange={onSourceChange}
                    property={title}
                    source={titleSource}
                  />
                }
              >
                <TitlePanel
                  disabled={disabled}
                  error={errors?.title}
                  id={`${id}-title`}
                  onChange={changeTitle}
                  source={titleSource}
                  value={input.title}
                />
              </NotionFieldRow>
            ),
            id: TITLE_KEY,
          },
        ]
      : []),
    {
      content: (
        <NotionFieldRow
          expanded={open.has(URL_KEY)}
          icon="link"
          label={needsUrlColumn ? t("notionPane.url") : urlName}
          name={urlName}
          nameEditor={urlColumn}
          onEdit={editUrl}
          onToggle={toggleUrl}
          panelId={panelId(URL_KEY)}
          panelKey={URL_KEY}
          required
          toggleDisabled={needsUrlColumn}
          value={urlRowValue(input.url)}
        >
          <UrlPanel
            disabled={disabled}
            error={errors?.url}
            id={`${id}-fallback-url`}
            notice={urlColumnNotice}
            onChange={changeUrl}
            value={input.url}
          />
        </NotionFieldRow>
      ),
      id: URL_KEY,
    },
    {
      content: (
        <NotionFieldRow
          expanded={open.has(COVER_KEY)}
          icon="image"
          name={t("notionPane.cover")}
          onEdit={editCover}
          onToggle={toggleCover}
          panelId={panelId(COVER_KEY)}
          panelKey={COVER_KEY}
          required={false}
          value={coverRowValue(coverSource)}
          valueEditor={
            <CoverSourceSelect
              coverSource={coverSource}
              disabled={disabled}
              onChange={onCoverChange}
            />
          }
        />
      ),
      id: COVER_KEY,
    },
  ];

  return (
    <Fieldset
      legend={t("settings.notion.mappings")}
      legendVariant="editor"
      spacing="stack"
    >
      <div className="notion-row-list" ref={rootRef}>
        <div className="notion-row-head">
          <span>{t("settings.notion.columnDestination")}</span>
          <span>{t("settings.notion.columnValue")}</span>
        </div>
        <SortableList
          disabled={disabled}
          getHandleLabel={handleLabel}
          items={fieldRows}
          leadingItems={leadingItems}
          onReorder={reorder}
        >
          {(property) => (
            <SortableFieldRow
              disabled={disabled}
              entry={entries.get(property.id)}
              error={errors?.properties.get(property.id)}
              expanded={open.has(fieldKey(property.id))}
              onChange={changeValue}
              onCreateOption={onCreateOption}
              onEdit={editField}
              onFieldFlagChange={onFieldFlagChange}
              onFieldRemove={removeField}
              onFieldReplace={replaceField}
              onSourceChange={onSourceChange}
              onToggle={toggle}
              panelId={panelId(fieldKey(property.id))}
              property={property}
              setting={settings.get(property.id)}
              source={sources.get(property.id) ?? "fixed"}
              unassigned={unassigned}
            />
          )}
        </SortableList>
        {unassigned.length > 0 ? (
          <NotionAddFieldMenu
            disabled={disabled}
            onAdd={addField}
            unassigned={unassigned}
          />
        ) : null}
      </div>
    </Fieldset>
  );
}
