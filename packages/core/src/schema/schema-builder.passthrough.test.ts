import { describe, expect, it } from "vitest";
import { schema } from "./schema-builder";

describe("riocomposer Schema Library (schema) - ObjectSchema.passthrough()", () => {
  describe("basic passthrough functionality", () => {
    it("should allow extra fields on an object with passthrough()", () => {
      const subject = schema.object({ id: schema.number() }).passthrough();
      const zodSchema = subject.toZod();

      const data = { id: 1, name: "Alice", age: 30 };
      const result = zodSchema.parse(data);

      expect(result).toEqual(data);
      expect(result.id).toBe(1);
      expect((result as any).name).toBe("Alice");
      expect((result as any).age).toBe(30);
    });

    it("should allow any type of extra fields without validation", () => {
      const subject = schema.object({ id: schema.number() }).passthrough();
      const zodSchema = subject.toZod();

      const data = {
        id: 1,
        name: "Alice",
        age: 30,
        active: true,
        tags: ["admin", "user"],
        metadata: { key: "value" },
      };
      const result = zodSchema.parse(data);

      expect(result).toEqual(data);
    });

    it("should still validate defined fields with their original types", () => {
      const subject = schema.object({ id: schema.number() }).passthrough();
      const zodSchema = subject.toZod();

      // id should be a number, not a string
      const invalidData = { id: "not a number", name: "Alice" };
      expect(() => zodSchema.parse(invalidData)).toThrow();
    });

    it("should work with no extra fields", () => {
      const subject = schema.object({ id: schema.number() }).passthrough();
      const zodSchema = subject.toZod();

      const data = { id: 42 };
      const result = zodSchema.parse(data);

      expect(result).toEqual(data);
    });

    it("should preserve schema type as object", () => {
      const subject = schema.object({ id: schema.number() }).passthrough();
      expect(subject.type).toBe("object");
    });
  });

  describe("passthrough with empty object schema", () => {
    it("should allow any fields on an empty object with passthrough()", () => {
      const subject = schema.object({}).passthrough();
      const zodSchema = subject.toZod();

      const data = { user: "John", action: "Created", time: "2m ago" };
      const result = zodSchema.parse(data);

      expect(result).toEqual(data);
    });

    it("should preserve all properties with mixed types", () => {
      const subject = schema.object({}).passthrough();
      const zodSchema = subject.toZod();

      const data = {
        stringField: "hello",
        numberField: 123,
        booleanField: true,
        nullField: null,
        arrayField: [1, 2, 3],
        objectField: { nested: "value" },
      };
      const result = zodSchema.parse(data);

      expect(result).toEqual(data);
    });

    it("should work with empty data on empty passthrough schema", () => {
      const subject = schema.object({}).passthrough();
      const zodSchema = subject.toZod();

      const data = {};
      const result = zodSchema.parse(data);

      expect(result).toEqual({});
    });
  });

  describe("passthrough preserves object schema features", () => {
    it("should preserve metadata after passthrough", () => {
      const subject = schema
        .object({ name: schema.string().withMetadata({ label: "Name" }) })
        .passthrough();

      expect(subject._shape.name._meta.label).toBe("Name");
    });

    it("should preserve layouts after passthrough", () => {
      const baseSchema = schema
        .object({ name: schema.string() })
        .withFormLayout({
          groups: [{ fields: [{ name: "name" }] }],
        });

      const schemaWithPassthrough = baseSchema.passthrough();

      expect(schemaWithPassthrough.getFormLayout()).toBeDefined();
      expect(schemaWithPassthrough.getFormLayout()?.type).toBe("form");
    });

    it("should preserve idField after passthrough", () => {
      const baseSchema = schema
        .object({ customId: schema.number(), name: schema.string() })
        .withId("customId");

      const schemaWithPassthrough = baseSchema.passthrough();

      expect(schemaWithPassthrough.getIdField()).toBe("customId");
    });

    it("should preserve computed metadata after passthrough", () => {
      const baseSchema = schema
        .object({
          firstName: schema.string(),
          lastName: schema.string(),
        })
        .withComputed({
          lastName: async (data) => ({
            hint: `Full name: ${data.firstName} ${data.lastName}`,
          }),
        });

      const schemaWithPassthrough = baseSchema.passthrough();

      expect(schemaWithPassthrough._computedMeta.lastName).toBeDefined();
    });
  });

  describe("real-world use case: table row data", () => {
    it("should validate table rows with dynamic columns", () => {
      const rowSchema = schema.object({}).passthrough();
      const zodSchema = rowSchema.toZod();

      const tableRows = [
        { user: "John", action: "Created ticket", time: "2m ago" },
        { user: "Alice", action: "Updated status", time: "5m ago" },
        { user: "Bob", action: "Added comment", time: "10m ago" },
      ];

      for (const row of tableRows) {
        const result = zodSchema.parse(row);
        expect(result).toEqual(row);
      }
    });

    it("should work in an array schema for table data", () => {
      const tableDataSchema = schema.object({
        type: schema.string(),
        columns: schema.array(
          schema.object({
            key: schema.string(),
            label: schema.string(),
          }),
        ),
        rows: schema.array(schema.object({}).passthrough()),
      });
      const zodSchema = tableDataSchema.toZod();

      const data = {
        type: "table",
        columns: [
          { key: "user", label: "User" },
          { key: "action", label: "Action" },
          { key: "time", label: "Time" },
        ],
        rows: [
          { user: "John", action: "Created", time: "2m ago" },
          { user: "Alice", action: "Updated", time: "5m ago" },
        ],
      };

      const result = zodSchema.parse(data);

      expect(result.type).toBe("table");
      expect(result.columns).toHaveLength(3);
      expect(result.rows).toHaveLength(2);
      expect((result.rows[0] as any).user).toBe("John");
      expect((result.rows[1] as any).action).toBe("Updated");
    });
  });

  describe("comparison: with vs without passthrough", () => {
    it("should strip extra fields without passthrough", () => {
      const schemaWithoutPassthrough = schema.object({ id: schema.number() });
      const zodSchema = schemaWithoutPassthrough.toZod();

      const data = { id: 1, name: "Alice", age: 30 };
      const result = zodSchema.parse(data);

      // Extra fields should be stripped
      expect(result).toEqual({ id: 1 });
      expect((result as any).name).toBeUndefined();
      expect((result as any).age).toBeUndefined();
    });

    it("should preserve extra fields with passthrough", () => {
      const schemaWithPassthrough = schema
        .object({ id: schema.number() })
        .passthrough();
      const zodSchema = schemaWithPassthrough.toZod();

      const data = { id: 1, name: "Alice", age: 30 };
      const result = zodSchema.parse(data);

      // Extra fields should be preserved
      expect(result).toEqual(data);
      expect((result as any).name).toBe("Alice");
      expect((result as any).age).toBe(30);
    });
  });

  describe("passthrough vs catchall", () => {
    it("passthrough allows any type, catchall validates type", () => {
      const passthroughSchema = schema
        .object({ id: schema.number() })
        .passthrough();
      const catchallSchema = schema
        .object({ id: schema.number() })
        .catchall(schema.string());

      const passthroughZod = passthroughSchema.toZod();
      const catchallZod = catchallSchema.toZod();

      // Data with mixed types in extra fields
      const mixedData = { id: 1, name: "Alice", count: 42 };

      // passthrough accepts any type
      expect(passthroughZod.parse(mixedData)).toEqual(mixedData);

      // catchall requires all extra fields to be strings
      expect(() => catchallZod.parse(mixedData)).toThrow();
    });

    it("both preserve defined field validation", () => {
      const passthroughSchema = schema
        .object({ id: schema.number() })
        .passthrough();
      const catchallSchema = schema
        .object({ id: schema.number() })
        .catchall(schema.string());

      const passthroughZod = passthroughSchema.toZod();
      const catchallZod = catchallSchema.toZod();

      const invalidData = { id: "not a number" };

      expect(() => passthroughZod.parse(invalidData)).toThrow();
      expect(() => catchallZod.parse(invalidData)).toThrow();
    });
  });

  describe("passthrough flag preservation", () => {
    it("catchall should preserve passthrough flag", () => {
      const subject = schema
        .object({ id: schema.number() })
        .passthrough()
        .catchall(schema.string());

      // When catchall is applied, it takes precedence over passthrough
      // but the passthrough flag should be preserved
      expect(subject._passthrough).toBe(true);
    });

    it("should create a new schema instance with passthrough", () => {
      const original = schema.object({ id: schema.number() });
      const withPassthrough = original.passthrough();

      expect(original._passthrough).toBe(false);
      expect(withPassthrough._passthrough).toBe(true);
      expect(original).not.toBe(withPassthrough);
    });
  });
});
