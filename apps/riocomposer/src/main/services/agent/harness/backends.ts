import { join } from "node:path";
import {
  AGENT_BACKENDS,
  type AgentBackendId,
  DEFAULT_AGENT_BACKEND,
} from "../../../../common/agentBackends";
import type { Settings } from "../../../../common/host-contract";
import type { ModelAccess } from "../ModelAccess";
import type { AgentDialogs, AgentHarness, HarnessEvent } from "./AgentHarness";
import { ClaudeCodeHarness } from "./claude-code/ClaudeCodeHarness";
import { PiHarness } from "./pi/PiHarness";

/** What every backend is built from. */
export type BackendContext = {
  settings: Settings;
  /** Riocomposer's own folder for the agents' state, e.g. `~/.riocomposer/agent`. */
  agentDir: string;
  cwd: string;
  systemPrompt: string;
  modelAccess: ModelAccess;
  dialogs: AgentDialogs;
  env: NodeJS.ProcessEnv;
  emit: (event: HarnessEvent) => void;
};

type Backend = {
  create(context: BackendContext): AgentHarness;
  /** The settings that remember a model the user picked. */
  saveModel(
    agent: Settings["agent"],
    model: { provider: string; id: string },
  ): Settings["agent"];
};

/** A `$NAME` setting's value from the environment. */
const fromEnv = (env: NodeJS.ProcessEnv, reference?: string) =>
  reference?.startsWith("$") ? env[reference.slice(1)] : undefined;

const BACKENDS: Record<AgentBackendId, Backend> = {
  pi: {
    create: (c) =>
      new PiHarness({
        agentDir: c.agentDir,
        cwd: c.cwd,
        model: c.settings.agent.model,
        modelAccess: c.modelAccess,
        appendSystemPrompt: c.systemPrompt,
        dialogs: c.dialogs,
        emit: c.emit,
      }),
    saveModel: (agent, model) => ({ ...agent, model }),
  },
  "claude-code": {
    create: (c) => {
      const options = c.settings.agent.claudeCode ?? {};
      return new ClaudeCodeHarness({
        sessionsDir: join(c.agentDir, "claude-code"),
        systemPrompt: c.systemPrompt,
        model: options.model,
        apiKey: fromEnv(c.env, options.apiKey),
        executable: options.executable,
        emit: c.emit,
        log: (line) => console.log(`[claude-code] ${line.trimEnd()}`),
      });
    },
    saveModel: (agent, model) => ({
      ...agent,
      claudeCode: { ...agent.claudeCode, model: model.id },
    }),
  },
  codex: {
    create: () => unavailable("codex"),
    saveModel: (agent, model) => ({
      ...agent,
      codex: { ...agent.codex, model: model.id },
    }),
  },
  opencode: {
    create: () => unavailable("opencode"),
    saveModel: (agent, model) => ({
      ...agent,
      opencode: { ...agent.opencode, model: `${model.provider}/${model.id}` },
    }),
  },
};

/** The backend `agent.backend` names; pi when it is unset or unknown. */
export const backendId = (settings: Settings): AgentBackendId => {
  const id = settings.agent.backend;
  return id && id in BACKENDS ? id : DEFAULT_AGENT_BACKEND;
};

export const createHarness = (context: BackendContext): AgentHarness =>
  BACKENDS[backendId(context.settings)].create(context);

export const saveModel = (
  settings: Settings,
  model: { provider: string; id: string },
): Settings["agent"] =>
  BACKENDS[backendId(settings)].saveModel(settings.agent, model);

const unavailable = (id: AgentBackendId): AgentHarness => {
  const name = AGENT_BACKENDS.find((b) => b.id === id)?.name ?? id;
  const fail = async (): Promise<never> => {
    throw new Error(`${name} is not supported yet.`);
  };
  return {
    id,
    name,
    setupHint: `${name} is not supported yet. Set agent.backend to "pi" or "claude-code" in Settings.`,
    capabilities: { steer: false },
    start: fail,
    openSession: fail,
    send: fail,
    abort: async () => {},
    isRunning: () => false,
    setSystemSections: () => {},
    setTools: async () => {},
    describe: () => ({}),
    listSessions: async () => [],
    listModels: async () => [],
    setModel: fail,
    reloadModels: fail,
    dispose: () => {},
  };
};
