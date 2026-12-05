/** Canonical domain and transport error codes shared across API and web layers. */
export type ErrorCode =
  | "ERR_SPLIT_EMPTY"
  | "ERR_SPLIT_MISMATCH"
  | "ERR_UNAUTHORIZED"
  | "ERR_RATE_LIMITED"
  | "ERR_BILL_NOT_FOUND"
  | "ERR_GROUP_NOT_FOUND"
  | "ERR_SHARE_NOT_FOUND"
  | "ERR_INVALID_CURRENCY"
  | "ERR_INVALID_INPUT"
  | "ERR_UNKNOWN";

/** Customer-facing error message registry keyed by canonical ErrorCode. */
export const ERROR_MESSAGES = new Map<ErrorCode, string>([
  ["ERR_SPLIT_EMPTY", "At least one participant is required to split a bill."],
  ["ERR_SPLIT_MISMATCH", "Sum of individual shares must match total amount."],
  ["ERR_UNAUTHORIZED", "Authentication required to access this resource."],
  ["ERR_RATE_LIMITED", "Too many requests. Please wait a moment."],
  ["ERR_BILL_NOT_FOUND", "Bill not found."],
  ["ERR_GROUP_NOT_FOUND", "Group not found."],
  ["ERR_SHARE_NOT_FOUND", "Shared bill link was not found or has expired."],
  ["ERR_INVALID_CURRENCY", "Unsupported or invalid currency code."],
  ["ERR_INVALID_INPUT", "Please check the provided details and try again."],
  ["ERR_UNKNOWN", "An unexpected error occurred."],
]);

/** Resolve a customer-facing message for an ErrorCode with safe fallback. */
export function getErrorMessage(code: ErrorCode): string {
  return ERROR_MESSAGES.get(code) ?? "An unexpected error occurred.";
}
