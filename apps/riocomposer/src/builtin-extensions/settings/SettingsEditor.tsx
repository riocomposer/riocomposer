import type { UiContext } from "@riocomposer/sdk";
import { ActivityIndicator, Button, readCssPixels } from "@riocomposer/ui";
import { Save } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { defaults, settingsJsonSchema } from "../../common/settings";
import { jsonDefaults, monaco } from "./monaco/monaco";
import {
  applyRiocomposerMonacoTheme,
  installRiocomposerMonacoTheme,
  RIOCOMPOSER_MONACO_THEME,
} from "./monaco/monacoTheme";
import { buildSettingsSchema } from "./settingsSchema";

const SCHEMA_URI = "riocomposer://schemas/settings.json";
const MODEL_URI = monaco.Uri.parse("riocomposer-settings:/settings.json");

/** What a new settings.json starts with. */
const starter = (theme: string) =>
  `${JSON.stringify({ ...defaults, theme }, null, 2)}\n`;

type Status = {
  dirty: boolean;
  saving: boolean;
  /** settings.json changed on disk while there were unsaved edits. */
  conflict: boolean;
  errors: number;
  warnings: number;
};

/** Keeps the editor's schema in step with what is installed (themes, commands, views, models). */
const useSettingsSchema = (ctx: UiContext) => {
  useEffect(() => {
    let cancelled = false;
    const update = async () => {
      const models = await ctx.agent.listModels().catch(() => []);
      if (cancelled) return;
      jsonDefaults.setDiagnosticsOptions({
        validate: true,
        allowComments: false,
        enableSchemaRequest: false,
        schemas: [
          {
            uri: "riocomposer://schemas/workspace-settings.json",
            fileMatch: [
              "*/.riocomposer/settings.json",
              "*/.riocomposer/settings.local.json",
            ],
            schema: settingsJsonSchema("workspace"),
          },
          {
            uri: SCHEMA_URI,
            fileMatch: [MODEL_URI.toString()],
            schema: buildSettingsSchema({
              themes: ctx.themes.getAll(),
              commands: ctx.commands.getAll().map((c) => ({
                id: c.id,
                title: c.category ? `${c.category}: ${c.title}` : c.title,
                description: c.description,
              })),
              views: ctx.widgets.getAll().map((w) => ({
                id: w.id,
                title: w.title,
                description: w.description,
              })),
              models,
            }),
          },
        ],
      });
    };
    void update();
    const subscriptions = [ctx.themes.onDidChange(() => void update())];
    return () => {
      cancelled = true;
      for (const s of subscriptions) s.dispose();
    };
  }, [ctx]);
};

/**
 * `~/.riocomposer/settings.json` in Monaco, validated and autocompleted against
 * the settings schema. ⌘S saves; Riocomposer applies the file as soon as it
 * changes on disk.
 */
const SettingsEditor = ({ ctx }: { ctx: UiContext }) => {
  const path = `${ctx.paths.riocomposerHome}/settings.json`;
  const containerRef = useRef<HTMLDivElement>(null);
  const editorRef = useRef<monaco.editor.IStandaloneCodeEditor>(null);
  const savedTextRef = useRef("");
  const savedVersionRef = useRef(0);
  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState<Status>({
    dirty: false,
    saving: false,
    conflict: false,
    errors: 0,
    warnings: 0,
  });

  useSettingsSchema(ctx);

  const setText = useCallback((text: string) => {
    const model = editorRef.current?.getModel();
    if (!model) return;
    model.pushEditOperations(
      [],
      [{ range: model.getFullModelRange(), text }],
      () => null,
    );
    savedTextRef.current = text;
    savedVersionRef.current = model.getAlternativeVersionId();
    setStatus((s) => ({ ...s, dirty: false, conflict: false }));
  }, []);

  const readFromDisk = useCallback(async () => {
    try {
      return await ctx.fs.readText(path);
    } catch {
      return undefined;
    }
  }, [ctx, path]);

  const save = useCallback(async () => {
    const model = editorRef.current?.getModel();
    if (!model) return;
    const text = model.getValue();
    try {
      JSON.parse(text);
    } catch (error) {
      ctx.notify(
        `settings.json is not valid JSON, so it was not saved: ${error instanceof Error ? error.message : error}`,
        "error",
      );
      return;
    }
    setStatus((s) => ({ ...s, saving: true }));
    try {
      await ctx.fs.writeText(path, text);
      savedTextRef.current = text;
      savedVersionRef.current = model.getAlternativeVersionId();
      setStatus((s) => ({
        ...s,
        saving: false,
        dirty: false,
        conflict: false,
      }));
    } catch (error) {
      setStatus((s) => ({ ...s, saving: false }));
      ctx.notify(
        `Could not save settings.json: ${error instanceof Error ? error.message : error}`,
        "error",
      );
    }
  }, [ctx, path]);
  const saveRef = useRef(save);
  saveRef.current = save;

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    installRiocomposerMonacoTheme();
    const model =
      monaco.editor.getModel(MODEL_URI) ??
      monaco.editor.createModel("", "json", MODEL_URI);
    const editor = monaco.editor.create(container, {
      model,
      theme: RIOCOMPOSER_MONACO_THEME,
      automaticLayout: true,
      fontFamily:
        'ui-monospace, "SF Mono", SFMono-Regular, Menlo, Monaco, Consolas, monospace',
      fontSize: readCssPixels("--code-font-size", 12),
      lineHeight: readCssPixels("--code-line-height", 18),
      minimap: { enabled: false },
      scrollBeyondLastLine: false,
      renderLineHighlight: "line",
      padding: { top: 8, bottom: 8 },
      tabSize: 2,
      quickSuggestions: { strings: true, other: true, comments: false },
      fixedOverflowWidgets: true,
      scrollbar: { verticalScrollbarSize: 10, horizontalScrollbarSize: 10 },
    });
    editorRef.current = editor;
    editor.addAction({
      id: "riocomposer.settings.save",
      label: "Save Settings",
      keybindings: [monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS],
      run: () => void saveRef.current(),
    });

    const countMarkers = () => {
      const markers = monaco.editor.getModelMarkers({ resource: MODEL_URI });
      setStatus((s) => ({
        ...s,
        errors: markers.filter(
          (m) => m.severity === monaco.MarkerSeverity.Error,
        ).length,
        warnings: markers.filter(
          (m) => m.severity === monaco.MarkerSeverity.Warning,
        ).length,
      }));
    };
    const disposables = [
      editor.onDidChangeModelContent(() => {
        const dirty =
          model.getAlternativeVersionId() !== savedVersionRef.current;
        setStatus((s) => (s.dirty === dirty ? s : { ...s, dirty }));
      }),
      monaco.editor.onDidChangeMarkers((uris) => {
        if (uris.some((uri) => uri.toString() === MODEL_URI.toString())) {
          countMarkers();
        }
      }),
    ];
    const themeListener = ctx.themes.onDidChange(() =>
      requestAnimationFrame(applyRiocomposerMonacoTheme),
    );

    void (async () => {
      const text = (await readFromDisk()) ?? starter(ctx.themes.active().id);
      setText(text);
      setLoading(false);
    })();

    return () => {
      themeListener.dispose();
      for (const d of disposables) d.dispose();
      editor.dispose();
      model.dispose();
      editorRef.current = null;
    };
  }, [ctx, readFromDisk, setText]);

  // Follow edits made elsewhere (by hand in another editor, or by the agent).
  // Watch the folder, not the file: atomic writes replace the file, and it may not exist yet.
  useEffect(() => {
    const watch = ctx.fs.watch(ctx.paths.riocomposerHome, async (change) => {
      if (change.path !== path) return;
      const text = await readFromDisk();
      const model = editorRef.current?.getModel();
      if (text === undefined || !model || text === savedTextRef.current) return;
      if (model.getAlternativeVersionId() !== savedVersionRef.current) {
        setStatus((s) => ({ ...s, conflict: true }));
        return;
      }
      setText(text);
    });
    return () => watch.dispose();
  }, [ctx, path, readFromDisk, setText]);

  const reload = async () => {
    const text = await readFromDisk();
    if (text !== undefined) setText(text);
  };

  return (
    <div className="flex h-full flex-col">
      {status.conflict && (
        <div className="flex shrink-0 items-center gap-2 border-b bg-warning/10 px-3 py-1.5 text-xs">
          <span className="flex-1">
            settings.json changed on disk and you have unsaved changes.
          </span>
          <Button onClick={() => void reload()}>Reload</Button>
          <Button onClick={() => setStatus((s) => ({ ...s, conflict: false }))}>
            Keep mine
          </Button>
        </div>
      )}
      <div className="relative min-h-0 flex-1">
        <div ref={containerRef} className="absolute inset-0" />
        {loading && (
          <div className="absolute inset-0 flex items-center justify-center bg-card">
            <ActivityIndicator />
          </div>
        )}
      </div>
      <div className="flex h-6 shrink-0 items-center gap-3 border-t px-3 text-muted-foreground text-xs">
        <span className="selectable truncate font-mono">{path}</span>
        <div className="flex-1" />
        {(status.errors > 0 || status.warnings > 0) && (
          <span className={status.errors > 0 ? "text-destructive" : ""}>
            {status.errors} errors · {status.warnings} warnings
          </span>
        )}
        {status.dirty ? (
          <button
            type="button"
            className="flex cursor-pointer items-center gap-1 text-warning hover:text-foreground"
            onClick={() => void save()}
            title="Save (⌘S)"
          >
            <Save size={12} />
            {status.saving ? "saving…" : "unsaved · ⌘S"}
          </button>
        ) : (
          <span>saved</span>
        )}
      </div>
    </div>
  );
};

export default SettingsEditor;
