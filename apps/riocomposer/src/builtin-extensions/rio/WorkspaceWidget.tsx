import type { WidgetProps } from "@riocomposer/sdk";
import { Button, ButtonBar, Callout, cn, ListSkeleton } from "@riocomposer/ui";
import { Problems } from "./Problems";
import { useRio } from "./useRio";

/** The open workspace: its projects (pick one to work on), whether its code may run, and its problems. */
export const WorkspaceWidget = ({ ctx }: WidgetProps) => {
  const { state, error, run } = useRio(ctx);
  if (error) return <div className="p-4 text-destructive text-sm">{error}</div>;
  if (!state) return <ListSkeleton rows={4} />;

  if (!state.root) {
    return (
      <div className="flex h-full flex-col items-start gap-3 p-4 text-sm">
        <p>
          A Rio workspace is a folder of projects that share modules, assets and
          skills.
        </p>
        <ButtonBar alignment="left">
          <Button onClick={() => run("rio.openWorkspace")}>
            Open Workspace…
          </Button>
          <Button onClick={() => run("rio.newWorkspace")}>
            New Workspace…
          </Button>
        </ButtonBar>
        {state.recent.length > 0 && (
          <section className="w-full">
            <h3 className="mb-1 text-muted-foreground text-xs uppercase">
              Recent
            </h3>
            <ul>
              {state.recent.map((path) => (
                <li key={path}>
                  <button
                    type="button"
                    className="w-full cursor-pointer truncate rounded px-2 py-1 text-left hover:bg-muted"
                    onClick={() => run("rio.openWorkspace", { path })}
                  >
                    {path}
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col gap-3 overflow-y-auto p-3 text-sm">
      <header>
        <h2 className="font-medium">{state.name ?? "Workspace"}</h2>
        <p className="selectable truncate text-muted-foreground text-xs">
          {state.root}
        </p>
      </header>
      {!state.trusted && (
        <Callout>
          <div className="flex flex-col gap-2">
            <span>
              This workspace's own modules have not run, so clips using them are
              not checked. Trust it if you know where its code comes from.
            </span>
            <ButtonBar alignment="left">
              <Button onClick={() => run("rio.trustWorkspace")}>
                Trust Workspace
              </Button>
            </ButtonBar>
          </div>
        </Callout>
      )}
      <section>
        <h3 className="mb-1 text-muted-foreground text-xs uppercase">
          Projects
        </h3>
        {state.projects.length === 0 && (
          <p className="text-muted-foreground text-xs">No projects yet.</p>
        )}
        <ul>
          {state.projects.map((p) => (
            <li key={p.name}>
              <button
                type="button"
                className={cn(
                  "flex w-full cursor-pointer items-center justify-between rounded px-2 py-1 text-left hover:bg-muted",
                  p.name === state.selected && "bg-muted",
                )}
                onClick={() => run("rio.selectProject", { name: p.name })}
              >
                <span>{p.name}</span>
                <span
                  className={cn(
                    "text-xs",
                    p.errors
                      ? "text-destructive"
                      : p.warnings
                        ? "text-warning"
                        : "text-muted-foreground",
                  )}
                >
                  {p.errors
                    ? `${p.errors} error${p.errors > 1 ? "s" : ""}`
                    : p.warnings
                      ? `${p.warnings} warning${p.warnings > 1 ? "s" : ""}`
                      : "ok"}
                </span>
              </button>
            </li>
          ))}
        </ul>
      </section>
      {state.diagnostics.length > 0 && (
        <Problems diagnostics={state.diagnostics} />
      )}
      <ButtonBar alignment="left">
        <Button onClick={() => run("rio.newProject")}>New Project…</Button>
        <Button onClick={() => run("rio.openWorkspace")}>Open Another…</Button>
      </ButtonBar>
    </div>
  );
};
