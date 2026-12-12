import { Result } from "@praha/byethrow";
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { is } from "valibot";
import type { IconName } from "@/components/icon";
import { Button } from "@/components/shared/Button";
import {
  type ChoiceGroup,
  ChoiceSelect,
} from "@/components/shared/ChoiceSelect";
import { Field } from "@/components/shared/Field";
import { ProgressStatus } from "@/components/shared/ProgressStatus";
import { Hint } from "@/components/shared/Typography";
import { t } from "@/i18n";
import { NotionErrorNotice } from "@/popup/panes/notion/NotionErrorNotice";
import { NotionFieldLabel } from "@/popup/panes/notion/NotionFieldLabel";
import {
  type NotionError,
  NotionOptionNameSchema,
  type NotionProperty,
} from "@/schemas/notion";

type CreateOption = (
  name: string
) => Promise<Result.Result<unknown, NotionError>>;

type OptionFieldProps = {
  disabled?: boolean;
  error?: string;
  icon?: IconName;
  id: string;
  labelHidden?: boolean;
  onCreateOption?: CreateOption;
  required?: boolean;
  supplement?: React.ReactNode;
  unselectedLabel: string;
} & (
  | {
      multiple: true;
      property: Extract<NotionProperty, { type: "multi_select" }>;
      selected: string[];
      onSelect: (value: string[]) => void;
    }
  | {
      multiple?: false;
      property: Extract<NotionProperty, { type: "select" | "status" }>;
      selected: string;
      onSelect: (value: string | null) => void;
    }
);

function groupStatusOptions(
  property: Extract<NotionProperty, { type: "select" | "status" }>
): ChoiceGroup[] {
  const remaining = new Map(
    property.options.map((option) => [option.id, option])
  );
  const groups: ChoiceGroup[] = [];
  if (property.type === "status") {
    for (const group of property.groups ?? []) {
      const items = group.option_ids.flatMap((id) => {
        const option = remaining.get(id);
        remaining.delete(id);
        return option ? [option] : [];
      });
      if (items.length > 0) {
        groups.push({ id: group.id, items, name: group.name });
      }
    }
  }
  if (groups.length > 0 && remaining.size > 0) {
    groups.push({
      id: "",
      items: [...remaining.values()],
      name: t("notionPane.choices.ungrouped"),
    });
  }
  return groups;
}

function removeLabel(name: string): string {
  return t("notionPane.choices.remove", { name });
}

function createLabel(name: string): string {
  return t("notionPane.choices.create", { name });
}

function optionNameProblem(name: string): string | undefined {
  if (name.includes(",")) {
    return t("notionPane.choices.nameComma");
  }
  return is(NotionOptionNameSchema, name)
    ? undefined
    : t("notionPane.choices.nameLength");
}

type Confirmation = {
  error?: NotionError;
  name: string;
  running: boolean;
  token: number;
};

type NameProblem = { message: string; selectedKey: string };

function OptionCreateConfirm({
  addRef,
  confirmation,
  disabled,
  onAdd,
  onCancel,
}: {
  addRef: React.RefObject<HTMLElement | null>;
  confirmation: Confirmation;
  disabled: boolean;
  onAdd: () => void;
  onCancel: () => void;
}): React.JSX.Element {
  const messageId = useId();
  const { error, name, running } = confirmation;
  const locked = running || disabled;
  return (
    <div className="notion-option-confirm">
      <Hint id={messageId}>
        {t("notionPane.choices.confirmMessage", { name })}
      </Hint>
      <div className="notion-option-confirm-actions">
        <Button
          aria-describedby={messageId}
          aria-disabled={locked}
          onClick={onAdd}
          ref={addRef}
          size="small"
          type="button"
          variant="outline"
        >
          {t("notionPane.choices.confirmAdd")}
        </Button>
        <Button
          aria-disabled={locked}
          onClick={onCancel}
          size="small"
          type="button"
          variant="ghost"
        >
          {t("notionPane.choices.confirmCancel")}
        </Button>
        <ProgressStatus
          label={running ? t("notionPane.choices.creating") : undefined}
          standalone
        />
      </div>
      {error ? <NotionErrorNotice error={error} /> : null}
    </div>
  );
}

export function NotionOptionField(props: OptionFieldProps): React.JSX.Element {
  const {
    disabled,
    icon,
    id,
    labelHidden,
    onCreateOption,
    property,
    required,
    supplement,
  } = props;
  const selectedKey = props.multiple
    ? props.selected.join(",")
    : props.selected;
  const [problem, setProblem] = useState<NameProblem | null>(null);
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const tokenRef = useRef(0);
  const addRef = useRef<HTMLElement | null>(null);
  const confirmToken = confirmation?.token;
  const error =
    problem?.selectedKey === selectedKey ? problem.message : props.error;
  const errorId = error ? id.concat("-error") : undefined;

  useEffect(() => {
    if (confirmToken !== undefined) {
      addRef.current?.focus();
    }
  }, [confirmToken]);

  const focusInput = useCallback(() => {
    addRef.current?.ownerDocument.getElementById(id)?.focus();
  }, [id]);
  const requestCreation = useCallback(
    (name: string) => {
      const message = optionNameProblem(name);
      if (message) {
        setConfirmation(null);
        setProblem({ message, selectedKey });
        return;
      }
      tokenRef.current += 1;
      setProblem(null);
      setConfirmation({ name, running: false, token: tokenRef.current });
    },
    [selectedKey]
  );
  const cancelCreation = useCallback(() => {
    if (confirmation?.running || disabled) {
      return;
    }
    tokenRef.current += 1;
    setConfirmation(null);
    focusInput();
  }, [confirmation?.running, disabled, focusInput]);
  const confirmCreation = useCallback(async () => {
    if (!confirmation || confirmation.running || disabled || !onCreateOption) {
      return;
    }
    const { name, token } = confirmation;
    setConfirmation({ name, running: true, token });
    const result = await onCreateOption(name);
    if (tokenRef.current !== token) {
      return;
    }
    if (Result.isSuccess(result)) {
      focusInput();
      setConfirmation(null);
      return;
    }
    setConfirmation({ error: result.error, name, running: false, token });
  }, [confirmation, disabled, focusInput, onCreateOption]);
  const create = useMemo(
    () =>
      onCreateOption
        ? { getLabel: createLabel, onRequest: requestCreation }
        : undefined,
    [onCreateOption, requestCreation]
  );
  const { options } = property;
  const groups = useMemo(
    () => (property.type === "status" ? groupStatusOptions(property) : []),
    [property]
  );
  const sharedProps = {
    create,
    disabled,
    emptyMessage: t(
      options.length
        ? "notionPane.choices.noMatches"
        : "notionPane.choices.empty"
    ),
    errorId,
    groups,
    id,
    options,
    required,
  };
  return (
    <Field
      htmlFor={id}
      label={
        <NotionFieldLabel icon={icon} marked={required} name={property.name} />
      }
      labelHidden={labelHidden}
    >
      {props.multiple ? (
        <ChoiceSelect
          {...sharedProps}
          getRemoveLabel={removeLabel}
          multiple
          onSelect={props.onSelect}
          placeholder={t("notionPane.choices.search")}
          selected={props.selected}
        />
      ) : (
        <ChoiceSelect
          {...sharedProps}
          clearLabel={t("notionPane.choices.clear", { name: property.name })}
          onSelect={props.onSelect}
          placeholder={props.unselectedLabel}
          selected={props.selected}
          showLabel={t("notionPane.choices.show", { name: property.name })}
          valuePill={property.type === "status"}
        />
      )}
      {confirmation ? (
        <OptionCreateConfirm
          addRef={addRef}
          confirmation={confirmation}
          disabled={Boolean(disabled)}
          onAdd={confirmCreation}
          onCancel={cancelCreation}
        />
      ) : null}
      {supplement}
      {error ? (
        <Hint
          className="hint--danger"
          data-notion-save-target={props.error && id}
          id={errorId}
          role="alert"
        >
          {error}
        </Hint>
      ) : null}
    </Field>
  );
}
