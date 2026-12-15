import type { ViewInfo } from "@riocomposer/sdk";
import { cn } from "@riocomposer/ui";
import { LayoutDashboard } from "lucide-react";
import { Fragment } from "react";
import { useLayout, useViews, useWorkbench } from "../WorkbenchContext";

/** The left bar: one icon per visible view. Views are configured in settings.json. */
export const Launcher = () => {
  const { workbench } = useWorkbench();
  const layout = useLayout();
  const views = useViews().filter((view) => !view.hidden);
  const top = views.filter((view) => view.position === "top");
  const bottom = views.filter((view) => view.position === "bottom");

  const button = (view: ViewInfo) => (
    <Fragment key={view.id}>
      <ViewButton
        view={view}
        active={view.id === layout.activeViewId}
        onClick={() => workbench.layout.showView(view.id)}
      />
      {view.separatorAfter && <div className="my-1 h-px w-6 bg-border" />}
    </Fragment>
  );

  return (
    <nav className="flex w-12 shrink-0 flex-col items-center gap-1 overflow-y-auto pb-2">
      {top.map(button)}
      <div className="flex-1" />
      {bottom.map(button)}
    </nav>
  );
};

const ViewButton = ({
  view,
  active,
  onClick,
}: {
  view: ViewInfo;
  active: boolean;
  onClick: () => void;
}) => {
  const Icon = view.icon ?? LayoutDashboard;
  return (
    <button
      type="button"
      title={
        view.description ? `${view.title} — ${view.description}` : view.title
      }
      aria-label={view.title}
      aria-current={active ? "page" : undefined}
      onClick={onClick}
      className={cn(
        "flex size-10 shrink-0 cursor-pointer items-center justify-center rounded-md",
        active
          ? "bg-secondary text-secondary-foreground"
          : "text-muted-foreground hover:bg-muted hover:text-foreground",
      )}
    >
      <Icon size={20} />
    </button>
  );
};
