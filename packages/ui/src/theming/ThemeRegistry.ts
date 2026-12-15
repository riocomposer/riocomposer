import { type Disposable, toDisposable } from "../lifecycle/disposable";
import { Emitter } from "../lifecycle/emitter";
import { injectThemeVariables } from "./runtime-theme-generator";
import type { RiocomposerTheme } from "./theme";
import { dark } from "./themes/dark";
import { dracula } from "./themes/dracula";
import { light } from "./themes/light";
import { terminal } from "./themes/terminal";

export const builtinThemes: RiocomposerTheme[] = [
  dark,
  light,
  dracula,
  terminal,
];

export type ThemeRegistryOptions = {
  initialThemes?: RiocomposerTheme[];
  defaultThemeId?: string;
  /**
   * Writes the CSS for the given themes and activates one. Defaults to the
   * DOM implementation; injectable so the registry is testable headlessly.
   */
  apply?: (themes: RiocomposerTheme[], activeId: string) => void;
};

export class ThemeRegistry {
  private themes = new Map<string, RiocomposerTheme>();
  private activeId: string;
  private readonly changed = new Emitter<RiocomposerTheme>();
  /** Fires with the active theme whenever it, or the theme list, changes. */
  readonly onDidChange = this.changed.event;
  private readonly apply: (
    themes: RiocomposerTheme[],
    activeId: string,
  ) => void;

  constructor(options: ThemeRegistryOptions = {}) {
    for (const theme of options.initialThemes ?? builtinThemes) {
      this.themes.set(theme.id, theme);
    }
    this.activeId =
      options.defaultThemeId && this.themes.has(options.defaultThemeId)
        ? options.defaultThemeId
        : (this.themes.keys().next().value ?? "dark");
    this.apply = options.apply ?? applyThemesToDocument;
    this.refresh();
  }

  register(theme: RiocomposerTheme): Disposable {
    this.themes.set(theme.id, theme);
    this.refresh();
    return toDisposable(() => {
      if (this.themes.get(theme.id) !== theme) return;
      this.themes.delete(theme.id);
      if (this.activeId === theme.id) {
        this.activeId = this.themes.keys().next().value ?? "dark";
      }
      this.refresh();
    });
  }

  getAll(): RiocomposerTheme[] {
    return [...this.themes.values()];
  }

  get(id: string): RiocomposerTheme | undefined {
    return this.themes.get(id);
  }

  get active(): RiocomposerTheme {
    const theme = this.themes.get(this.activeId) ?? this.getAll()[0];
    if (!theme) throw new Error("No themes registered");
    return theme;
  }

  setActive(id: string): void {
    if (!this.themes.has(id)) throw new Error(`Unknown theme: ${id}`);
    if (id === this.activeId) return;
    this.activeId = id;
    this.refresh();
  }

  private refresh(): void {
    if (this.themes.size === 0) return;
    this.apply(this.getAll(), this.active.id);
    this.changed.fire(this.active);
  }
}

export const applyThemesToDocument = (
  themes: RiocomposerTheme[],
  activeId: string,
): void => {
  if (typeof document === "undefined") return;
  injectThemeVariables(themes);
  document.documentElement.setAttribute("data-theme", activeId);
};
