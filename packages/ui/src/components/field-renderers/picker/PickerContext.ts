import { createContext } from "react";

export type FieldPicker = {
  /**
   * Runs the action a "picker" field's button names (its `pickerAction`), usually by
   * showing a list to choose from. Resolves with the field's new value, or
   * undefined when the user backs out.
   */
  pick: (action: string, current: string) => Promise<string | undefined>;
  /**
   * What the field's value means in words, shown under it: names for ids, say.
   * It may be slow (it can ask a server); placeholders show meanwhile.
   */
  describe?: (action: string, value: string) => Promise<string | undefined>;
};

export const FieldPickerContext = createContext<FieldPicker | undefined>(
  undefined,
);
