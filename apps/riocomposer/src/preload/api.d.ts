export type RiocomposerApi = {
  platform: NodeJS.Platform;
  getVersion: () => Promise<string>;
};

declare global {
  interface Window {
    riocomposer: RiocomposerApi;
  }
}
