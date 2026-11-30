import {
  array,
  type InferOutput,
  literal,
  optional,
  picklist,
  safeParse,
  strictObject,
  string,
  tupleWithRest,
  union,
} from "valibot";
import {
  createMenuItem,
  removeAllMenus,
  removeMenuItem,
  updateMenuItem,
} from "@/background/context_menu_builder";
import { runSequentially } from "@/utils/async";

const CONTEXT_SCHEMA = picklist(["page", "selection", "editable", "link"]);
const CONTEXTS_SCHEMA = tupleWithRest([CONTEXT_SCHEMA], CONTEXT_SCHEMA);
const MENU_ITEM_SCHEMA = union([
  strictObject({
    contexts: CONTEXTS_SCHEMA,
    id: string(),
    parentId: optional(string()),
    title: string(),
    type: optional(literal("normal")),
  }),
  strictObject({
    contexts: CONTEXTS_SCHEMA,
    id: string(),
    parentId: optional(string()),
    type: literal("separator"),
  }),
]);
const MENU_ITEMS_SCHEMA = array(MENU_ITEM_SCHEMA);

type MenuItem = InferOutput<typeof MENU_ITEM_SCHEMA>;
type ParentId = string | undefined;
type ReconcilePlan = {
  createItems: MenuItem[];
  removeRoots: MenuItem[];
  updates: MenuItem[];
};

const SNAPSHOT_KEY = "contextMenuRegistrySnapshot";

function findMenuTreeError(items: readonly MenuItem[]): string | undefined {
  const seenIds = new Set<string>();

  for (const item of items) {
    if (seenIds.has(item.id)) {
      return `Duplicate context menu item ID: ${item.id}`;
    }
    if (item.parentId !== undefined && !seenIds.has(item.parentId)) {
      return `Context menu parent must appear before child: ${item.id}`;
    }
    seenIds.add(item.id);
  }
}

function readSnapshot(): Promise<MenuItem[] | undefined> {
  return chrome.storage.session.get(SNAPSHOT_KEY).then((stored) => {
    const result = safeParse(MENU_ITEMS_SCHEMA, stored[SNAPSHOT_KEY]);
    return result.success &&
      result.output.length > 0 &&
      findMenuTreeError(result.output) === undefined
      ? result.output
      : undefined;
  });
}

export async function hasValidContextMenuSnapshot(): Promise<boolean> {
  return (await readSnapshot()) !== undefined;
}

function hasChangedProperties(existing: MenuItem, desired: MenuItem): boolean {
  const existingTitle = "title" in existing ? existing.title : undefined;
  const desiredTitle = "title" in desired ? desired.title : undefined;
  return (
    existingTitle !== desiredTitle ||
    existing.contexts.length !== desired.contexts.length ||
    desired.contexts.some(
      (context, index) => context !== existing.contexts[index]
    )
  );
}

function buildPlan(
  existing: readonly MenuItem[],
  desired: readonly MenuItem[]
): ReconcilePlan {
  const existingById = new Map(
    existing.map((item, index) => [item.id, { index, item }])
  );
  const retainedIds = new Set<string>();
  const appendedParents = new Set<ParentId>();
  const lastRetainedIndex = new Map<ParentId, number>();
  const createItems: MenuItem[] = [];
  const updates: MenuItem[] = [];

  for (const item of desired) {
    const parentIsRetained =
      item.parentId === undefined || retainedIds.has(item.parentId);
    const existingEntry = existingById.get(item.id);
    const previousIndex = lastRetainedIndex.get(item.parentId) ?? -1;
    const canRetain =
      parentIsRetained &&
      !appendedParents.has(item.parentId) &&
      existingEntry !== undefined &&
      existingEntry.item.parentId === item.parentId &&
      (existingEntry.item.type ?? "normal") === (item.type ?? "normal") &&
      existingEntry.index > previousIndex;

    if (!canRetain) {
      createItems.push(item);
      appendedParents.add(item.parentId);
      continue;
    }

    retainedIds.add(item.id);
    lastRetainedIndex.set(item.parentId, existingEntry.index);
    if (hasChangedProperties(existingEntry.item, item)) {
      updates.push(item);
    }
  }

  return {
    createItems,
    removeRoots: existing.filter(
      (item) =>
        !retainedIds.has(item.id) &&
        (item.parentId === undefined || retainedIds.has(item.parentId))
    ),
    updates,
  };
}

export async function reconcileContextMenus(
  descriptors: readonly chrome.contextMenus.CreateProperties[]
): Promise<void> {
  const parsed = safeParse(MENU_ITEMS_SCHEMA, descriptors);
  if (!parsed.success) {
    throw new Error(
      "Context menu descriptors do not match the supported schema"
    );
  }
  const desired = parsed.output;
  const treeError = findMenuTreeError(desired);
  if (treeError !== undefined) {
    throw new Error(treeError);
  }

  const existing = await readSnapshot();
  const plan = existing ? buildPlan(existing, desired) : undefined;
  if (
    plan &&
    plan.createItems.length === 0 &&
    plan.removeRoots.length === 0 &&
    plan.updates.length === 0
  ) {
    return;
  }

  await chrome.storage.session.remove(SNAPSHOT_KEY);
  if (plan) {
    await runSequentially(plan.removeRoots, (item) => removeMenuItem(item.id));
    await runSequentially(plan.updates, (item) =>
      updateMenuItem(item.id, item)
    );
  } else {
    await removeAllMenus();
  }
  await runSequentially(plan?.createItems ?? desired, createMenuItem);
  await chrome.storage.session.set({ [SNAPSHOT_KEY]: desired });
}
