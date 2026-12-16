import { describe, expect, it } from "vitest";
import { alignWords, parseScript, resolveScriptMarkers } from "./script";

const SCRIPT = `# Silicon

Most of the world's silicon comes from a few places, and one of them is Brazil{#brazil}.
[pause]
`;

const spoken = (text: string, gap = 0.5) =>
  text
    .split(" ")
    .map((w, i) => ({ text: w, start: i * gap, end: i * gap + 0.4 }));

describe("parseScript", () => {
  it("puts a marker on the word before it", () => {
    const script = parseScript(SCRIPT);
    const marker = script.markers[0];
    expect(marker?.id).toBe("brazil");
    expect(script.words[marker?.wordIndex ?? -1]?.text).toBe("Brazil");
  });

  it("does not count headings or stage directions as spoken", () => {
    const words = parseScript(SCRIPT).words.map((w) => w.text);
    expect(words[0]).toBe("Most");
    expect(words).not.toContain("Silicon");
    expect(words).not.toContain("pause");
    expect(words).toContain("world's");
  });

  it("refuses a marker id used twice", () => {
    const script = parseScript("Here{#a} and there{#a}.");
    expect(script.markers).toHaveLength(1);
    expect(script.diagnostics[0]?.severity).toBe("error");
  });
});

describe("alignWords", () => {
  it("matches around a word heard wrong", () => {
    expect(
      alignWords(
        ["one", "of", "them", "is", "brazil"],
        ["one", "of", "then", "is", "brazil"],
      ),
    ).toEqual([0, 1, 2, 3, 4]);
  });

  it("skips words that were added", () => {
    expect(alignWords(["a", "b", "c"], ["a", "x", "y", "b", "c"])).toEqual([
      0, 3, 4,
    ]);
  });
});

describe("resolveScriptMarkers", () => {
  const script = parseScript(SCRIPT);
  const narration =
    "Most of the world's silicon comes from a few places and one of them is Brazil";

  it("gives a marker its word's start", () => {
    const { times, diagnostics } = resolveScriptMarkers(
      script,
      spoken(narration),
    );
    expect(times.brazil).toBe(15 * 0.5);
    expect(diagnostics).toEqual([]);
  });

  it("follows the word when the line before it is rewritten", () => {
    const rewritten = parseScript(
      "Silicon is sand. Most of it comes from a few places, like Brazil{#brazil}.",
    );
    const { times } = resolveScriptMarkers(
      rewritten,
      spoken("Silicon is sand Most of it comes from a few places like Brazil"),
    );
    expect(times.brazil).toBe(12 * 0.5);
  });

  it("tolerates a transcription error two words before", () => {
    const { times } = resolveScriptMarkers(
      script,
      spoken(narration.replace("them", "then")),
    );
    expect(times.brazil).toBe(15 * 0.5);
  });

  it("reports a lost word and keeps the previous time, never 0", () => {
    const stale = spoken(
      "Most of the world's silicon comes from a few places and one of them is Chile also",
    );
    const tagged = parseScript(
      "Most of the world's silicon comes from a few places, and one of them is Brazil{#brazil}. Also.",
    );
    const { times, diagnostics } = resolveScriptMarkers(tagged, stale, {
      brazil: 6.1,
    });
    expect(times.brazil).toBe(6.1);
    expect(diagnostics[0]?.message).toContain("lost its word");
  });

  it("says when the script is not voiced yet", () => {
    const { times, diagnostics } = resolveScriptMarkers(script, undefined);
    expect(times).toEqual({});
    expect(diagnostics[0]?.severity).toBe("info");
  });
});
