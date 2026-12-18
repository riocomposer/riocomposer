import { createHash, randomUUID } from "node:crypto";
import {
  link,
  lstat,
  mkdir,
  readdir,
  readFile,
  rename,
  unlink,
  writeFile,
} from "node:fs/promises";
import { dirname, join } from "node:path";
import { createPatch } from "diff";
import type { z } from "zod";
import type { batch } from "../../common/fileTools";

type Change = { path: string; before: string | null; after: string | null };
type Plan = { changes: Change[]; undo: boolean };

function preview({ path, before, after }: Change) {
  const action =
    before === null ? "Create" : after === null ? "Delete" : "Edit";
  const warning = /\.(tsx?|jsx?|html|svg)$/i.test(path)
    ? " (executable content, may run in trusted workspaces)"
    : "";
  // Bound diff work on the Electron main thread. Show both full texts for large rewrites.
  const patch =
    createPatch(path, before ?? "", after ?? "", undefined, undefined, {
      timeout: 50,
    }) ??
    [
      `--- ${path}`,
      `+++ ${path}`,
      ...(before?.split("\n").map((line) => `-${line}`) ?? []),
      ...(after?.split("\n").map((line) => `+${line}`) ?? []),
    ].join("\n");
  return `${action} ${path}${warning}\n${patch}`;
}

const version = (root: string, path: string, value: string | null) =>
  value === null
    ? "new"
    : createHash("sha256")
        .update(JSON.stringify([root, path, value]))
        .digest("hex")
        .slice(0, 24);
const visible = (name: string) =>
  !name.startsWith(".") &&
  !["node_modules", "renders"].includes(name.toLowerCase()) &&
  !/[\\:\p{Cc}]/u.test(name);
const text = /\.(json|md|txt|ts|tsx|js|jsx|css|html|glsl|svg|srt|vtt)$/i;

export class WorkspaceFiles {
  private plans = new Map<string, Plan>();
  private history: Change[][] = [];
  constructor(private root: string) {}

  private async target(path: string) {
    if ((await lstat(this.root)).isSymbolicLink())
      throw Error("Open the real workspace folder to edit files.");
    if (!path) return this.root;
    const parts = path.split("/");
    let file = this.root;
    for (const [i, name] of parts.entries()) {
      if (
        !name ||
        !(
          visible(name) ||
          (i === 0 && name === ".rio" && parts[1] === "schemas")
        )
      )
        throw Error(
          "Use a relative workspace path without hidden or parent directories.",
        );
      file = join(file, name);
      const stat = await lstat(file).catch((error: NodeJS.ErrnoException) => {
        if (error.code !== "ENOENT") throw error;
        return undefined;
      });
      if (stat?.isSymbolicLink()) throw Error("Symlinks are not supported.");
    }
    return file;
  }

  private async contents(path: string) {
    const file = await this.target(path);
    if (!text.test(path))
      throw Error("Only workspace text files are supported.");
    try {
      const stat = await lstat(file);
      if (!stat.isFile() || stat.size > 256000 || stat.nlink !== 1)
        throw Error("Expected a regular text file up to 256 KB.");
      return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(
        await readFile(file),
      );
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw error;
    }
  }

  async read(path: string, offset = 0) {
    const value = await this.contents(path);
    if (value === null) throw Error("File not found.");
    const chunk = value.slice(offset, offset + 16000);
    return `Version ${version(this.root, path, value)} · ${value.length} characters · offset ${offset}${offset + chunk.length < value.length ? ` · next offset ${offset + chunk.length}` : ""}\n${chunk}`;
  }

  async list(directory = "", query?: string) {
    const lines: string[] = [];
    let remaining = 2000;
    const visit = async (dir: string): Promise<void> => {
      const folder = await this.target(dir);
      for (const entry of await readdir(folder, { withFileTypes: true })) {
        if (
          --remaining < 0 ||
          lines.length >= 200 ||
          dir.split("/").length > 16
        )
          return;
        if (!visible(entry.name) || entry.isSymbolicLink()) continue;
        const path = dir ? `${dir}/${entry.name}` : entry.name;
        if (entry.isDirectory()) await visit(path);
        else if (entry.isFile()) {
          if (!query) lines.push(path);
          else if (text.test(path)) {
            const data = await this.contents(path).catch(() => null);
            for (const [i, line] of (data?.split("\n") ?? []).entries()) {
              if (line.includes(query))
                lines.push(`${path}:${i + 1} ${line.slice(0, 240)}`);
              if (lines.length >= 200) break;
            }
          }
        }
      }
    };
    await visit(directory);
    if (remaining <= 0 || lines.length >= 200)
      lines.push("Results limited. Narrow the directory.");
    return lines.join("\n") || "No results.";
  }

  async prepare(input?: z.infer<typeof batch>) {
    const changes: Change[] = [];
    if (!input) {
      const last = this.history.at(-1);
      if (!last) throw Error("No file batch to undo.");
      return this.stage({ changes: last, undo: true });
    }
    const seen = new Set<string>();
    for (const item of input.changes) {
      const { path } = item;
      const key = path.normalize().toLowerCase();
      if (seen.has(key) || path.startsWith("."))
        throw Error("Use one change per file. Schemas are read-only.");
      seen.add(key);
      const before = await this.contents(path);
      if (item.version !== version(this.root, path, before))
        throw Error(`Conflict in ${path}. Read the file again.`);
      let after: string;
      if ("oldText" in item) {
        if (
          before === null ||
          before.indexOf(item.oldText) < 0 ||
          before.indexOf(item.oldText) !== before.lastIndexOf(item.oldText)
        )
          throw Error("oldText must match exactly once.");
        after = before.replace(item.oldText, () => item.newText);
      } else after = item.content;
      if (Buffer.byteLength(after) > 256000)
        throw Error("File exceeds 256 KB.");
      if (path.toLowerCase().endsWith(".json")) JSON.parse(after);
      if (before !== after) changes.push({ path, before, after });
    }
    if (!changes.length) throw Error("No changes.");
    return this.stage({ changes, undo: false });
  }

  private stage(plan: Plan) {
    const first = this.plans.keys().next().value;
    if (first && this.plans.size >= 8) this.plans.delete(first);
    const id = randomUUID();
    this.plans.set(id, plan);
    return id;
  }

  private get(id: string) {
    const plan = this.plans.get(id);
    if (!plan) throw Error("Expired file proposal. Prepare it again.");
    return plan;
  }
  describe(id: string) {
    const { changes, undo } = this.get(id);
    return [
      `${undo ? "Undo" : "Apply"} changes to ${changes.length} file${changes.length === 1 ? "" : "s"} in ${this.root}`,
      ...changes.map(preview),
    ].join("\n");
  }

  private async replace({ path, before, after }: Change) {
    const file = await this.target(path);
    await mkdir(dirname(file), { recursive: true });
    const temp = join(dirname(file), `.${randomUUID()}`);
    try {
      if (after !== null)
        await writeFile(temp, after, {
          flag: "wx",
          mode: before === null ? 0o644 : (await lstat(file)).mode & 0o777,
        });
      if ((await this.contents(path)) !== before)
        throw Error(`Conflict in ${path}. Read it again.`);
      if (after === null) await unlink(file);
      else if (before === null) await link(temp, file);
      else await rename(temp, file);
    } finally {
      await unlink(temp).catch(() => {});
    }
  }

  async apply(id: string) {
    const plan = this.get(id);
    const diff = this.describe(id);
    this.plans.delete(id);
    if (plan.undo && plan.changes !== this.history.at(-1))
      throw Error("Undo history changed.");
    const inverse: Change[] = [];
    try {
      for (const change of plan.changes) {
        await this.replace(change);
        inverse.unshift({
          path: change.path,
          before: change.after,
          after: change.before,
        });
      }
    } catch (error) {
      const failed = [];
      for (const change of inverse)
        try {
          await this.replace(change);
        } catch {
          failed.push(change.path);
        }
      if (failed.length)
        throw Error(
          `Rollback incomplete. Inspect ${failed.join(", ")}. ${error}`,
        );
      throw error;
    }
    if (plan.undo) this.history.pop();
    else {
      this.history.push(inverse);
      if (this.history.length > 20) this.history.shift();
    }
    return diff;
  }
}
