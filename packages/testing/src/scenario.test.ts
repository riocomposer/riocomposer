import { describe, expect, it } from "vitest";
import { readPath } from "./scenario";

describe("readPath", () => {
  const timeline = {
    tracks: [
      { id: "bg", clips: [{ id: "sky", start: 0 }] },
      { id: "html", clips: [{ id: "title", start: 1.5 }] },
    ],
  };

  it("reads keys and indexes", () => {
    expect(readPath(timeline, "tracks.1.clips.0.start")).toBe(1.5);
  });

  it("finds an object by id anywhere below", () => {
    expect(readPath(timeline, "[id=title].start")).toBe(1.5);
    expect(readPath(timeline, "tracks.[id=sky]")).toEqual({
      id: "sky",
      start: 0,
    });
  });

  it("is undefined for what is not there", () => {
    expect(readPath(timeline, "tracks.5.clips")).toBeUndefined();
    expect(readPath(timeline, "[id=nope].start")).toBeUndefined();
  });
});
