export type {
  AgentBackendStatus,
  AgentChatClient,
  AgentChatsApi,
  AgentChatTab,
  AgentClient,
  AgentEvent,
  AgentModel,
  AgentSessionSummary,
  AgentSetupStep,
  AgentState,
  ChatImage,
  ChatMessage,
  ChatPart,
} from "./common/agent";
export type { Disposable } from "./common/disposable";
export type { ExtensionInfo } from "./common/extension";
export type {
  DirectoryEntry,
  FileChange,
  FileStat,
  FileSystem,
  FileType,
} from "./common/fs";
export type {
  Layout,
  OpenWidgetOptions,
  Part,
  PartId,
  Tab,
} from "./common/layout";
export { PART_IDS } from "./common/layout";
export type { RiocomposerPaths } from "./common/paths";
export type {
  PromptDefinition,
  PromptInfo,
  PromptPlacement,
  PromptVariable,
} from "./common/prompt";
export type { ViewOverride, ViewsSettings } from "./common/view";
export {
  type ActivityApi,
  type AgentChatPromptsApi,
  type AgentPrompt,
  type AgentPromptChip,
  type AgentPromptsApi,
  type AppInfo,
  type ApprovalItem,
  type ApprovalRequest,
  type ApprovalsApi,
  type DialogsApi,
  defineUiExtension,
  defineWidget,
  type HostChannel,
  IN_APP_AGENT,
  type LayoutApi,
  type OverlayDefinition,
  type OverlayProps,
  type OverlaysApi,
  type PickItem,
  type PreviewFile,
  type PromptsApi,
  type PromptValues,
  type ShellApi,
  type StatusBarApi,
  type StatusItemDefinition,
  type StatusItemProps,
  type StorageApi,
  type UiContext,
  type UiExtension,
  type UiFileSystem,
  type WidgetAction,
  type WidgetDefinition,
  type WidgetProps,
  type WidgetRegistryApi,
} from "./ui";
