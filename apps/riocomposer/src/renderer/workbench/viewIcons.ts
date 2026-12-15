import type { IconComponent } from "@riocomposer/ui";
import { icons } from "lucide-react";

const toPascalCase = (name: string): string =>
  name
    .split(/[-_\s]+/)
    .filter(Boolean)
    .map((part) => part[0]?.toUpperCase() + part.slice(1))
    .join("");

/** Resolves a lucide icon name ("server", "layout-dashboard", "LayoutDashboard"). */
export const iconByName = (name: string): IconComponent | undefined =>
  (icons as Record<string, IconComponent>)[toPascalCase(name)];
