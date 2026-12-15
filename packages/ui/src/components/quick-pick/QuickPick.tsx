import type { CommandRegistry } from "../../commands/CommandRegistry";
import { commandLabel } from "../../commands/CommandRegistry";
import type { KeybindingRegistry } from "../../keybindings/KeybindingRegistry";
import { formatKeybinding } from "../../keybindings/keyParser";
import type { MenuItem } from "../../menu/types";
import { ModalFrame } from "../floating/modal/ModalFrame";
import { SearchableTreeNavigator } from "../navigation/searchable-tree-navigator/SearchableTreeNavigator";
import { Skeleton } from "../skeleton/Skeleton";

export type QuickPickProps = {
  items: MenuItem[];
  /** The items are still being loaded: show placeholders instead of the list. */
  loading?: boolean;
  placeholder: string;
  "data-testid"?: string;
};

/** A searchable, keyboard-driven list in a modal frame (command palette, pickers). */
export const QuickPick = ({
  items,
  loading = false,
  placeholder,
  "data-testid": testId,
}: QuickPickProps) =>
  loading ? (
    <ModalFrame data-testid={testId}>
      <div
        className="flex flex-col gap-1.5 p-2"
        role="status"
        aria-label="Loading"
      >
        <Skeleton className="mb-1 h-8 w-full" />
        {[0, 1, 2, 3, 4].map((row) => (
          <Skeleton key={row} className="h-5 w-full" />
        ))}
      </div>
    </ModalFrame>
  ) : (
    <ModalFrame data-testid={testId}>
      <SearchableTreeNavigator
        items={items}
        placeHolder={placeholder}
        data-testid={testId ? `${testId}-navigator` : undefined}
      />
    </ModalFrame>
  );

export type CommandMenuItemsOptions = {
  commands: CommandRegistry;
  keybindings?: KeybindingRegistry;
  onRun: (commandId: string) => void;
};

export const commandMenuItems = ({
  commands,
  keybindings,
  onRun,
}: CommandMenuItemsOptions): MenuItem[] =>
  commands
    .getAll()
    .filter((command) => !command.hidden)
    .sort((a, b) => commandLabel(a).localeCompare(commandLabel(b)))
    .map((command) => {
      const key = keybindings?.lookupKey(command.id);
      return {
        id: command.id,
        label: commandLabel(command),
        subtitle: command.description,
        icon: command.icon,
        hint: key ? formatKeybinding(key) : undefined,
        onExecute: () => onRun(command.id),
      };
    });
