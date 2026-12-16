import type { ViewsSettings } from "@riocomposer/sdk";
import type { IconComponent } from "@riocomposer/ui";
import { iconByName } from "./viewIcons";
import type { RegisteredWidget } from "./WidgetRegistry";

export type WidgetLook = {
  title: string;
  icon?: IconComponent;
  description?: string;
};

/** How a widget is presented, with the user's `settings.views` overrides applied. */
export const widgetLook = (
  widget: RegisteredWidget | undefined,
  widgetId: string,
  views: ViewsSettings | undefined,
): WidgetLook => {
  const override = views?.overrides?.[widgetId];
  return {
    title: override?.title ?? widget?.title ?? widgetId,
    icon: (override?.icon && iconByName(override.icon)) || widget?.icon,
    description: override?.description ?? widget?.description,
  };
};

/** Sorts tab-like items by the user's `settings.views.order`; unlisted ones keep their place after the listed. */
export const byUserOrder = <T>(
  items: T[],
  idOf: (item: T) => string,
  views: ViewsSettings | undefined,
): T[] => {
  const rank = new Map((views?.order ?? []).map((id, i) => [id, i]));
  return items
    .map((item, index) => ({ item, index }))
    .sort(
      (a, b) =>
        (rank.get(idOf(a.item)) ?? Infinity) -
          (rank.get(idOf(b.item)) ?? Infinity) || a.index - b.index,
    )
    .map(({ item }) => item);
};
