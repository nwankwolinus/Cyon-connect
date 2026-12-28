import { createConsoleLogger } from "@/infrastructure/logging/console-logger";

const logger = createConsoleLogger({ module: "membership-review" });

export function logReviewServiceFailure(
  operation: string,
  error: unknown,
) {
  const fields =
    typeof error === "object" && error !== null ? (error as Record<string, unknown>) : {};
  const code = fields.code;
  const message = fields.message;
  logger.error("membership review RPC failed", {
    operation,
    errorCode: typeof code === "string" ? code.slice(0, 32) : "unknown",
    errorMessage:
      typeof message === "string"
        ? sanitizeErrorMessage(message)
        : "No database error message was returned.",
  });
}

export function logReviewServiceException(operation: string, error: unknown) {
  logger.error("membership review service operation failed", {
    operation,
    errorName: error instanceof Error ? error.name : "NonError",
  });
}

export function sanitizeErrorMessage(message: string): string {
  return message
    .replace(/[\r\n\t]+/g, " ")
    .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, "[redacted-email]")
    .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, "[redacted-id]")
    .replace(/(?<!\w)\+?\d[\d ().-]{7,}\d(?!\w)/g, "[redacted-number]")
    .slice(0, 500);
}
