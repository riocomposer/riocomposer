import { homedir } from "node:os";
import { join } from "node:path";

/** Override with RIOCOMPOSER_HOME to run against a scratch directory. */
export const riocomposerHome =
  process.env.RIOCOMPOSER_HOME ?? join(homedir(), ".riocomposer");

export const paths = {
  home: riocomposerHome,
  settings: join(riocomposerHome, "settings.json"),
  /** Each view's arrangement and the active view. */
  layout: join(riocomposerHome, "layout.json"),
  storage: join(riocomposerHome, "storage"),
  secrets: join(riocomposerHome, "secrets.json"),
  agentDir: join(riocomposerHome, "agent"),
  logs: join(riocomposerHome, "logs"),
};
