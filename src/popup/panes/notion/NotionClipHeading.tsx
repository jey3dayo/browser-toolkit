import { useEffect, useLayoutEffect, useMemo, useState } from "react";
import { Icon } from "@/components/icon";
import { Button } from "@/components/shared/Button";
import { Tooltip } from "@/components/shared/Tooltip";
import { Hint, PaneTitle } from "@/components/shared/Typography";
import { t } from "@/i18n";
import {
  NotionDestinationChips,
  useDestinationChipItems,
} from "@/popup/panes/notion/NotionDestinationChips";
import { NotionDestinationIcon } from "@/popup/panes/notion/NotionDestinationIcon";
import {
  awaitsRememberedTarget,
  type ClipView,
} from "@/popup/panes/notion/notionClipState";
import {
  destinationImageUrl,
  useNotionDestinationImages,
} from "@/popup/panes/notion/useNotionDestinationImages";
import type { NotionFormComparison } from "@/popup/panes/notion/useNotionFormComparisons";
import type { NotionDatabaseOption, NotionForm } from "@/schemas/notion";

function NotionClipHeadingActions({
  disabled,
  editDisabled,
  onEdit,
  onSwitch,
  switchHidden = false,
  toOptionsList,
}: {
  disabled: boolean;
  editDisabled: boolean;
  onEdit: () => void;
  onSwitch: () => void;
  switchHidden?: boolean;
  toOptionsList: boolean;
}): React.JSX.Element {
  const editLabel = t("notionPane.editThisForm");
  return (
    <div className="notion-clip-heading-actions">
      {switchHidden ? null : (
        <Button
          aria-label={
            toOptionsList ? undefined : t("notionPane.switchDestination")
          }
          disabled={disabled}
          onClick={onSwitch}
          size="small"
          type="button"
          variant="outline"
        >
          {t(
            toOptionsList
              ? "notionPane.back"
              : "notionPane.switchDestinationShort"
          )}
        </Button>
      )}
      <Tooltip content={editLabel}>
        <Button
          aria-label={editLabel}
          className="notion-clip-edit"
          disabled={disabled || editDisabled}
          onClick={onEdit}
          size="small"
          type="button"
          variant="ghost"
        >
          <Icon aria-hidden="true" name="settings" size={16} />
        </Button>
      </Tooltip>
    </div>
  );
}

export function headingFocusTarget(heading: HTMLElement): HTMLElement {
  if (!heading.classList.contains("mbu-visually-hidden")) {
    return heading;
  }
  return (
    heading.ownerDocument.querySelector<HTMLElement>(
      '.notion-destination-chips [aria-pressed="true"]'
    ) ?? heading
  );
}

function NotionClipHeading({
  assignment,
  children,
  destinationIcon,
  destinationImage,
  destinationName,
  details,
  headingId,
  headingLevel,
  headingRef,
  visuallyHidden = false,
}: {
  assignment?: string;
  children?: React.ReactNode;
  destinationIcon: NotionDatabaseOption["icon"];
  destinationImage: HTMLImageElement | undefined;
  destinationName: string;
  details: string;
  headingId: string;
  headingLevel: 1 | 2;
  headingRef: React.Ref<HTMLHeadingElement>;
  visuallyHidden?: boolean;
}): React.JSX.Element {
  const hidden = visuallyHidden ? "mbu-visually-hidden" : undefined;
  return (
    <div
      className="notion-clip-destination"
      data-visually-hidden={visuallyHidden || undefined}
    >
      <div className="notion-clip-heading">
        <PaneTitle
          className={hidden}
          id={headingId}
          level={headingLevel}
          ref={headingRef}
          tabIndex={-1}
        >
          {visuallyHidden ? null : (
            <NotionDestinationIcon
              icon={destinationIcon}
              image={destinationImage}
            />
          )}
          {destinationName}
        </PaneTitle>
        {children}
      </div>
      {details ? <Hint className={hidden}>{details}</Hint> : null}
      {assignment ? <Hint>{assignment}</Hint> : null}
    </div>
  );
}

export function NotionClipDestinationBlock({
  assignment,
  chips,
  comparisons,
  destinationIcon,
  destinationName,
  details,
  editDisabled,
  forms,
  headingId,
  headingLevel = 2,
  headingRef,
  onEdit,
  onOther,
  onReady,
  onSelect,
  options,
  selectedId,
  toOptionsList,
  view,
}: {
  assignment?: string;
  chips: readonly NotionForm[];
  comparisons: ReadonlyMap<string, NotionFormComparison>;
  destinationIcon?: NotionDatabaseOption["icon"];
  destinationName: string;
  details: string;
  editDisabled: boolean;
  forms: readonly NotionForm[] | null;
  headingId: string;
  headingLevel?: 1 | 2;
  headingRef: React.Ref<HTMLHeadingElement>;
  onEdit: () => void;
  onOther: () => void;
  onReady?: () => void;
  onSelect: (form: NotionForm) => void;
  options: ReadonlyMap<string, NotionDatabaseOption> | undefined;
  selectedId: string | undefined;
  toOptionsList: boolean;
  view: ClipView;
}): React.JSX.Element {
  const items = useDestinationChipItems({ chips, comparisons, forms, options });
  const awaiting = awaitsRememberedTarget(view);
  const selectedNamed =
    !selectedId ||
    items.some(({ form }) => form.id === selectedId) ||
    !forms?.some(({ id }) => id === selectedId);
  const chipRow = items.length > 0 && !awaiting && selectedNamed;
  const sources = useMemo(() => {
    const visible = chipRow
      ? items.map(({ form, icon }) => ({ icon, id: form.id }))
      : [{ icon: destinationIcon, id: headingId }];
    const urls = new Map<string, string>();
    for (const { icon, id } of visible) {
      const url = destinationImageUrl(icon);
      if (url) {
        urls.set(id, url);
      }
    }
    return urls;
  }, [chipRow, destinationIcon, headingId, items]);
  const { imageFor, pending } = useNotionDestinationImages(sources);
  const layout = useMemo(
    () => ({
      chipRow,
      destinationIcon,
      destinationName,
      details,
      imageFor,
      items,
    }),
    [chipRow, destinationIcon, destinationName, details, imageFor, items]
  );
  const [lastLayout, setLastLayout] = useState<typeof layout>();
  useLayoutEffect(() => {
    if (!pending) {
      setLastLayout(layout);
    }
  }, [layout, pending]);
  useEffect(() => {
    if (!pending) {
      onReady?.();
    }
  }, [onReady, pending]);
  const shown = pending ? lastLayout : layout;
  if (!shown) {
    return (
      <PaneTitle
        className="mbu-visually-hidden"
        id={headingId}
        level={headingLevel}
      >
        {destinationName}
      </PaneTitle>
    );
  }
  const disabled = view.screen === "editing" && Boolean(view.busy);
  const actions = awaiting ? null : (
    <NotionClipHeadingActions
      disabled={disabled}
      editDisabled={editDisabled}
      onEdit={onEdit}
      onSwitch={onOther}
      switchHidden={shown.chipRow}
      toOptionsList={toOptionsList}
    />
  );
  return (
    <>
      {shown.chipRow ? (
        <NotionDestinationChips
          disabled={disabled}
          imageFor={shown.imageFor}
          items={shown.items}
          onOther={onOther}
          onSelect={onSelect}
          selectedId={selectedId}
        >
          {actions}
        </NotionDestinationChips>
      ) : null}
      <NotionClipHeading
        assignment={assignment}
        destinationIcon={shown.destinationIcon}
        destinationImage={shown.imageFor(headingId)}
        destinationName={shown.destinationName}
        details={shown.details}
        headingId={headingId}
        headingLevel={headingLevel}
        headingRef={headingRef}
        visuallyHidden={shown.chipRow}
      >
        {shown.chipRow ? null : actions}
      </NotionClipHeading>
    </>
  );
}
