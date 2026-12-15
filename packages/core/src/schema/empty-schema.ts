import { schema } from "./schema-builder";

export const emptySchema = schema.object({});

export const idNumberSchema = schema.object({
  id: schema.number(),
});

export const idStringSchema = schema.object({
  id: schema.string(),
});

// Simple success response (e.g., for DELETE operations)
export const successSchema = schema.object({
  success: schema.boolean(),
});

// Success response with optional message
export const successMessageSchema = schema.object({
  success: schema.boolean(),
  message: schema.string().optional(),
});

// Success/error response with optional errors array
export const successErrorSchema = schema.object({
  success: schema.boolean(),
  message: schema.string().optional(),
  errors: schema
    .array(
      schema.object({
        field: schema.string().optional(),
        message: schema.string(),
      }),
    )
    .optional(),
});
