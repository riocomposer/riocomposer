import {
  type CueState,
  type Layer,
  type ModuleDefinition,
  TRANSFORM_KEYS,
  TRANSFORM_PARAMS,
  z,
} from "@riocomposer/timeline";

export type ModuleLookup = (id: string) => ModuleDefinition | undefined;

export type Transform = {
  x: number;
  y: number;
  scale: number;
  rotation: number;
  opacity: number;
};

export type PlannedEffect = {
  module: string;
  def: ModuleDefinition;
  params: Record<string, unknown>;
};

/** What the compositor does with one layer, decided before any drawing. */
export type PlannedLayer = {
  clipId: string;
  module: string;
  def: ModuleDefinition;
  /** Params with defaults applied, the transform taken out. */
  params: Record<string, unknown>;
  transform: Transform;
  effects: PlannedEffect[];
  /** Same key as last time → reuse the layer's picture, no drawing or upload. */
  key: string;
  assets: string[];
  /** The moves of params that follow cues (ADR 0024). */
  cues: Record<string, CueState>;
  time: number;
  progress: number;
  duration: number;
  transition?: {
    module: string;
    def: ModuleDefinition;
    progress: number;
    params: Record<string, unknown>;
    from: PlannedLayer;
  };
  /** A placed composition (ADR 0033): these layers, drawn together into the layer's picture. */
  children?: PlannedLayer[];
};

/** What draws a placed composition: its children, not a module of its own. */
export const COMPOSITION_DEF: ModuleDefinition = {
  kind: "visual",
  title: "Composition",
  params: z.object(TRANSFORM_PARAMS),
};

/** Everything that decides how a placed layer looks in its parent's picture. */
const placedKey = (l: PlannedLayer): unknown => [
  l.key,
  l.transform,
  l.def.kind === "effect" ? [l.time, l.progress] : null,
  l.transition
    ? [
        l.transition.module,
        l.transition.progress,
        l.transition.params,
        placedKey(l.transition.from),
      ]
    : null,
];

export type FramePlan = { layers: PlannedLayer[]; missing: string[] };

const IDENTITY: Transform = { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 };

const withDefaults = (
  def: ModuleDefinition,
  params: Record<string, unknown>,
): Record<string, unknown> => {
  let current = params;
  for (let tries = 0; tries <= Object.keys(params).length; tries++) {
    const parsed = def.params.safeParse(current);
    if (parsed.success) return parsed.data as Record<string, unknown>;
    // One bad param must not cost the others their defaults: a number out of
    // range (often a binding past its map) is clamped, anything else dropped
    // so its default applies.
    const next = { ...current };
    let changed = false;
    for (const issue of parsed.error.issues) {
      const name = issue.path[0];
      if (typeof name !== "string" || !(name in next)) continue;
      const value = next[name];
      const bound =
        issue.code === "too_big"
          ? issue.maximum
          : issue.code === "too_small"
            ? issue.minimum
            : undefined;
      if (
        typeof value === "number" &&
        typeof bound === "number" &&
        issue.path.length === 1
      )
        next[name] = bound;
      else delete next[name];
      changed = true;
    }
    if (!changed) break;
    current = next;
  }
  return params;
};

/**
 * Decides how to draw a frame: which module draws each layer, its params,
 * its transform (applied on the GPU), and the cache key of its picture. A
 * layer that only moves, scales, rotates or fades keeps its key, so it is
 * drawn once and then only placed.
 */
export const planFrame = (
  layers: Layer[],
  lookup: ModuleLookup,
  readyAssets: (src: string) => boolean = () => true,
): FramePlan => {
  const missing = new Set<string>();

  const plan = (layer: Layer): PlannedLayer | undefined => {
    const def = layer.children ? COMPOSITION_DEF : lookup(layer.module);
    if (!def) {
      missing.add(layer.module);
      return undefined;
    }
    const all = withDefaults(def, layer.params);
    const transform: Transform = { ...IDENTITY };
    const params: Record<string, unknown> = {};
    const moves = def.kind === "visual" || def.kind === "generator";
    for (const [name, value] of Object.entries(all)) {
      if (
        moves &&
        (TRANSFORM_KEYS as string[]).includes(name) &&
        typeof value === "number"
      )
        transform[name as keyof Transform] = value;
      else params[name] = value;
    }
    const effects: PlannedEffect[] = [];
    for (const effect of layer.effects ?? []) {
      const effectDef = lookup(effect.module);
      if (!effectDef?.shader) {
        missing.add(effect.module);
        continue;
      }
      effects.push({
        module: effect.module,
        def: effectDef,
        params: withDefaults(effectDef, effect.params),
      });
    }
    const assets = def.assets?.(all as never) ?? [];
    const children = layer.children
      ?.map(plan)
      .filter((l): l is PlannedLayer => l !== undefined);
    const key = JSON.stringify([
      children ? children.map(placedKey) : null,
      layer.module,
      def.html ?? null,
      params,
      def.dynamic ? layer.localTime : null,
      layer.cues ?? null,
      effects.map((e) => [e.module, e.params]),
      assets.map((src) => [src, readyAssets(src)]),
    ]);
    const planned: PlannedLayer = {
      clipId: layer.clipId,
      module: layer.module,
      def,
      params,
      transform,
      effects,
      key,
      assets,
      time: layer.localTime,
      cues: layer.cues ?? {},
      progress: layer.progress,
      duration: layer.duration,
      ...(children ? { children } : {}),
    };
    if (layer.transition) {
      const tdef = lookup(layer.transition.module);
      const from = plan(layer.transition.from);
      if (!tdef?.shader) missing.add(layer.transition.module);
      else if (from) {
        planned.transition = {
          module: layer.transition.module,
          def: tdef,
          progress: layer.transition.progress,
          params: withDefaults(tdef, layer.transition.params),
          from,
        };
      }
    }
    return planned;
  };

  const planned = layers
    .map(plan)
    .filter((l): l is PlannedLayer => l !== undefined);
  return { layers: planned, missing: [...missing] };
};

/** Every asset a plan needs loaded before it is drawn. */
export const planAssets = (plan: FramePlan): string[] => {
  const out = new Set<string>();
  const visit = (l: PlannedLayer) => {
    for (const a of l.assets) out.add(a);
    if (l.transition) visit(l.transition.from);
    l.children?.forEach(visit);
  };
  plan.layers.forEach(visit);
  return [...out];
};
