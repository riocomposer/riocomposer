import { type MenuItem, QuickPick } from "@riocomposer/ui";
import type { Workbench } from "./Workbench";

export const createQuickPickModal =
  (workbench: Workbench) =>
  (placeholder: string, items: MenuItem[]): void => {
    workbench.dialogs.modals.openModal({
      size: "lg",
      alignment: "top",
      showBackdrop: true,
      content: (
        <QuickPick
          placeholder={placeholder}
          items={items}
          data-testid="quick-pick"
        />
      ),
    });
  };
