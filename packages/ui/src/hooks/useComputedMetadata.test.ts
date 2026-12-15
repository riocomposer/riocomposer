import { schema } from "@riocomposer/core";
import { describe, expect, it } from "vitest";
import { getFieldMeta } from "./useComputedMetadata";

describe("getFieldMeta", () => {
  describe("static metadata extraction", () => {
    it("should extract metadata from simple schema fields", () => {
      const nameField = schema
        .string()
        .withComputedMeta({ label: "Name", description: "Enter name" });
      const ageField = schema.number().withComputedMeta({ label: "Age" });

      expect(getFieldMeta(nameField).label).toBe("Name");
      expect(getFieldMeta(nameField).description).toBe("Enter name");
      expect(getFieldMeta(ageField).label).toBe("Age");
    });

    it("should extract metadata from optional fields (single OptionalSchema wrapper)", () => {
      const nameField = schema.string().withComputedMeta({ label: "Name" });
      const nicknameField = schema
        .string()
        .optional()
        .withComputedMeta({ label: "Nickname" });

      expect(getFieldMeta(nameField).label).toBe("Name");
      expect(getFieldMeta(nicknameField).label).toBe("Nickname");
    });

    it("should extract metadata from partial schema (all fields wrapped in OptionalSchema)", () => {
      const baseSchema = schema.object({
        title: schema.string().withComputedMeta({ label: "Title" }),
        description: schema.string().withComputedMeta({ label: "Description" }),
      });

      const partialSchema = baseSchema.partial();

      // Access the wrapped field schemas
      expect(getFieldMeta(partialSchema._shape.title).label).toBe("Title");
      expect(getFieldMeta(partialSchema._shape.description).label).toBe(
        "Description",
      );
    });

    it("should extract metadata from nested OptionalSchema (optional field in partial schema)", () => {
      // This is the bug case: description is already optional, then .partial() wraps it again
      const baseSchema = schema.object({
        title: schema.string().withComputedMeta({ label: "Title" }),
        description: schema
          .string()
          .optional()
          .withComputedMeta({ label: "Description", renderer: "multiline" }),
      });

      const partialSchema = baseSchema.partial();

      expect(getFieldMeta(partialSchema._shape.title).label).toBe("Title");
      expect(getFieldMeta(partialSchema._shape.description).label).toBe(
        "Description",
      );
      expect(getFieldMeta(partialSchema._shape.description).renderer).toBe(
        "multiline",
      );
    });

    it("should handle schema with omit and partial combined", () => {
      const baseSchema = schema.object({
        id: schema.number().withComputedMeta({ label: "ID" }),
        title: schema.string().withComputedMeta({ label: "Title" }),
        description: schema
          .string()
          .optional()
          .withComputedMeta({ label: "Description" }),
      });

      // Common pattern: omit id, make everything else optional for search/filter
      const filterSchema = baseSchema.omit("id").partial();

      expect(getFieldMeta(filterSchema._shape.title).label).toBe("Title");
      expect(getFieldMeta(filterSchema._shape.description).label).toBe(
        "Description",
      );
      // id should not be present
      expect(
        (filterSchema._shape as Record<string, unknown>).id,
      ).toBeUndefined();
    });

    it("should handle fields without metadata", () => {
      const nameField = schema.string();
      const ageField = schema.number();

      // Should return empty objects for metadata
      expect(getFieldMeta(nameField)).toEqual({});
      expect(getFieldMeta(ageField)).toEqual({});
    });

    it("should handle deeply nested OptionalSchema (3+ levels)", () => {
      // Create a schema where optional is called multiple times
      const baseSchema = schema.object({
        field: schema.string().optional().withComputedMeta({ label: "Field" }),
      });

      // Apply partial twice to create deeper nesting
      const partial1 = baseSchema.partial();
      const partial2 = partial1.partial();

      expect(getFieldMeta(partial2._shape.field).label).toBe("Field");
    });
  });
});
