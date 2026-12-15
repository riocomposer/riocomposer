import type { ViewToolbarItem } from "@riocomposer/sdk";
import { Button, type IconComponent, showToast } from "@riocomposer/ui";
import { PanelRight, Plus } from "lucide-react";
import { useState } from "react";
import { iconByName } from "../viewIcons";
import {
  useAgentPanel,
  useLayout,
  useViews,
  useWorkbench,
} from "../WorkbenchContext";

const dragRegion = { WebkitAppRegion: "drag" } as React.CSSProperties;
const noDrag = { WebkitAppRegion: "no-drag" } as React.CSSProperties;

const errorText = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

type ToolbarButtonProps = { item: ViewToolbarItem };

const ToolbarButton = ({ item }: ToolbarButtonProps) => {
  const { workbench } = useWorkbench();
  const [running, setRunning] = useState(false);
  const Icon: IconComponent | undefined =
    typeof item.icon === "string" ? iconByName(item.icon) : item.icon;
  return (
    <Button
      title={item.title}
      isLoading={running}
      disabled={!workbench.commands.has(item.command)}
      onClick={() => {
        setRunning(true);
        workbench.commands
          .execute(item.command, item.args)
          .catch((error) => showToast(errorText(error), "error"))
          .finally(() => setRunning(false));
      }}
    >
      {Icon && <Icon />} {item.title}
    </Button>
  );
};

/** The window's title bar: the active view's name, its own tools, and the agent panel toggle. */
export const TopBar = () => {
  const { workbench } = useWorkbench();
  const layout = useLayout();
  const views = useViews();
  const view = views.find((v) => v.id === layout.activeViewId);
  const panel = useAgentPanel();
  const isMac = workbench.appInfo.platform === "darwin";
  const Icon = view?.icon;

  return (
    // A fixed pixel height: it has to line up with macOS's traffic lights (main/index.ts).
    <header
      className="flex h-[38px] shrink-0 items-center gap-2 px-2"
      style={dragRegion}
    >
      {isMac && <div className="w-[72px] shrink-0" />}
      <div className="flex min-w-0 items-center gap-1.5 text-sm">
        {Icon && <Icon size={14} className="shrink-0 text-muted-foreground" />}
        <span className="truncate" title={view?.description}>
          {view?.title}
        </span>
      </div>
      <div className="ml-auto flex items-center gap-2" style={noDrag}>
        {view?.toolbar.map((item) => (
          <ToolbarButton key={`${item.command}:${item.title}`} item={item} />
        ))}
        {view && (
          <Button
            size="icon"
            title="Add a widget to this view"
            onClick={() =>
              workbench.commands
                .execute("layout.addWidget")
                .catch((error) => showToast(errorText(error), "error"))
            }
          >
            <Plus />
          </Button>
        )}
        {view && (
          <Button
            className={panel.open ? "bg-muted" : undefined}
            title="Show or hide the agent panel (⌘J)"
            onClick={() => workbench.agentPanel.toggle()}
          >
            <PanelRight /> Agent
          </Button>
        )}
      </div>
    </header>
  );
};
