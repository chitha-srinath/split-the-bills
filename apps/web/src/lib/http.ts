import { getApiBaseUrl } from "./api-base";

export interface ApiValidationIssue {
  path: string;
  message: string;
}

export class ApiError extends Error {
  readonly status: number;
  readonly issues?: ApiValidationIssue[];

  constructor(message: string, status: number, issues?: ApiValidationIssue[]) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.issues = issues;
  }
}

function isValidationIssue(value: unknown): value is ApiValidationIssue {
  return (
    typeof value === "object" &&
    value !== null &&
    "path" in value &&
    "message" in value &&
    typeof value.path === "string" &&
    typeof value.message === "string"
  );
}

function extractErrorDetails(data: unknown): {
  message?: string;
  issues?: ApiValidationIssue[];
} {
  if (typeof data !== "object" || data === null) {
    return {};
  }
  const errorValue = "error" in data ? data.error : undefined;
  const messageValue = "message" in data ? data.message : undefined;
  const message =
    typeof errorValue === "string" && errorValue.trim().length > 0
      ? errorValue
      : typeof messageValue === "string" && messageValue.trim().length > 0
        ? messageValue
        : undefined;
  const issuesValue = "issues" in data ? data.issues : undefined;
  const issues = Array.isArray(issuesValue) ? issuesValue.filter(isValidationIssue) : undefined;
  return {
    message,
    issues: issues && issues.length > 0 ? issues : undefined,
  };
}

export const SIGNED_OUT_EVENT = "splinzu:signed-out";

/** A 401 means this device's session ended elsewhere: the app root re-checks it and opens the login page. */
export function reportUnauthorized(status: number | undefined) {
  if (status === 401) window.dispatchEvent(new Event(SIGNED_OUT_EVENT));
}

/** Callers pass pre-serialized JSON bodies. Every error reply becomes an ApiError. */
export async function requestJson<T>(
  path: string,
  { method = "GET", body }: { method?: string; body?: string } = {},
): Promise<T> {
  let response: Response;
  let text: string;
  try {
    response = await fetch(`${getApiBaseUrl()}${path}`, {
      method,
      body,
      credentials: "include",
      headers: {
        Accept: "application/json",
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      },
    });
    text = await response.text();
  } catch (cause) {
    throw new Error("Could not reach Splinzu. Check your connection and try again", { cause });
  }
  let data: unknown;
  try {
    data = text ? JSON.parse(text) : undefined;
  } catch (cause) {
    // A proxy's error page is still an error reply; a page instead of data is not a success.
    if (response.ok) throw new Error("Splinzu sent an unreadable reply. Try again.", { cause });
  }
  if (response.ok) return data as T;
  const { status, statusText } = response;
  reportUnauthorized(status);
  const { message, issues } = extractErrorDetails(data);
  const fallback = statusText
    ? `Request failed (${status} ${statusText})`
    : `Request failed with status ${status}`;
  throw new ApiError(message ?? fallback, status, issues);
}
