import { readReply } from "@bill-splitter/core";
import { getApiBaseUrl } from "./api-base";

export { ApiError } from "@bill-splitter/core";

// The free server sleeps when idle and can take most of a minute to wake up.
export const TIMEOUT_MS = 90_000;

export const OFFLINE_TEXT = "Could not reach Splinzu. Check your connection and try again";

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
    throw new Error(OFFLINE_TEXT, { cause });
  }
  reportUnauthorized(response.status);
  return readReply<T>(response, text);
}
