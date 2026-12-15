import { defineUiExtension, type WidgetProps } from "@riocomposer/sdk";
import { FormSkeleton } from "@riocomposer/ui";
import { Settings } from "lucide-react";
import { lazy, Suspense } from "react";

// Monaco is heavy; load it only when settings are opened.
const SettingsEditor = lazy(() => import("./SettingsEditor"));

const SettingsWidget = ({ ctx }: WidgetProps) => (
  <Suspense fallback={<FormSkeleton />}>
    <SettingsEditor ctx={ctx} />
  </Suspense>
);

export default defineUiExtension({
  activate(ctx) {
    ctx.widgets.register({
      id: "riocomposer.settings",
      title: "Settings",
      description: "Edit ~/.riocomposer/settings.json",
      icon: Settings,
      component: SettingsWidget,
    });
    ctx.views.register({
      id: "riocomposer.settings",
      title: "Settings",
      description: "Edit ~/.riocomposer/settings.json",
      icon: Settings,
      position: "bottom",
      layout: { widget: "riocomposer.settings" },
    });
  },
});
