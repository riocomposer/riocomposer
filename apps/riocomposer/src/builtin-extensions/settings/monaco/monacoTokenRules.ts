/** The theme colours the editor's syntax highlighting uses, as hex. */
export type SyntaxPalette = {
  foreground: string;
  mutedForeground: string;
  /** Strings and values. */
  info: string;
  /** Numbers and constants. */
  success: string;
  /** Keys, types and attribute names. */
  warning: string;
  /** Keywords and tags. */
  highlight: string;
  /** Escapes, regular expressions and annotations. */
  destructive: string;
};

type Rule = { token: string; foreground?: string; fontStyle?: string };

const bare = (hex: string) => hex.slice(1, 7);

/**
 * Syntax colours come from the status colours, which every theme tunes for
 * readable small text, never from the chart colours, which are tuned for
 * chart fills and read poorly as text.
 */
export const buildTokenRules = (p: SyntaxPalette): Rule[] => [
  { token: "", foreground: bare(p.foreground) },
  {
    token: "comment",
    foreground: bare(p.mutedForeground),
    fontStyle: "italic",
  },
  { token: "keyword", foreground: bare(p.highlight) },
  { token: "keyword.flow", foreground: bare(p.highlight) },
  { token: "storage", foreground: bare(p.highlight) },
  { token: "operator", foreground: bare(p.foreground) },
  { token: "delimiter", foreground: bare(p.mutedForeground) },
  { token: "string", foreground: bare(p.info) },
  { token: "string.escape", foreground: bare(p.destructive) },
  { token: "regexp", foreground: bare(p.destructive) },
  { token: "number", foreground: bare(p.success) },
  { token: "constant", foreground: bare(p.success) },
  { token: "type", foreground: bare(p.warning) },
  { token: "type.identifier", foreground: bare(p.warning) },
  { token: "identifier", foreground: bare(p.foreground) },
  { token: "variable", foreground: bare(p.foreground) },
  { token: "variable.predefined", foreground: bare(p.destructive) },
  { token: "predefined", foreground: bare(p.destructive) },
  { token: "annotation", foreground: bare(p.destructive) },
  { token: "tag", foreground: bare(p.highlight) },
  { token: "metatag", foreground: bare(p.destructive) },
  { token: "attribute.name", foreground: bare(p.warning) },
  { token: "attribute.value", foreground: bare(p.info) },
  { token: "key", foreground: bare(p.warning) },
  { token: "string.key.json", foreground: bare(p.warning) },
  { token: "string.value.json", foreground: bare(p.info) },
  { token: "keyword.json", foreground: bare(p.success) },
  { token: "emphasis", fontStyle: "italic" },
  { token: "strong", fontStyle: "bold" },
  { token: "keyword.md", foreground: bare(p.highlight), fontStyle: "bold" },
  { token: "invalid", foreground: bare(p.destructive) },
];
