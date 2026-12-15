export type RiocomposerTheme = {
  id: string;
  name: string;
  type: "light" | "dark";
  colors: RiocomposerThemeColors;
};

export type RiocomposerThemeColors = {
  // Base colors
  background: string;
  foreground: string;

  // Card colors
  card: string;
  cardForeground: string;

  // Popover colors
  popover: string;
  popoverForeground: string;

  // Primary colors
  primary: string;
  primaryForeground: string;

  // Secondary colors
  secondary: string;
  secondaryForeground: string;

  // Muted colors
  muted: string;
  mutedForeground: string;

  // Accent colors
  accent: string;
  accentForeground: string;

  // Destructive colors (replaces error)
  destructive: string;
  destructiveForeground: string;

  // Border and input colors
  border: string;
  input: string;
  ring: string;

  /**
   * Status colours for text and tinted backgrounds, tuned per theme so small
   * text stays readable (the chart colours are tuned for chart fills). Themes
   * that leave them out get chart1 (info), chart2 (success), chart4 (warning)
   * and chart3 (highlight).
   */
  info?: string;
  success?: string;
  warning?: string;
  highlight?: string;

  // Chart colors
  chart1: string;
  chart2: string;
  chart3: string;
  chart4: string;
  chart5: string;

  // Sidebar colors
  sidebar: string;
  sidebarForeground: string;
  sidebarPrimary: string;
  sidebarPrimaryForeground: string;
  sidebarAccent: string;
  sidebarAccentForeground: string;
  sidebarBorder: string;
  sidebarRing: string;
};
