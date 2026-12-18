import type { Locator, Page } from "playwright-core";

/** A part of the window or the tab showing one widget. */
export type Area =
  | { part: "left" | "center" | "bottom" | "right" }
  | { widget: string };

/**
 * How a test or Claude names an element, the way a person would: by its role
 * and accessible name, its text or its label, or by a `ref` from the last
 * `snapshot()`. `in` narrows the search to a part, a widget's tab or another
 * element, e.g. the clip "title" in `{ role: "group", name: "Track html" }`.
 */
export type Target = (
  | { ref: string }
  | { role: string; name?: string; exact?: boolean }
  | { text: string; exact?: boolean }
  | { label: string; exact?: boolean }
  | { title: string; exact?: boolean }
  | { css: string }
) & { in?: Area | Target; nth?: number };

export const isArea = (value: Area | Target): value is Area =>
  ("part" in value || "widget" in value) &&
  !(
    "role" in value ||
    "text" in value ||
    "label" in value ||
    "title" in value ||
    "css" in value ||
    "ref" in value
  );

export const areaSelector = (area: Area): string =>
  "widget" in area
    ? `[data-widget-id="${area.widget}"]:not(.hidden)`
    : `[data-part="${area.part}"]`;

export const describeTarget = (target: Target): string => {
  const where = !target.in
    ? ""
    : isArea(target.in)
      ? ` in ${"widget" in target.in ? target.in.widget : `the ${target.in.part} part`}`
      : ` in ${describeTarget(target.in)}`;
  if ("ref" in target) return `ref ${target.ref}`;
  if ("role" in target)
    return `${target.role}${target.name !== undefined ? ` "${target.name}"` : ""}${where}`;
  if ("text" in target) return `text "${target.text}"${where}`;
  if ("label" in target) return `label "${target.label}"${where}`;
  if ("title" in target) return `title "${target.title}"${where}`;
  return `css ${target.css}${where}`;
};

export const locate = (page: Page, target: Target): Locator => {
  if ("ref" in target) return page.locator(`aria-ref=${target.ref}`);
  const scope = !target.in
    ? page
    : isArea(target.in)
      ? page.locator(areaSelector(target.in))
      : locate(page, target.in);
  const exact = "exact" in target ? target.exact : undefined;
  let locator: Locator;
  if ("role" in target)
    locator = scope.getByRole(target.role as never, {
      name: target.name,
      exact: exact ?? true,
    });
  else if ("text" in target)
    locator = scope.getByText(target.text, { exact: exact ?? false });
  else if ("label" in target)
    locator = scope.getByLabel(target.label, { exact: exact ?? false });
  else if ("title" in target)
    locator = scope.getByTitle(target.title, { exact: exact ?? false });
  else locator = scope.locator(target.css);
  return target.nth !== undefined ? locator.nth(target.nth) : locator;
};
