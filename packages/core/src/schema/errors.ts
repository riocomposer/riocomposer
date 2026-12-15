/**
 * Represents a validation error in Riocomposer schema validation
 */
export interface RiocomposerValidationError {
  path: string;
  message: string;
  value?: unknown;
}

/**
 * Error thrown when Riocomposer schema validation fails
 */
export class RiocomposerSchemaError extends Error {
  public readonly errors: RiocomposerValidationError[];

  constructor(errors: RiocomposerValidationError[]) {
    const message = `Schema validation failed:\n${errors
      .map((e) => `  - ${e.path}: ${e.message}`)
      .join("\n")}`;

    super(message);
    this.name = "RiocomposerSchemaError";
    this.errors = errors;

    // Maintains proper stack trace for where our error was thrown (only available on V8)
    if (Error.captureStackTrace) {
      Error.captureStackTrace(this, this.constructor);
    }
  }

  /**
   * Creates a RiocomposerSchemaError from a list of error messages
   */
  static fromMessages(errorMessages: string[]): RiocomposerSchemaError {
    const errors: RiocomposerValidationError[] = errorMessages.map(
      (message) => {
        // Try to extract path from error message format "Property 'field': message"
        const match = message.match(/^Property '([^']+)':\s*(.+)$/);
        if (match?.[1] && match[2]) {
          return {
            path: match[1],
            message: match[2],
          };
        }
        // Fallback for messages without a clear path
        return {
          path: "root",
          message: message,
        };
      },
    );

    return new RiocomposerSchemaError(errors);
  }

  /**
   * Type guard to check if an error is a RiocomposerSchemaError
   */
  static isRiocomposerSchemaError(
    error: unknown,
  ): error is RiocomposerSchemaError {
    return error instanceof RiocomposerSchemaError;
  }
}
