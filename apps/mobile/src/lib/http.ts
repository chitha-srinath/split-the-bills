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

/** Runs a request, giving up after TIMEOUT_MS. No reply, for any reason, becomes OFFLINE_TEXT. */
export async function withTimeout<T>(request: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), TIMEOUT_MS);
  try {
    return await request(abort.signal);
  } catch (cause) {
    throw new Error(OFFLINE_TEXT, { cause });
  } finally {
    clearTimeout(timer);
  }
}

/** Callers pass pre-serialized JSON bodies. Every error reply becomes an ApiError. */
export async function requestJson<T>(
  path: string,
  { method = "GET", body }: { method?: string; body?: string } = {},
): Promise<T> {
  const { response, text } = await withTimeout(async (signal) => {
    const response = await fetch(`${WEB_ORIGIN}${path}`, {
      method,
      body,
      credentials: "include",
      signal,
      headers: {
        ...appHeaders,
        Accept: "application/json",
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      },
    });
    return { response, text: await response.text() };
  });
  reportUnauthorized(response.status);
  return readReply<T>(response, text);
}
