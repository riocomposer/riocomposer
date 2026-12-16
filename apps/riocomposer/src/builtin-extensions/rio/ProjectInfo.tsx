import { Problems } from "./Problems";
import type { ProjectView } from "./protocol";

const secs = (n: number) => `${Number(n.toFixed(2))}s`;

export type ProjectInfoProps = { project: ProjectView };

/** What the Inspector shows when no clip is selected: the project itself. */
export const ProjectInfo = ({ project }: ProjectInfoProps) => {
  const { file } = project;
  return (
    <div className="flex h-full flex-col gap-4 overflow-y-auto p-3 text-sm">
      <header>
        <h2 className="font-medium">{file?.name ?? project.name}</h2>
        {file && (
          <p className="text-muted-foreground text-xs">
            {file.width}×{file.height} · {file.fps} fps ·{" "}
            {secs(project.duration)}
          </p>
        )}
        <p className="mt-1 text-muted-foreground text-xs">
          Click a clip on the timeline to edit it.
        </p>
      </header>
      {project.scriptMarkers.length > 0 && (
        <section>
          <h3 className="mb-1 text-muted-foreground text-xs uppercase">
            Narration markers
          </h3>
          <ul className="selectable space-y-0.5 text-xs">
            {project.scriptMarkers.map((m) => (
              <li key={m.id}>
                <span className="font-mono">{m.id}</span> on “{m.word}” —{" "}
                {m.time === undefined ? "not voiced yet" : secs(m.time)}
              </li>
            ))}
          </ul>
        </section>
      )}
      <section>
        <h3 className="mb-1 text-muted-foreground text-xs uppercase">
          Problems
        </h3>
        <Problems diagnostics={project.diagnostics} />
      </section>
    </div>
  );
};
