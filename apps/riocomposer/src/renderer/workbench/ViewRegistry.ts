import type { ViewDefinition, ViewInfo, ViewsSettings } from "@riocomposer/sdk";
import {
  type Disposable,
  Emitter,
  type IconComponent,
  toDisposable,
} from "@riocomposer/ui";

export type RegisteredView = ViewDefinition & { extensionId: string };

const DEFAULT_ORDER = 100;

/**
 * Applies the user's `settings.views` to the registered views: overrides
 * rename and re-icon them, hidden ones are flagged, and `order` decides the
 * sequence within each group (top, then bottom). What a view is made of is
 * never changed by settings.
 */
export const resolveViews = (
  registered: RegisteredView[],
  settings: ViewsSettings,
  iconByName: (name: string) => IconComponent | undefined,
): ViewInfo[] => {
  const resolveIcon = (icon: ViewDefinition["icon"]) =>
    typeof icon === "string" ? iconByName(icon) : icon;

  const entries: { view: ViewInfo; order: number; sequence: number }[] = [];
  const byId = new Map<string, number>();
  const add = (view: ViewInfo, order: number) => {
    const existing = byId.get(view.id);
    const entry = { view, order, sequence: entries.length };
    if (existing === undefined) {
      byId.set(view.id, entries.length);
      entries.push(entry);
    } else {
      entries[existing] = { ...entry, sequence: existing };
    }
  };

  for (const view of registered) {
    add(
      {
        id: view.id,
        title: view.title,
        icon: resolveIcon(view.icon),
        description: view.description,
        position: view.position ?? "top",
        separatorAfter: view.separatorAfter,
        layout: view.layout,
        toolbar: view.toolbar ?? [],
        hidden: false,
        extensionId: view.extensionId,
      },
      view.order ?? DEFAULT_ORDER,
    );
  }
  const hidden = new Set(settings.hidden ?? []);
  const rank = new Map((settings.order ?? []).map((id, index) => [id, index]));
  const resolved = entries.map(({ view, order, sequence }) => {
    const override = settings.overrides?.[view.id] ?? {};
    return {
      view: {
        ...view,
        title: override.title ?? view.title,
        icon: (override.icon && iconByName(override.icon)) || view.icon,
        description: override.description ?? view.description,
        position: override.position ?? view.position,
        hidden: hidden.has(view.id),
      },
      order,
      sequence,
    };
  });

  const compare = (
    a: (typeof resolved)[number],
    b: (typeof resolved)[number],
  ) => {
    const rankA = rank.get(a.view.id) ?? Number.POSITIVE_INFINITY;
    const rankB = rank.get(b.view.id) ?? Number.POSITIVE_INFINITY;
    if (rankA !== rankB) return rankA - rankB;
    if (a.order !== b.order) return a.order - b.order;
    return a.sequence - b.sequence;
  };
  const group = (position: ViewInfo["position"]) =>
    resolved
      .filter((entry) => entry.view.position === position)
      .sort(compare)
      .map((entry) => entry.view);
  return [...group("top"), ...group("bottom")];
};

/**
 * The views Riocomposer is made of, resolved against the user's
 * `settings.views`. Registering an id again shadows the earlier definition
 * until it is disposed, like widgets.
 */
export class ViewRegistry {
  private views: RegisteredView[] = [];
  private settings: ViewsSettings = {};
  private resolved: ViewInfo[] | undefined;
  private readonly changed = new Emitter<void>();
  readonly onDidChange = this.changed.event;
  private version = 0;

  constructor(
    private readonly iconByName: (name: string) => IconComponent | undefined,
  ) {}

  register(view: ViewDefinition, extensionId: string): Disposable {
    const entry: RegisteredView = { ...view, extensionId };
    this.views.push(entry);
    this.bump();
    return toDisposable(() => {
      const index = this.views.indexOf(entry);
      if (index >= 0) this.views.splice(index, 1);
      this.bump();
    });
  }

  setSettings(settings: ViewsSettings | undefined): void {
    this.settings = settings ?? {};
    this.bump();
  }

  /** Every view, hidden ones included, in left-bar order. */
  getAll(): ViewInfo[] {
    this.resolved ??= resolveViews(this.views, this.settings, this.iconByName);
    return this.resolved;
  }

  getVisible(): ViewInfo[] {
    return this.getAll().filter((view) => !view.hidden);
  }

  get(id: string): ViewInfo | undefined {
    return this.getAll().find((view) => view.id === id);
  }

  /** Changes whenever views or their settings change; for useSyncExternalStore. */
  getVersion(): number {
    return this.version;
  }

  private bump(): void {
    this.resolved = undefined;
    this.version++;
    this.changed.fire();
  }
}
