import type { DialogsApi } from "@riocomposer/sdk";
import {
  Button,
  ButtonBar,
  type MenuItem,
  ModalFrameStructured,
  QuickPick,
  TextInput,
  type UseModalResult,
} from "@riocomposer/ui";
import { useEffect, useState } from "react";

/** A row of the pick list: a menu item that can carry a star, which toggles without choosing the row. */
type PickerItem = Omit<MenuItem, "onExecute" | "star"> & {
  star?: {
    on: boolean;
    title: string;
    set: (on: boolean) => Promise<void>;
  };
};

/**
 * Promise-based dialogs usable outside React (by extensions and by the
 * agent). Bound to the ModalProvider by <DialogServiceBridge/>.
 */
export class DialogService implements Omit<DialogsApi, "pickPath"> {
  private modal: UseModalResult | undefined;
  private inputCancellations = new Map<string, () => void>();

  bind(modal: UseModalResult): void {
    this.modal = modal;
  }

  get modals(): UseModalResult {
    if (!this.modal) throw new Error("Dialogs are not ready yet");
    return this.modal;
  }

  confirm(title: string, message?: string): Promise<boolean> {
    return new Promise((resolve) => {
      let settled = false;
      const finish = (value: boolean) => {
        if (settled) return;
        settled = true;
        resolve(value);
        this.modals.closeModal(id);
      };
      const id = this.modals.openModal({
        size: "md",
        alignment: "center",
        showBackdrop: true,
        onDismiss: () => {
          if (!settled) {
            settled = true;
            resolve(false);
          }
        },
        content: (
          <ModalFrameStructured
            header={<h2 className="font-semibold">{title}</h2>}
            body={
              message ? (
                <p className="whitespace-pre-wrap text-sm text-muted-foreground">
                  {message}
                </p>
              ) : undefined
            }
            footer={
              <ButtonBar className="p-3">
                <Button onClick={() => finish(false)}>Cancel</Button>
                <Button autoFocus onClick={() => finish(true)}>
                  OK
                </Button>
              </ButtonBar>
            }
          />
        ),
      });
    });
  }

  input(
    title: string,
    options: {
      placeholder?: string;
      defaultValue?: string;
      secret?: boolean;
      dialogId?: string;
    } = {},
  ): Promise<string | undefined> {
    const { dialogId, ...inputOptions } = options;
    return new Promise((resolve) => {
      let settled = false;
      const finish = (value: string | undefined) => {
        if (settled) return;
        settled = true;
        if (dialogId) this.inputCancellations.delete(dialogId);
        resolve(value);
        this.modals.closeModal(id);
      };
      const id = this.modals.openModal({
        size: "md",
        alignment: "top",
        showBackdrop: true,
        onDismiss: () => {
          if (!settled) {
            settled = true;
            if (dialogId) this.inputCancellations.delete(dialogId);
            resolve(undefined);
          }
        },
        content: (
          <InputDialog title={title} {...inputOptions} onDone={finish} />
        ),
      });
      if (dialogId)
        this.inputCancellations.set(dialogId, () => finish(undefined));
    });
  }

  cancelInput(dialogId: string): void {
    this.inputCancellations.get(dialogId)?.();
  }

  select(title: string, options: string[]): Promise<string | undefined> {
    return this.pick(
      title,
      options.map((option) => ({ id: option, label: option })),
    ).then((item) => item?.id);
  }

  /** Shows a searchable list; resolves with the chosen item. Items may still be loading: placeholders show until they arrive. */
  pick(
    placeholder: string,
    items: PickerItem[] | Promise<PickerItem[]>,
    onFocus?: (item: PickerItem) => void,
  ): Promise<PickerItem | undefined> {
    return new Promise((resolve) => {
      let settled = false;
      const finish = (item: PickerItem | undefined) => {
        if (settled) return;
        settled = true;
        resolve(item);
        this.modals.closeModal(id);
      };
      const id = this.modals.openModal({
        size: "lg",
        alignment: "top",
        showBackdrop: true,
        onDismiss: () => {
          if (!settled) {
            settled = true;
            resolve(undefined);
          }
        },
        content: (
          <LoadingQuickPick
            placeholder={placeholder}
            items={items}
            onFocus={onFocus}
            onPick={finish}
          />
        ),
      });
    });
  }
}

type LoadingQuickPickProps = {
  placeholder: string;
  items: PickerItem[] | Promise<PickerItem[]>;
  onFocus?: (item: PickerItem) => void;
  onPick: (item: PickerItem | undefined) => void;
};

/** A quick pick that shows placeholders while its items load, and says so if they cannot. */
const LoadingQuickPick = ({
  placeholder,
  items,
  onFocus,
  onPick,
}: LoadingQuickPickProps) => {
  const [loaded, setLoaded] = useState<PickerItem[] | undefined>(
    Array.isArray(items) ? items : undefined,
  );
  const [failure, setFailure] = useState<string | undefined>();
  useEffect(() => {
    if (Array.isArray(items)) return;
    let current = true;
    items.then(
      (found) => current && setLoaded(found),
      (error) =>
        current &&
        setFailure(error instanceof Error ? error.message : String(error)),
    );
    return () => {
      current = false;
    };
  }, [items]);

  if (failure) {
    return (
      <QuickPick
        placeholder={placeholder}
        items={[
          { id: "failed", label: failure, onExecute: () => onPick(undefined) },
        ]}
      />
    );
  }
  const toggleStar = (item: PickerItem) => {
    const star = item.star;
    if (!star) return;
    const mark = (on: boolean) =>
      setLoaded((all) =>
        all?.map((other) =>
          other.id === item.id && other.star
            ? { ...other, star: { ...other.star, on } }
            : other,
        ),
      );
    const next = !star.on;
    mark(next);
    star.set(next).catch(() => mark(star.on));
  };

  return (
    <QuickPick
      placeholder={placeholder}
      loading={!loaded}
      items={(loaded ?? []).map(({ star, ...item }) => ({
        ...item,
        star: star && {
          on: star.on,
          title: star.title,
          onToggle: () => toggleStar({ ...item, star }),
        },
        onFocus: onFocus ? () => onFocus(item) : undefined,
        onExecute: () => onPick(item),
      }))}
    />
  );
};

const InputDialog = ({
  title,
  placeholder,
  defaultValue,
  secret,
  onDone,
}: {
  title: string;
  placeholder?: string;
  defaultValue?: string;
  secret?: boolean;
  onDone: (value: string | undefined) => void;
}) => {
  const [value, setValue] = useState(defaultValue ?? "");
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        onDone(value);
      }}
    >
      <ModalFrameStructured
        header={<h2 className="font-semibold">{title}</h2>}
        body={
          <TextInput
            autoFocus
            type={secret ? "password" : "text"}
            placeholder={placeholder}
            value={value}
            onChange={(event) => setValue(event.target.value)}
          />
        }
        footer={
          <ButtonBar className="p-3">
            <Button type="button" onClick={() => onDone(undefined)}>
              Cancel
            </Button>
            <Button type="submit">OK</Button>
          </ButtonBar>
        }
      />
    </form>
  );
};
