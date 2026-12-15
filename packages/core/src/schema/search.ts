import type { ObjectSchema } from "./schema";
import { schema } from "./schema-builder";

/**
 * The standard field name used for global text search.
 * This is the parameter name that frontends will use to send search queries,
 * and backends should handle for full-text search across multiple fields.
 */
export const SEARCH_FIELD_NAME = "q";

/**
 * The standard field name used for NQL (Riocomposer Query Language) expressions.
 * Lives on every search-capable endpoint via {@link baseSearchParams} /
 * {@link withSearchParams}. Not a regular filterable field — the filter
 * bar treats it as meta just like {@link SEARCH_FIELD_NAME}.
 */
export const NQL_FIELD_NAME = "nql";

/**
 * Base search parameters schema.
 * Contains the standard "q" parameter for global text search.
 *
 * Use this with `.extend()` to add your resource-specific filter fields,
 * or use `withSearchParams()` to add search capability to an existing schema.
 *
 * @example
 * ```typescript
 * // Option 1: Extend base search params with resource fields
 * requestParams: baseSearchParams.extend({
 *   status: schema.string().optional(),
 *   assigneeId: schema.number().optional(),
 * }),
 *
 * // Option 2: Use withSearchParams helper
 * requestParams: withSearchParams(ticketSchema.omit("id").partial()),
 * ```
 */
export const baseSearchParams = schema.object({
  /** Global text search query - searches across multiple text fields */
  q: schema.string().optional(),
  /**
   * NQL (Riocomposer Query Language) expression. When present, the backend
   * parses it against the request's schema and applies it as a WHERE clause.
   */
  nql: schema.string().optional(),
});

/**
 * Adds the standard search parameter "q" to an existing ObjectSchema.
 * This is the preferred way to add global text search capability to a resource filter schema.
 *
 * @example
 * ```typescript
 * export const getTicketsSchema = {
 *   method: "GET" as const,
 *   path: "/tickets",
 *   requestParams: withSearchParams(ticketSchema.omit("id").partial()),
 *   responseBody: schema.array(ticketSchema),
 * } satisfies RequestSchema;
 * ```
 *
 * @param target The ObjectSchema to extend with search params
 * @returns A new ObjectSchema with the "q" field added
 */
export function withSearchParams<TSchema extends ObjectSchema<any>>(
  target: TSchema,
) {
  return target.extend({
    /** Global text search query - searches across multiple text fields */
    q: schema.string().optional(),
    /**
     * NQL (Riocomposer Query Language) expression. When present, the backend
     * parses it against the request's schema and applies it as a WHERE clause.
     */
    nql: schema.string().optional(),
  });
}
