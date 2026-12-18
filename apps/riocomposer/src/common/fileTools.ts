import { z } from "zod";

const path = z.string().min(1).max(512);
const version = z
  .string()
  .describe("Version from read_file. Use new only for a new file.");
const content = z.string().max(256000);
export const write = z.object({ path, version, content });
export const edit = z.object({
  path,
  version,
  oldText: content.min(1),
  newText: content,
});
export const batch = z.object({
  changes: z
    .array(z.union([edit.strict(), write.strict()]))
    .min(1)
    .max(20),
});
export const read = z.object({
  path,
  offset: z.number().int().nonnegative().optional(),
});
export const list = z.object({ directory: path.optional() });
export const search = list.extend({ query: z.string().min(1) });
