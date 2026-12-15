import { schema } from "./schema-builder";

export const errorSchema = schema.object({
  errorCode: schema.string(), // required by default
  errorMessage: schema.string(), // required by default
});
