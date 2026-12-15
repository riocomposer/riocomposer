import type { PromptInfo, WidgetProps } from "@riocomposer/sdk";
import { cn, ListSkeleton, Markdown } from "@riocomposer/ui";
import { useEffect, useMemo, useState } from "react";

const AREA_ORDER = [
  "Agent",
  "Views",
  "Chat",
  "Decisions",
  "Analysis",
  "Development",
  "Your instructions",
  "Fragments",
];

const PLACEMENT_TITLES: Record<PromptInfo["placement"], string> = {
  system: "system prompt",
  message: "before your message",
  task: "task for Claude Code",
  fragment: "building block",
};

const Tag = ({ children }: { children: string }) => (
  <span className="inline-flex h-6 select-none items-center rounded bg-muted px-2 text-muted-foreground text-xs">
    {children}
  </span>
);

const SOURCE_TITLES: Record<PromptInfo["source"], string> = {
  builtin: "built in",
  settings: "from settings.json",
  extension: "from an extension",
};

/** Every prompt that exists, read-only: what the agents and models are told, and where each is used. */
export const PromptsWidget = ({ ctx }: WidgetProps) => {
  const [prompts, setPrompts] = useState<PromptInfo[] | undefined>();
  const [selected, setSelected] = useState<string | undefined>();
  const [error, setError] = useState<string | undefined>();

  useEffect(() => {
    const load = () =>
      ctx.prompts.list().then(setPrompts, (e) => setError(String(e)));
    void load();
    const subscription = ctx.prompts.onDidChange(() => void load());
    return () => subscription.dispose();
  }, [ctx]);

  const groups = useMemo(() => {
    const byArea = new Map<string, PromptInfo[]>();
    for (const prompt of prompts ?? []) {
      byArea.set(prompt.area, [...(byArea.get(prompt.area) ?? []), prompt]);
    }
    return [...byArea.entries()].sort(
      ([a], [b]) =>
        (AREA_ORDER.indexOf(a) + 1 || 99) - (AREA_ORDER.indexOf(b) + 1 || 99),
    );
  }, [prompts]);

  const current =
    prompts?.find((p) => p.id === selected) ?? prompts?.[0] ?? undefined;

  if (error) return <div className="p-4 text-destructive text-sm">{error}</div>;
  if (!prompts) return <ListSkeleton rows={6} />;

  return (
    <div className="flex h-full min-h-0">
      <nav className="selectable w-72 shrink-0 overflow-y-auto border-r py-2">
        {groups.map(([area, items]) => (
          <section key={area} className="mb-3">
            <h3 className="px-3 py-1 text-muted-foreground text-xs uppercase">
              {area} ({items.length})
            </h3>
            <ul>
              {items.map((prompt) => (
                <li key={prompt.id}>
                  <button
                    type="button"
                    className={cn(
                      "flex w-full cursor-pointer flex-col px-3 py-1.5 text-left text-sm hover:bg-muted",
                      current?.id === prompt.id && "bg-muted",
                    )}
                    onClick={() => setSelected(prompt.id)}
                  >
                    <span className="truncate">{prompt.title}</span>
                    <span className="truncate font-mono text-muted-foreground text-xs">
                      {prompt.id}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </nav>
      <div className="selectable min-w-0 flex-1 overflow-y-auto px-6 py-4">
        {current ? (
          <div className="mx-auto flex max-w-3xl flex-col gap-4">
            <div>
              <h2 className="font-semibold text-lg">{current.title}</h2>
              <div className="font-mono text-muted-foreground text-xs">
                {current.id}
              </div>
            </div>
            <p className="text-sm">{current.description}</p>
            <div className="flex flex-wrap gap-1.5">
              <Tag>
                {current.runtime === "pi" ? "in-app agent (pi)" : "Claude Code"}
              </Tag>
              <Tag>{PLACEMENT_TITLES[current.placement]}</Tag>
              <Tag>{SOURCE_TITLES[current.source]}</Tag>
              {current.owner && <Tag>{current.owner}</Tag>}
            </div>
            {current.variables.length > 0 && (
              <section>
                <h3 className="mb-1 text-muted-foreground text-xs uppercase">
                  Filled in with
                </h3>
                <ul className="flex flex-col gap-1 text-sm">
                  {current.variables.map((variable) => (
                    <li key={variable.name}>
                      <code className="rounded bg-muted px-1 text-xs">{`{{${variable.name}}}`}</code>{" "}
                      <span className="text-muted-foreground">
                        {variable.description}
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            <section>
              <h3 className="mb-1 text-muted-foreground text-xs uppercase">
                The prompt
              </h3>
              <div className="rounded-md border bg-muted/30 px-4 py-3 text-sm">
                <Markdown text={current.template} />
              </div>
            </section>
          </div>
        ) : (
          <div className="text-muted-foreground text-sm">No prompts.</div>
        )}
      </div>
    </div>
  );
};
