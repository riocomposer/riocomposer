import { describe, expect, expectTypeOf, it } from "vitest";
import type { Infer } from "./schema";
import { schema } from "./schema-builder";

describe("riocomposer Schema Library (schema) - RecordSchema", () => {
  describe("schema.record()", () => {
    it("should create a record schema with number values", () => {
      const subject = schema.record(schema.number());
      expect(subject.type).toBe("record");
    });

    it("should create a record schema with string values", () => {
      const subject = schema.record(schema.string());
      expect(subject.type).toBe("record");
    });

    it("should validate a record with number values", () => {
      const subject = schema.record(schema.number());
      const zodSchema = subject.toZod();

      const validData = { a: 1, b: 2, c: 3 };
      const result = zodSchema.parse(validData);
      expect(result).toEqual(validData);
    });

    it("should validate a record with string values", () => {
      const subject = schema.record(schema.string());
      const zodSchema = subject.toZod();

      const validData = { name: "Alice", city: "NYC" };
      const result = zodSchema.parse(validData);
      expect(result).toEqual(validData);
    });

    it("should reject invalid value types", () => {
      const subject = schema.record(schema.number());
      const zodSchema = subject.toZod();

      const invalidData = { a: 1, b: "not a number" };
      expect(() => zodSchema.parse(invalidData)).toThrow();
    });

    it("should accept empty records", () => {
      const subject = schema.record(schema.number());
      const zodSchema = subject.toZod();

      const emptyData = {};
      const result = zodSchema.parse(emptyData);
      expect(result).toEqual({});
    });

    it("should infer correct TypeScript type", () => {
      const subject = schema.record(schema.number());
      type SchemaType = Infer<typeof subject>;

      expectTypeOf<SchemaType>().toEqualTypeOf<Record<string, number>>();
    });

    it("should work with object values", () => {
      const subject = schema.record(
        schema.object({
          value: schema.number(),
          label: schema.string(),
        }),
      );
      const zodSchema = subject.toZod();

      const validData = {
        item1: { value: 10, label: "First" },
        item2: { value: 20, label: "Second" },
      };
      const result = zodSchema.parse(validData);
      expect(result).toEqual(validData);
    });

    it("should work with array values", () => {
      const subject = schema.record(schema.array(schema.number()));
      const zodSchema = subject.toZod();

      const validData = {
        scores: [1, 2, 3],
        ratings: [4, 5],
      };
      const result = zodSchema.parse(validData);
      expect(result).toEqual(validData);
    });
  });
});
