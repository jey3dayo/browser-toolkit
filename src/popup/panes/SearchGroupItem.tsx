import { useCallback, useMemo } from "react";
import { Icon } from "@/components/icon";
import { Button } from "@/components/shared/Button";
import { Input } from "@/components/shared/Input";
import { ListItemRow, ListItemRowText } from "@/components/shared/ListItemRow";
import { Switch } from "@/components/shared/Switch";
import { Hint } from "@/components/shared/Typography";
import { t } from "@/i18n";
import {
  resolveGroupSearchEngines,
  type SearchEngineGroup,
} from "@/search_engine_groups";
import type { SearchEngine } from "@/search_engine_types";

export type SearchGroupItemProps = {
  group: SearchEngineGroup;
  engines: SearchEngine[];
  enginesById: Map<string, SearchEngine>;
  isExpanded: boolean;
  isEditingName: boolean;
  editingNameValue: string;
  setEditingNameValue: (value: string) => void;
  toggleGroupExpand: (groupId: string) => void;
  startEditingGroupName: (group: SearchEngineGroup) => void;
  cancelEditingGroupName: () => void;
  saveGroupName: (groupId: string) => Promise<void>;
  toggleGroupEnabled: (groupId: string, checked: boolean) => Promise<void>;
  removeGroup: (groupId: string) => Promise<void>;
  toggleEngineInGroup: (
    groupId: string,
    engineId: string,
    isIncluded: boolean
  ) => Promise<void>;
};

type InlineEditRowProps = {
  groupId: string;
  value: string;
  onValueChange: (value: string) => void;
  onSave: (groupId: string) => Promise<void>;
  onCancel: () => void;
};

function InlineEditRow({
  groupId,
  value,
  onValueChange,
  onSave,
  onCancel,
}: InlineEditRowProps): React.JSX.Element {
  const save = useCallback(() => {
    onSave(groupId).catch(() => {});
  }, [groupId, onSave]);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === "Enter") {
        e.preventDefault();
        save();
      }
      if (e.key === "Escape") {
        onCancel();
      }
    },
    [onCancel, save]
  );

  return (
    <div className="inline-edit-row">
      <Input
        autoFocus
        className="inline-edit-input"
        data-testid="edit-group-name-input"
        onKeyDown={handleKeyDown}
        onValueChange={onValueChange}
        type="text"
        value={value}
        variant="pattern"
      />
      <Button
        data-testid="save-group-name"
        onClick={save}
        size="small"
        type="button"
        variant="ghost"
      >
        {t("searchGroups.saveName")}
      </Button>
      <Button onClick={onCancel} size="small" type="button" variant="ghost">
        {t("searchGroups.cancelName")}
      </Button>
    </div>
  );
}

type GroupEngineMembershipRowProps = {
  group: SearchEngineGroup;
  engine: SearchEngine;
  checked: boolean;
  onCheckedChange: (
    groupId: string,
    engineId: string,
    isIncluded: boolean
  ) => Promise<void>;
};

function GroupEngineMembershipRow({
  group,
  engine,
  checked,
  onCheckedChange,
}: GroupEngineMembershipRowProps): React.JSX.Element {
  const handleCheckedChange = useCallback(
    (nextChecked: boolean) => {
      onCheckedChange(group.id, engine.id, nextChecked).catch(() => {});
    },
    [onCheckedChange, group.id, engine.id]
  );

  return (
    <div className="group-engine-item">
      <span className="group-engine-name">{engine.name}</span>
      <Switch
        aria-label={t("searchGroups.includeEngineAria", {
          engine: engine.name,
          group: group.name,
        })}
        checked={checked}
        data-testid={`group-engine-${group.id}-${engine.id}`}
        onCheckedChange={handleCheckedChange}
      />
    </div>
  );
}

type GroupEngineMembershipListProps = {
  group: SearchEngineGroup;
  engines: SearchEngine[];
  onCheckedChange: (
    groupId: string,
    engineId: string,
    isIncluded: boolean
  ) => Promise<void>;
};

function GroupEngineMembershipList({
  group,
  engines,
  onCheckedChange,
}: GroupEngineMembershipListProps): React.JSX.Element {
  const engineIdSet = new Set(group.engineIds);
  return (
    <div className="group-engines-list">
      <Hint as="div" className="group-engines-header">
        {t("searchGroups.enginesLabel")}
      </Hint>
      {engines.map((engine) => (
        <GroupEngineMembershipRow
          checked={engineIdSet.has(engine.id)}
          engine={engine}
          group={group}
          key={engine.id}
          onCheckedChange={onCheckedChange}
        />
      ))}
    </div>
  );
}

export function SearchGroupItem(
  props: SearchGroupItemProps
): React.JSX.Element {
  const {
    group,
    engines,
    enginesById,
    isExpanded,
    isEditingName,
    editingNameValue,
    setEditingNameValue,
    toggleGroupExpand,
    startEditingGroupName,
    cancelEditingGroupName,
    saveGroupName,
    toggleGroupEnabled,
    removeGroup,
    toggleEngineInGroup,
  } = props;

  const groupEngines = group.engineIds
    .map((id) => enginesById.get(id))
    .filter((engine): engine is SearchEngine => engine !== undefined);

  const disabledNames = groupEngines
    .filter((engine) => !engine.enabled)
    .map((engine) => engine.name);

  const handleToggleGroupEnabled = useCallback(
    (checked: boolean) => {
      toggleGroupEnabled(group.id, checked).catch(() => {});
    },
    [toggleGroupEnabled, group.id]
  );
  const handleStartEditing = useCallback(
    (event: React.MouseEvent) => {
      event.stopPropagation();
      startEditingGroupName(group);
    },
    [startEditingGroupName, group]
  );
  const handleRemoveGroup = useCallback(() => {
    removeGroup(group.id).catch(() => {});
  }, [removeGroup, group.id]);
  const handleToggleGroupExpand = useCallback(() => {
    toggleGroupExpand(group.id);
  }, [toggleGroupExpand, group.id]);

  const listItemActions = useMemo(() => {
    const editLabel = t("searchGroups.editAria", { name: group.name });
    return (
      <>
        <Switch
          aria-label={t("searchGroups.enableAria", { name: group.name })}
          checked={group.enabled}
          data-testid={`group-enabled-${group.id}`}
          onCheckedChange={handleToggleGroupEnabled}
        />
        <Button
          aria-label={editLabel}
          data-testid={`edit-group-${group.id}`}
          onClick={handleStartEditing}
          title={editLabel}
          type="button"
          variant="edit"
        >
          <Icon aria-hidden="true" name="pencil" size={12} />
        </Button>
        <Button
          data-testid={`remove-group-${group.id}`}
          onClick={handleRemoveGroup}
          type="button"
          variant="danger"
        >
          {t("common.delete")}
        </Button>
      </>
    );
  }, [group, handleToggleGroupEnabled, handleStartEditing, handleRemoveGroup]);
  const listItemLeading = useMemo(() => {
    const expandLabel = t(
      isExpanded ? "searchGroups.collapseAria" : "searchGroups.expandAria",
      { name: group.name }
    );
    return (
      <Button
        aria-expanded={isExpanded}
        aria-label={expandLabel}
        data-testid={`expand-group-${group.id}`}
        onClick={handleToggleGroupExpand}
        title={expandLabel}
        type="button"
        variant="expandIndicator"
      >
        <Icon
          aria-hidden="true"
          name={isExpanded ? "chevron-down" : "chevron-right"}
          size={14}
        />
      </Button>
    );
  }, [group.id, group.name, isExpanded, handleToggleGroupExpand]);

  return (
    <div>
      <ListItemRow actions={listItemActions} leading={listItemLeading}>
        {isEditingName ? (
          <InlineEditRow
            groupId={group.id}
            onCancel={cancelEditingGroupName}
            onSave={saveGroupName}
            onValueChange={setEditingNameValue}
            value={editingNameValue}
          />
        ) : (
          <Button
            aria-expanded={isExpanded}
            onClick={handleToggleGroupExpand}
            type="button"
            variant="groupExpand"
          >
            <ListItemRowText
              meta={groupEngines.map((engine) => engine.name).join(", ")}
              title={group.name}
            />
          </Button>
        )}
      </ListItemRow>

      {resolveGroupSearchEngines(group, engines).length === 0 && (
        <Hint as="div">{t("searchGroups.noEnabledEngines")}</Hint>
      )}

      {disabledNames.length > 0 && (
        <Hint as="div">
          {t("searchGroups.disabledEngines", {
            names: disabledNames.join("、"),
          })}
        </Hint>
      )}

      {isExpanded && (
        <GroupEngineMembershipList
          engines={engines}
          group={group}
          onCheckedChange={toggleEngineInGroup}
        />
      )}
    </div>
  );
}
