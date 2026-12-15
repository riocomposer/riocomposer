import { describe, expect, it } from "vitest";
import { schema } from "./schema-builder";

describe("riocomposer Schema Library (schema) - Layout System", () => {
  describe("withFormLayout", () => {
    it("attaches a form layout to the schema", () => {
      const productSchema = schema
        .object({
          name: schema.string().withComputedMeta({ label: "Product Name" }),
          price: schema.number().withComputedMeta({ label: "Price" }),
          inStock: schema.boolean().withComputedMeta({ label: "In Stock" }),
          description: schema
            .string()
            .withComputedMeta({ label: "Description" }),
        })
        .withFormLayout({
          groups: [
            {
              label: "Product Details",
              fields: [
                { name: "name", fieldWidth: 12 },
                { name: "price", fieldWidth: 6 },
                { name: "inStock", fieldWidth: 6 },
                { name: "description", fieldWidth: 12 },
              ],
            },
          ],
        });

      const layout = productSchema.getFormLayout();
      expect(layout).toBeDefined();
      expect(layout?.type).toBe("form");
      expect(layout?.groups).toHaveLength(1);
      expect(layout?.groups[0]?.label).toBe("Product Details");
      expect(layout?.groups[0]?.fields).toHaveLength(4);
    });

    it("fills in type: 'form' automatically — users don't write it", () => {
      const subject = schema.object({ a: schema.string() }).withFormLayout({
        groups: [{ fields: [{ name: "a" }] }],
      });

      expect(subject.getFormLayout()?.type).toBe("form");
    });

    it("returns undefined if no form layout is attached", () => {
      const subject = schema.object({ a: schema.string() });
      expect(subject.getFormLayout()).toBeUndefined();
    });

    it("replaces a previously attached form layout", () => {
      const subject = schema
        .object({ a: schema.string(), b: schema.number() })
        .withFormLayout({ groups: [{ fields: [{ name: "a" }] }] })
        .withFormLayout({ groups: [{ fields: [{ name: "b" }] }] });

      const layout = subject.getFormLayout();
      expect(layout?.groups[0]?.fields).toHaveLength(1);
      expect(layout?.groups[0]?.fields[0]?.name).toBe("b");
    });

    it("preserves className / config / metadata on the layout", () => {
      const subject = schema.object({ a: schema.string() }).withFormLayout({
        className: "my-form",
        config: { gap: "1rem" },
        metadata: { experimental: true },
        groups: [{ fields: [{ name: "a" }] }],
      });

      const layout = subject.getFormLayout();
      expect(layout?.className).toBe("my-form");
      expect(layout?.config?.gap).toBe("1rem");
      expect(layout?.metadata?.experimental).toBe(true);
    });
  });

  describe("withTableLayout", () => {
    it("attaches a table layout with fields, widths, and pinning", () => {
      const ticketSchema = schema
        .object({
          id: schema.number(),
          title: schema.string(),
          status: schema.string(),
        })
        .withTableLayout({
          fields: [
            { name: "id", label: "ID", columnWidthPx: 80, pinned: true },
            { name: "title", label: "Title", columnWidthPx: 300 },
            { name: "status", label: "Status", columnWidthPx: 150 },
          ],
        });

      const layout = ticketSchema.getTableLayout();
      expect(layout).toBeDefined();
      expect(layout?.type).toBe("table");
      expect(layout?.fields).toHaveLength(3);
      expect(layout?.fields[0]?.pinned).toBe(true);
    });

    it("fills in type: 'table' automatically", () => {
      const subject = schema
        .object({ a: schema.string() })
        .withTableLayout({ fields: [{ name: "a" }] });

      expect(subject.getTableLayout()?.type).toBe("table");
    });

    it("returns undefined if no table layout is attached", () => {
      const subject = schema.object({ a: schema.string() });
      expect(subject.getTableLayout()).toBeUndefined();
    });

    it("preserves table metadata like patchable + linkFields", () => {
      const subject = schema
        .object({ id: schema.number(), title: schema.string() })
        .withTableLayout({
          fields: [{ name: "id" }, { name: "title", editable: true }],
          metadata: { patchable: true, linkFields: ["title"] },
        });

      const layout = subject.getTableLayout();
      expect(layout?.metadata?.patchable).toBe(true);
      expect(layout?.metadata?.linkFields).toEqual(["title"]);
    });
  });

  describe("form + table layouts coexist", () => {
    it("a schema can have both a form layout and a table layout", () => {
      const subject = schema
        .object({ id: schema.number(), title: schema.string() })
        .withFormLayout({ groups: [{ fields: [{ name: "title" }] }] })
        .withTableLayout({ fields: [{ name: "id" }, { name: "title" }] });

      expect(subject.getFormLayout()).toBeDefined();
      expect(subject.getTableLayout()).toBeDefined();
    });
  });

  describe("type-level safety on layout fields", () => {
    it("type-checks field names against the shape (compile-time check)", () => {
      // This test just exercises a valid usage — the real check is that
      // misspelled field names would fail to compile.
      const subject = schema
        .object({ name: schema.string(), age: schema.number() })
        .withFormLayout({
          groups: [{ fields: [{ name: "name" }, { name: "age" }] }],
        });

      expect(subject.getFormLayout()?.groups[0]?.fields).toHaveLength(2);
    });
  });
});
