import { describe, expect, it } from "vitest";
import { schema } from "./schema-builder";

describe("riocomposer Schema Library (schema) - ObjectSchema.catchall()", () => {
  describe("basic catchall functionality", () => {
    it("should allow extra numeric fields on an object with catchall(schema.number())", () => {
      const subject = schema
        .object({ category: schema.string() })
        .catchall(schema.number());
      const zodSchema = subject.toZod();

      const data = { category: "January", desktop: 186, mobile: 80 };
      const result = zodSchema.parse(data);

      expect(result).toEqual(data);
      expect(result.category).toBe("January");
      expect((result as any).desktop).toBe(186);
      expect((result as any).mobile).toBe(80);
    });

    it("should validate catchall fields against the catchall schema", () => {
      const subject = schema
        .object({ category: schema.string() })
        .catchall(schema.number());
      const zodSchema = subject.toZod();

      // Extra field is a string, not a number - should fail
      const invalidData = { category: "January", desktop: "not a number" };
      expect(() => zodSchema.parse(invalidData)).toThrow();
    });

    it("should still validate defined fields with their original types", () => {
      const subject = schema
        .object({ category: schema.string() })
        .catchall(schema.number());
      const zodSchema = subject.toZod();

      // category should be a string, not a number
      const invalidData = { category: 123, desktop: 186 };
      expect(() => zodSchema.parse(invalidData)).toThrow();
    });

    it("should work with no extra fields", () => {
      const subject = schema
        .object({ category: schema.string() })
        .catchall(schema.number());
      const zodSchema = subject.toZod();

      const data = { category: "January" };
      const result = zodSchema.parse(data);

      expect(result).toEqual(data);
    });

    it("should preserve schema type as object", () => {
      const subject = schema
        .object({ category: schema.string() })
        .catchall(schema.number());
      expect(subject.type).toBe("object");
    });
  });

  describe("catchall with different value types", () => {
    it("should work with catchall(schema.string())", () => {
      const subject = schema
        .object({ id: schema.number() })
        .catchall(schema.string());
      const zodSchema = subject.toZod();

      const data = { id: 1, name: "Alice", city: "NYC" };
      const result = zodSchema.parse(data);

      expect(result).toEqual(data);
    });

    it("should work with catchall(schema.boolean())", () => {
      const subject = schema
        .object({ name: schema.string() })
        .catchall(schema.boolean());
      const zodSchema = subject.toZod();

      const data = { name: "Settings", darkMode: true, notifications: false };
      const result = zodSchema.parse(data);

      expect(result).toEqual(data);
    });

    it("should work with catchall of nested objects", () => {
      const subject = schema
        .object({ type: schema.string() })
        .catchall(schema.object({ value: schema.number() }));
      const zodSchema = subject.toZod();

      const data = {
        type: "metrics",
        cpu: { value: 75 },
        memory: { value: 60 },
      };
      const result = zodSchema.parse(data);

      expect(result).toEqual(data);
    });
  });

  describe("catchall preserves object schema features", () => {
    it("should preserve metadata after catchall", () => {
      const subject = schema
        .object({ name: schema.string().withMetadata({ label: "Name" }) })
        .catchall(schema.number());

      expect(subject._shape.name._meta.label).toBe("Name");
    });

    it("should preserve layouts after catchall", () => {
      const baseSchema = schema
        .object({ name: schema.string() })
        .withFormLayout({
          groups: [{ fields: [{ name: "name" }] }],
        });

      const schemaWithCatchall = baseSchema.catchall(schema.number());

      expect(schemaWithCatchall.getFormLayout()).toBeDefined();
      expect(schemaWithCatchall.getFormLayout()?.type).toBe("form");
    });

    it("should preserve idField after catchall", () => {
      const baseSchema = schema
        .object({ customId: schema.number(), name: schema.string() })
        .withId("customId");

      const schemaWithCatchall = baseSchema.catchall(schema.string());

      expect(schemaWithCatchall.getIdField()).toBe("customId");
    });
  });

  describe("real-world use case: chart data", () => {
    it("should validate series chart data points", () => {
      const seriesDataPointSchema = schema
        .object({ category: schema.string() })
        .catchall(schema.number());
      const zodSchema = seriesDataPointSchema.toZod();

      const chartData = [
        { category: "Jan", desktop: 186, mobile: 80 },
        { category: "Feb", desktop: 305, mobile: 200 },
        { category: "Mar", desktop: 237, mobile: 120 },
      ];

      for (const dataPoint of chartData) {
        const result = zodSchema.parse(dataPoint);
        expect(result.category).toBe(dataPoint.category);
        expect((result as any).desktop).toBe(dataPoint.desktop);
        expect((result as any).mobile).toBe(dataPoint.mobile);
      }
    });

    it("should reject chart data with non-numeric series values", () => {
      const seriesDataPointSchema = schema
        .object({ category: schema.string() })
        .catchall(schema.number());
      const zodSchema = seriesDataPointSchema.toZod();

      const invalidData = { category: "Jan", desktop: "not valid" };
      expect(() => zodSchema.parse(invalidData)).toThrow();
    });
  });

  describe("comparison: with vs without catchall", () => {
    it("should strip extra fields without catchall", () => {
      const schemaWithoutCatchall = schema.object({
        category: schema.string(),
      });
      const zodSchema = schemaWithoutCatchall.toZod();

      const data = { category: "January", desktop: 186, mobile: 80 };
      const result = zodSchema.parse(data);

      // Extra fields should be stripped
      expect(result).toEqual({ category: "January" });
      expect((result as any).desktop).toBeUndefined();
    });

    it("should preserve extra fields with catchall", () => {
      const schemaWithCatchall = schema
        .object({ category: schema.string() })
        .catchall(schema.number());
      const zodSchema = schemaWithCatchall.toZod();

      const data = { category: "January", desktop: 186, mobile: 80 };
      const result = zodSchema.parse(data);

      // Extra fields should be preserved
      expect(result).toEqual(data);
      expect((result as any).desktop).toBe(186);
    });
  });
});
