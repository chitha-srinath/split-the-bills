import { readReply } from "@bill-splitter/core";
import { Platform } from "react-native";
import { WEB_ORIGIN } from "./config";

export { ApiError } from "@bill-splitter/core";

export const OFFLINE_TEXT = "Couldn't reach Splinzu. Check your connection and try again.";

// The free server sleeps when idle and can take most of a minute to wake up.
export const TIMEOUT_MS = 90_000;

export const appHeaders = {
  // The login API refuses requests that carry a cookie but don't say where they come from.
  Origin: WEB_ORIGIN,
  // Read by describeUserAgent for the "Active sessions" list. No app version: a changed name
  // would look like a new device and send a "new sign-in" email after every update.
  "User-Agent": Platform.OS === "ios" ? "Splinzu (iPhone)" : "Splinzu (Linux; Android; Mobile)",
};

let onSignedOut: () => void = () => {};
/** The app root re-checks the session when any request says this device is signed out. */
export const setSignedOutHandler = (handler: () => void) => {
  onSignedOut = handler;
};
export const reportUnauthorized = (status: number | undefined) => {
  if (status === 401) onSignedOut();
};

/** Callers pass pre-serialized JSON bodies. Every error reply becomes an ApiError. */
export async function requestJson<T>(
  path: string,
  { method = "GET", body }: { method?: string; body?: string } = {},
): Promise<T> {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), TIMEOUT_MS);
  let response: Response;
  let text: string;
  try {
    response = await fetch(`${WEB_ORIGIN}${path}`, {
      method,
      body,
      credentials: "include",
      signal: abort.signal,
      headers: {
        ...appHeaders,
        Accept: "application/json",
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      },
    });
    text = await response.text();
  } catch (cause) {
    throw new Error(OFFLINE_TEXT, { cause });
  } finally {
    clearTimeout(timer);
  }
  reportUnauthorized(response.status);
  return readReply<T>(response, text);
}
