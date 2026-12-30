import { getApiBaseUrl } from "./api-base";

export class ApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

function errorMessage(data: unknown): string | undefined {
  if (typeof data !== "object" || data === null) return undefined;
  const errorValue = "error" in data ? data.error : undefined;
  const messageValue = "message" in data ? data.message : undefined;
  return typeof errorValue === "string" && errorValue.trim().length > 0
    ? errorValue
    : typeof messageValue === "string" && messageValue.trim().length > 0
      ? messageValue
      : undefined;
}

// The free server sleeps when idle and can take most of a minute to wake up.
const TIMEOUT_MS = 90_000;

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
      signal: AbortSignal.timeout(TIMEOUT_MS),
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
  const fallback = statusText
    ? `Request failed (${status} ${statusText})`
    : `Request failed with status ${status}`;
  throw new ApiError(errorMessage(data) ?? fallback, status);
}
