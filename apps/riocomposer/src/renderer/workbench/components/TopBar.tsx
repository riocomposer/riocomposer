import type { PartId } from "@riocomposer/sdk";
import { Button, cn, showToast } from "@riocomposer/ui";
import { PanelBottom, PanelLeft, PanelRight, Plus } from "lucide-react";
import { isPartShown } from "../layout/layoutModel";
import { useLayout, useWorkbench } from "../WorkbenchContext";

const dragRegion = { WebkitAppRegion: "drag" } as React.CSSProperties;
const noDrag = { WebkitAppRegion: "no-drag" } as React.CSSProperties;

const TOGGLES: { part: PartId; title: string; icon: typeof PanelLeft }[] = [
  { part: "left", title: "Side bar (⌘B)", icon: PanelLeft },
  { part: "bottom", title: "Bottom panel (⌥⌘J)", icon: PanelBottom },
  { part: "right", title: "Agent and right side bar (⌘J)", icon: PanelRight },
];

/** The window's title bar: the app's name, adding a widget, and showing or hiding the side parts, like VS Code's layout controls. */
export const TopBar = () => {
  const { workbench } = useWorkbench();
  const layout = useLayout();
  const isMac = workbench.appInfo.platform === "darwin";
  return (
    // A fixed pixel height: it has to line up with macOS's traffic lights (main/index.ts).
    <header
      className="flex h-[38px] shrink-0 items-center gap-2 px-2"
      style={dragRegion}
    >
      {isMac && <div className="w-[72px] shrink-0" />}
      <span className="truncate text-muted-foreground text-sm">Rio</span>
      <div className="ml-auto flex items-center gap-1" style={noDrag}>
        <Button
          size="icon"
          title="Add a widget (⌘T)"
          onClick={() =>
            workbench.commands
              .execute("layout.addWidget")
              .catch((error) =>
                showToast(
                  error instanceof Error ? error.message : String(error),
                  "error",
                ),
              )
          }
        >
          <Plus />
        </Button>
        {TOGGLES.map(({ part, title, icon: Icon }) => (
          <Button
            key={part}
            size="icon"
            title={title}
            className={cn(isPartShown(layout, part) && "bg-muted")}
            onClick={() => workbench.layout.togglePart(part)}
          >
            <Icon />
          </Button>
        ))}
      </div>
    </header>
  );
};
