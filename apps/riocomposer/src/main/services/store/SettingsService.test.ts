import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { SettingsService } from "./SettingsService";

const home = () => mkdtempSync(join(tmpdir(), "riocomposer-settings-"));
const read = (path: string) => JSON.parse(readFileSync(path, "utf8"));

describe("SettingsService", () => {
  it("writes the defaults on first start, so there is a file to edit", async () => {
    const path = join(home(), "settings.json");
    await new SettingsService(path).load();
    expect(read(path)).toEqual({
      theme: "dark",
      timelineNamesWidth: 160,
      keybindings: [],
      views: {},
      agent: {},
    });
  });

  it("fills in what a partial file leaves out, without writing to it", async () => {
    const path = join(home(), "settings.json");
    writeFileSync(path, JSON.stringify({ theme: "light" }));
    const settings = await new SettingsService(path).load();

    expect(settings.theme).toBe("light");
    expect(settings.keybindings).toEqual([]);
    expect(settings.agent).toEqual({});
    expect(read(path)).toEqual({ theme: "light" });
  });

  it("drops keys that no longer mean anything", async () => {
    const path = join(home(), "settings.json");
    writeFileSync(
      path,
      JSON.stringify({
        disabledExtensions: ["x"],
        views: { custom: [], overrides: { a: { title: "A", layout: {} } } },
      }),
    );
    const settings = await new SettingsService(path).load();

    expect(settings).not.toHaveProperty("disabledExtensions");
    expect(settings.views).toEqual({ overrides: { a: { title: "A" } } });
  });

  it("never overwrites a file it cannot read, and keeps a copy before the first save", async () => {
    const dir = home();
    const path = join(dir, "settings.json");
    writeFileSync(path, '{ "theme": "light" ');
    const service = new SettingsService(path);
    await service.load();

    expect(readFileSync(path, "utf8")).toContain('"light"');
    expect(readdirSync(dir).filter((f) => f.includes("invalid"))).toEqual([]);

    await service.update({ theme: "dracula" });
    const copies = readdirSync(dir).filter((f) => f.includes("invalid"));
    expect(copies).toHaveLength(1);
    expect(readFileSync(join(dir, copies[0] ?? ""), "utf8")).toContain(
      '"light"',
    );
    expect(existsSync(path)).toBe(true);
    expect(read(path).theme).toBe("dracula");
  });
});

it("keeps explicit values separate from inherited defaults on disk", async () => {
  const path = join(home(), "settings.json");
  writeFileSync(path, JSON.stringify({ theme: "light" }));
  const service = new SettingsService(path);
  await service.load();
  await service.update({ timelineNamesWidth: 230 });
  expect(read(path)).toEqual({ theme: "light", timelineNamesWidth: 230 });
  await service.update({ timelineNamesWidth: undefined });
  expect(service.get().timelineNamesWidth).toBe(160);
  expect(read(path)).toEqual({ theme: "light" });
  await expect(service.update({ timelineNamesWidth: 700 })).rejects.toThrow();
  expect(read(path)).toEqual({ theme: "light" });
});
