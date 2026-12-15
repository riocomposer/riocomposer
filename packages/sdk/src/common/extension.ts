/** Which built-in part of Riocomposer a piece of code belongs to. */
export type ExtensionInfo = {
  id: string;
  displayName: string;
  description?: string;
  /** Always empty: nothing is loaded from disk. */
  path: string;
};
