import { z } from "zod";
import {
  type ModuleDefinition,
  TRANSFORM_KEYS,
  TRANSFORM_PARAMS,
} from "./module";

const BLOCK =
  /<script\b(?=[^>]*\bid\s*=\s*["']rio-module["'])[^>]*>([\s\S]*?)<\/script\s*>/i;
const TITLE = /<title\b[^>]*>([\s\S]*?)<\/title\s*>/i;
const DATA_SCRIPT =
  /\btype\s*=\s*["'](application\/(ld\+)?json|text\/template)["']/i;
const PARAM_NAME = /^[A-Za-z_][A-Za-z0-9_-]*$/;

/** What an HTML module may say about itself in `<script type="application/json" id="rio-module">`. */
export type HtmlModuleMeta = {
  title?: string;
  description?: string;
  /** Captured every frame; by default when the page has scripts or CSS animations. */
  dynamic?: boolean;
  /** Each param's JSON Schema, by name. */
  params?: Record<string, Record<string, unknown>>;
};

export type ParsedHtmlModule = {
  definition: ModuleDefinition;
  /** What is wrong with its `rio-module` block; the page still draws. */
  problems: string[];
  /** It has scripts of its own (they run only in a trusted workspace). */
  hasScripts: boolean;
};

const withoutBlock = (source: string) => source.replace(BLOCK, "");

export const htmlHasScripts = (source: string): boolean => {
  for (const match of withoutBlock(source).matchAll(/<script\b([^>]*)>/gi)) {
    if (!DATA_SCRIPT.test(match[1] ?? "")) return true;
  }
  return false;
};

const hasAnimations = (source: string) =>
  /@keyframes\b|\banimation(-name)?\s*:/i.test(source);

/**
 * Reads an HTML module (ADR 0028): its title, params and whether it moves on
 * its own. `page` is where it is drawn from (a URL) or checked (a path).
 */
export const parseHtmlModule = (
  id: string,
  source: string,
  page: string,
  scripts: boolean,
): ParsedHtmlModule => {
  const problems: string[] = [];
  let meta: HtmlModuleMeta = {};
  const block = BLOCK.exec(source)?.[1];
  if (block?.trim()) {
    try {
      const parsed = JSON.parse(block) as unknown;
      if (
        typeof parsed !== "object" ||
        parsed === null ||
        Array.isArray(parsed)
      )
        problems.push("Its rio-module block is not a JSON object.");
      else meta = parsed as HtmlModuleMeta;
    } catch (error) {
      problems.push(
        `Its rio-module block is not valid JSON: ${(error as Error).message}`,
      );
    }
  }

  const properties: Record<string, Record<string, unknown>> = {};
  if (meta.params !== undefined) {
    if (typeof meta.params !== "object" || meta.params === null)
      problems.push(
        '"params" must be an object of JSON Schemas, by param name.',
      );
    else
      for (const [name, schema] of Object.entries(meta.params)) {
        if (!PARAM_NAME.test(name))
          problems.push(
            `Param "${name}" is not a CSS-friendly name (letters, digits, - and _).`,
          );
        else if ((TRANSFORM_KEYS as string[]).includes(name))
          problems.push(
            `Param "${name}" is one Rio adds and applies itself; leave it out.`,
          );
        else properties[name] = schema;
      }
  }
  let own = z.object({});
  try {
    const converted = z.fromJSONSchema({
      type: "object",
      properties,
    } as Parameters<typeof z.fromJSONSchema>[0]);
    if (converted instanceof z.ZodObject) own = converted;
  } catch (error) {
    problems.push(
      `Its params are not valid JSON Schema: ${(error as Error).message}`,
    );
  }

  const hasScripts = htmlHasScripts(source);
  const title =
    (typeof meta.title === "string" && meta.title) ||
    TITLE.exec(source)?.[1]?.trim() ||
    id;
  return {
    definition: {
      kind: "visual",
      title,
      description:
        typeof meta.description === "string" ? meta.description : undefined,
      params: own.extend(TRANSFORM_PARAMS),
      html: { page, scripts },
      dynamic:
        typeof meta.dynamic === "boolean"
          ? meta.dynamic
          : hasScripts || hasAnimations(source),
    },
    problems,
    hasScripts,
  };
};

const THREE_D =
  /\b(translate3d|translateZ|rotate3d|rotateX|rotateY|scale3d|matrix3d|perspective)\s*\(|\bwill-change\s*:|\btransform-style\s*:\s*preserve-3d/i;
const NETWORK =
  /\b(?:src|href)\s*=\s*["'](https?:\/\/[^"']+)|url\(\s*["']?(https?:\/\/[^"')]+)/gi;

/** What may draw wrong or differently between renders (ADRs 0016, 0028). */
export const htmlModuleWarnings = (source: string): string[] => {
  const warnings: string[] = [];
  const page = withoutBlock(source);
  const threeD = THREE_D.exec(page)?.[0];
  if (threeD)
    warnings.push(
      `It uses "${threeD.replace(/\s*[(:]$/, "")}", which Chromium does not repaint in an HTML clip, so the picture may stop moving. Use 2D transforms (Rio already turns GSAP's 3D off).`,
    );
  const urls = [
    ...new Set([...page.matchAll(NETWORK)].map((m) => m[1] ?? m[2])),
  ];
  if (urls.length)
    warnings.push(
      `It loads ${urls.slice(0, 3).join(", ")}${urls.length > 3 ? ` and ${urls.length - 3} more` : ""} from the network, so it needs the network to render and may change. Copy it into the workspace to make renders repeatable.`,
    );
  return warnings;
};
