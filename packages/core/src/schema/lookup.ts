import type { RequestSchema } from "./request-schema";
import type { Infer, NumberSchema, StringSchema } from "./schema";
import { schema } from "./schema-builder";

/**
 * Schema type that can be used for lookup IDs.
 * Supports both string IDs (UUIDs) and numeric IDs (auto-increment).
 */
export type LookupIdSchema = StringSchema | NumberSchema;

/**
 * Creates a lookup schema with the specified ID type.
 * This is the standardized format that all lookup endpoints must return.
 *
 * @param idSchema The schema for the ID field (schema.string() or schema.number())
 */
export function createLookupSchema<TIdSchema extends LookupIdSchema>(
  idSchema: TIdSchema,
) {
  return schema.object({
    /** Unique identifier for the entity */
    id: idSchema,
    /** Primary display text (e.g., user's display name) */
    title: schema.string(),
    /** Optional secondary text (e.g., email address) */
    subtitle: schema.string().optional(),
    /** Optional image URL or data URL for avatar display */
    image: schema.string().optional(),
  });
}

/**
 * The default Lookup schema with string IDs.
 * For numeric IDs, use createLookupSchema(schema.number()) instead.
 */
export const lookupSchema = createLookupSchema(schema.string());

/**
 * The Lookup type with string IDs - the display representation of an entity in lookup/select components.
 * For numeric IDs, use Infer<ReturnType<typeof createLookupSchema<NumberSchema>>>.
 */
export type Lookup = Infer<typeof lookupSchema>;

/**
 * Creates a lookup endpoint schema for a resource.
 * Lookup endpoints accept a query string and return an array of Lookup objects.
 *
 * @example
 * ```typescript
 * // For string IDs (UUIDs):
 * export const lookupUsersSchema = createLookupEndpoint("users", schema.string());
 *
 * // For numeric IDs (auto-increment):
 * export const lookupUsersSchema = createLookupEndpoint("users", schema.number());
 *
 * // Creates: GET /lookup/users?q=<query> → Lookup[]
 * ```
 *
 * @param resourceName The name of the resource (used in the path: /lookup/{resourceName})
 * @param idSchema The schema for the ID field - use schema.string() for UUIDs or schema.number() for auto-increment IDs
 * @returns A RequestSchema for the lookup endpoint
 */
export function createLookupEndpoint<TIdSchema extends LookupIdSchema>(
  resourceName: string,
  idSchema: TIdSchema,
): RequestSchema {
  return {
    method: "GET" as const,
    path: `/lookup/${resourceName}`,
    requestParams: schema.object({
      /** The search query string */
      q: schema.string(),
    }),
    responseBody: schema.array(createLookupSchema(idSchema)),
  };
}
