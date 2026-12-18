import type { AgentClient, PreviewFile, UiFileSystem } from "@riocomposer/sdk";
import { toFileUrl } from "../../common/fileUrl";
import type { HostConnection } from "../../common/host-contract";

const SNIFF_BYTES = 8192;

const looksBinary = (bytes: Uint8Array): boolean => {
  if (bytes.includes(0)) return true;
  try {
    new TextDecoder("utf-8", { fatal: true }).decode(bytes, { stream: true });
    return false;
  } catch {
    return true;
  }
};

const sniff = async (url: string): Promise<boolean> => {
  const response = await fetch(url, {
    headers: { Range: `bytes=0-${SNIFF_BYTES - 1}` },
  });
  return looksBinary(new Uint8Array(await response.arrayBuffer()));
};

export const createFileSystemClient = (
  connection: HostConnection,
  homeDir: string,
): UiFileSystem => ({
  homeDir,
  resourceUrl: (path, version) => toFileUrl(path, version),
  thumbnail: (path, size = 512) =>
    connection.invoke("fs.thumbnail", path, size),
  describe: async (path): Promise<PreviewFile | undefined> => {
    const stat = await connection.invoke("fs.stat", path);
    if (!stat || stat.type !== "file") return undefined;
    const name = path.split(/[\\/]/).pop() ?? path;
    const dot = name.lastIndexOf(".");
    const url = toFileUrl(path, stat.mtimeMs);
    return {
      path,
      name,
      extension: dot > 0 ? name.slice(dot + 1).toLowerCase() : "",
      size: stat.size,
      mtimeMs: stat.mtimeMs,
      url,
      isBinary: stat.size > 0 && (await sniff(url)),
    };
  },
  readText: (path) => connection.invoke("fs.readText", path),
  writeText: (path, content) =>
    connection.invoke("fs.writeText", path, content),
  stat: (path) => connection.invoke("fs.stat", path),
  readDirectory: (path) => connection.invoke("fs.readDirectory", path),
  mkdir: (path) => connection.invoke("fs.mkdir", path),
  delete: (path, options) =>
    connection.invoke("fs.delete", path, options?.recursive ?? false),
  rename: (from, to) => connection.invoke("fs.rename", from, to),
  watch: (path, listener, options) => {
    let disposed = false;
    let watchId: string | undefined;
    const unsubscribe = connection.on("fs.change", (event) => {
      if (event.watchId === watchId) listener(event.change);
    });
    void connection
      .invoke("fs.watch", path, options?.recursive ?? false)
      .then((id) => {
        watchId = id;
        if (disposed) void connection.invoke("fs.unwatch", id);
      });
    return {
      dispose: () => {
        disposed = true;
        unsubscribe();
        if (watchId) void connection.invoke("fs.unwatch", watchId);
      },
    };
  },
});

export const createAgentClient = (connection: HostConnection): AgentClient => ({
  listModels: () => connection.invoke("agent.listModels"),
  listBackends: () => connection.invoke("agent.backends"),
  selectBackend: (id) => connection.invoke("agent.selectBackend", id),
  chat: (chatId) => ({
    getState: () => connection.invoke("agent.getState", chatId),
    getMessages: () => connection.invoke("agent.getMessages", chatId),
    prompt: (text, images) =>
      connection.invoke("agent.prompt", chatId, text, images),
    steer: (text, images) =>
      connection.invoke("agent.steer", chatId, text, images),
    abort: () => connection.invoke("agent.abort", chatId),
    newSession: () => connection.invoke("agent.newSession", chatId),
    listSessions: () => connection.invoke("agent.listSessions"),
    switchSession: (path) =>
      connection.invoke("agent.switchSession", chatId, path),
    listModels: () => connection.invoke("agent.listModels"),
    setModel: (provider, id) =>
      connection.invoke("agent.setModel", chatId, provider, id),
    connect: () => connection.invoke("agent.connect", chatId),
    onEvent: (listener) => {
      const off = connection.on("agent.event", (payload) => {
        if (payload.chatId === chatId) listener(payload.event);
      });
      return { dispose: off };
    },
  }),
});
