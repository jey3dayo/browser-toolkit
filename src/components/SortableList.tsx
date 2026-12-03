import {
  closestCenter,
  DndContext,
  type DragEndEvent,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import type React from "react";
import { useCallback, useSyncExternalStore } from "react";
import { Button } from "@/components/shared/Button";
import { t } from "@/i18n";

const SORTABLE_LIST_CLASS_NAMES = {
  item: "sortable-item",
  itemContent: "sortable-item-content",
  list: "sortable-list",
} as const;

const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";

function subscribeReducedMotion(onChange: () => void): () => void {
  const query = window.matchMedia?.(REDUCED_MOTION_QUERY);
  query?.addEventListener("change", onChange);
  return () => query?.removeEventListener("change", onChange);
}

function prefersReducedMotion(): boolean {
  return window.matchMedia?.(REDUCED_MOTION_QUERY).matches ?? false;
}

const HANDLE_SPACER_STYLE: React.CSSProperties = { visibility: "hidden" };

interface LeadingItem {
  content: React.ReactNode;
  id: string;
}

interface SortableListProps<T extends { id: string }> {
  children: (item: T) => React.ReactNode;
  disabled?: boolean;
  getHandleLabel?: (item: T) => string;
  items: T[];
  leadingItems?: LeadingItem[];
  onReorder: (items: T[], activeId?: string) => void;
}

export function SortableList<T extends { id: string }>({
  children,
  disabled = false,
  getHandleLabel,
  items,
  leadingItems = [],
  onReorder,
}: SortableListProps<T>) {
  const sensors = useSensors(
    useSensor(PointerSensor),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    })
  );

  const handleDragEnd = useCallback(
    (event: DragEndEvent) => {
      const { active, over } = event;

      if (!over || active.id === over.id) {
        return;
      }

      const oldIndex = items.findIndex((item) => item.id === active.id);
      const newIndex = items.findIndex((item) => item.id === over.id);

      if (oldIndex !== -1 && newIndex !== -1) {
        onReorder(arrayMove(items, oldIndex, newIndex), String(active.id));
      }
    },
    [items, onReorder]
  );

  return (
    <DndContext
      collisionDetection={closestCenter}
      onDragEnd={handleDragEnd}
      sensors={sensors}
    >
      <SortableContext items={items} strategy={verticalListSortingStrategy}>
        <ul className={SORTABLE_LIST_CLASS_NAMES.list}>
          {leadingItems.map(({ content, id }) => (
            <li key={id}>
              <div className={SORTABLE_LIST_CLASS_NAMES.item}>
                <span
                  aria-hidden="true"
                  className="drag-handle"
                  style={HANDLE_SPACER_STYLE}
                >
                  ⋮⋮
                </span>
                <div className={SORTABLE_LIST_CLASS_NAMES.itemContent}>
                  {content}
                </div>
              </div>
            </li>
          ))}
          {items.map((item) => (
            <SortableListItem
              disabled={disabled}
              getHandleLabel={getHandleLabel}
              item={item}
              key={item.id}
              renderContent={children}
            />
          ))}
        </ul>
      </SortableContext>
    </DndContext>
  );
}

interface SortableListItemProps<T extends { id: string }> {
  disabled: boolean;
  getHandleLabel?: (item: T) => string;
  item: T;
  renderContent: (item: T) => React.ReactNode;
}

function SortableListItem<T extends { id: string }>({
  disabled,
  getHandleLabel,
  item,
  renderContent,
}: SortableListItemProps<T>) {
  const content = renderContent(item);

  return (
    <SortableItem
      disabled={disabled}
      handleLabel={getHandleLabel?.(item)}
      id={item.id}
    >
      {content}
    </SortableItem>
  );
}

interface SortableItemProps {
  children: React.ReactNode;
  disabled: boolean;
  handleLabel?: string;
  id: string;
}

function SortableItem({
  id,
  children,
  disabled,
  handleLabel,
}: SortableItemProps) {
  const reducedMotion = useSyncExternalStore(
    subscribeReducedMotion,
    prefersReducedMotion
  );
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({
    disabled,
    id,
    transition: reducedMotion ? null : undefined,
  });

  const style: React.CSSProperties = {
    opacity: isDragging ? 0.5 : 1,
    transform: CSS.Translate.toString(transform),
    transition,
  };

  return (
    <li ref={setNodeRef} style={style} {...attributes}>
      <div
        className={SORTABLE_LIST_CLASS_NAMES.item}
        data-dragging={isDragging || undefined}
      >
        <Button
          disabled={disabled}
          type="button"
          variant="dragHandle"
          {...listeners}
          aria-label={handleLabel ?? t("common.dragToReorder")}
        >
          ⋮⋮
        </Button>
        <div className={SORTABLE_LIST_CLASS_NAMES.itemContent}>{children}</div>
      </div>
    </li>
  );
}
