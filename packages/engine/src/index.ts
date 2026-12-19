export { checkProject, checkWorkspace, type WorkspaceCheck } from "./check";
export {
  builtinModules,
  compositionModule,
  loadModuleDir,
  loadModuleFile,
  type ModuleInfo,
  type ModuleSet,
  type ModuleSource,
  RIO_GLOBAL,
} from "./modules";
export { formatTimeline } from "./print";
export {
  createProject,
  createWorkspace,
  type NewProjectOptions,
  writeSchemas,
} from "./scaffold";
export {
  compositionId,
  compositionsOf,
  createComposition,
  findWorkspaceRoot,
  type LoadedComposition,
  type LoadedProject,
  type LoadedWorkspace,
  type LoadOptions,
  listProjects,
  loadProject,
  loadWorkspace,
  MAIN,
  PROJECT_FILE,
  saveTimeline,
  WORKSPACE_FILE,
} from "./workspace";
