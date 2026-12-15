import { Button, ButtonBar } from "@riocomposer/ui";
import { Plus, RotateCcw } from "lucide-react";
import { useWorkbench } from "../WorkbenchContext";

/** A view with no blocks: everything was closed, or its template is empty. */
export const EmptyDock = () => {
  const { workbench } = useWorkbench();
  return (
    <div className="flex h-full flex-col items-center justify-center gap-3 text-muted-foreground">
      <p className="text-sm">This view is empty.</p>
      <ButtonBar alignment="center">
        <Button onClick={() => workbench.commands.execute("layout.resetView")}>
          <RotateCcw /> Reset view
        </Button>
        <Button onClick={() => workbench.commands.execute("layout.addWidget")}>
          <Plus /> Add widget…
        </Button>
      </ButtonBar>
    </div>
  );
};
