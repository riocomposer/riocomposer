/** Where Riocomposer lives on this machine. Riocomposer always runs from the user's home. */
export type RiocomposerPaths = {
  /** The user's home folder. */
  home: string;
  /** `~/.riocomposer`: configuration (`settings.json`) and state. */
  riocomposerHome: string;
};
