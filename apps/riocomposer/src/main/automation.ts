/**
 * How the app is being driven, read once from the environment (ADR 0029).
 * `RIOCOMPOSER_CDP_PORT` opens Chromium's debugging port on 127.0.0.1 so
 * Claude Code and the end-to-end tests can drive the app; `RIOCOMPOSER_TEST=1`
 * makes it deterministic: a fixed window size and no animations.
 */
export const automation = {
  cdpPort: process.env.RIOCOMPOSER_CDP_PORT?.match(/^\d+$/)
    ? process.env.RIOCOMPOSER_CDP_PORT
    : undefined,
  test: process.env.RIOCOMPOSER_TEST === "1",
};

/** The window size; fixed in test mode, so screenshots and pointer positions repeat. */
export const WINDOW_SIZE = { width: 1440, height: 900 };
