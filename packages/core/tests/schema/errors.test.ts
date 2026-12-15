import { describe, expect, it } from "vitest";
import { RiocomposerSchemaError } from "../../src/schema/errors";

describe("RiocomposerSchemaError", () => {
  it("should create error with validation errors", () => {
    const errors = [
      { path: "name", message: "Name is required" },
      { path: "email", message: "Invalid email format" },
    ];

    const error = new RiocomposerSchemaError(errors);

    expect(error).toBeInstanceOf(Error);
    expect(error).toBeInstanceOf(RiocomposerSchemaError);
    expect(error.name).toBe("RiocomposerSchemaError");
    expect(error.errors).toEqual(errors);
    expect(error.message).toBe(
      "Schema validation failed:\n  - name: Name is required\n  - email: Invalid email format",
    );
  });

  it("should create error from messages with property format", () => {
    const messages = [
      "Property 'name': Name is required",
      "Property 'email': Invalid email format",
    ];

    const error = RiocomposerSchemaError.fromMessages(messages);

    expect(error.errors).toEqual([
      { path: "name", message: "Name is required" },
      { path: "email", message: "Invalid email format" },
    ]);
  });

  it("should handle messages without property format", () => {
    const messages = [
      "General validation error",
      "Property 'field': Field error",
    ];

    const error = RiocomposerSchemaError.fromMessages(messages);

    expect(error.errors).toEqual([
      { path: "root", message: "General validation error" },
      { path: "field", message: "Field error" },
    ]);
  });

  it("should have proper stack trace", () => {
    const error = new RiocomposerSchemaError([
      { path: "test", message: "Test error" },
    ]);

    expect(error.stack).toBeDefined();
    expect(error.stack).toContain("RiocomposerSchemaError");
  });

  it("should identify RiocomposerSchemaError with type guard", () => {
    const riocomposerError = new RiocomposerSchemaError([
      { path: "test", message: "Test error" },
    ]);
    const genericError = new Error("Generic error");

    expect(
      RiocomposerSchemaError.isRiocomposerSchemaError(riocomposerError),
    ).toBe(true);
    expect(RiocomposerSchemaError.isRiocomposerSchemaError(genericError)).toBe(
      false,
    );
    expect(RiocomposerSchemaError.isRiocomposerSchemaError(null)).toBe(false);
    expect(RiocomposerSchemaError.isRiocomposerSchemaError(undefined)).toBe(
      false,
    );
    expect(RiocomposerSchemaError.isRiocomposerSchemaError("string")).toBe(
      false,
    );
  });
});
