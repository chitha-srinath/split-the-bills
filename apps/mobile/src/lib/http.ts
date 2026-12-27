import { Platform } from "react-native";
import { WEB_ORIGIN } from "./config";

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

/** The request got no reply, so the server may or may not have done it. */
export class NoReplyError extends Error {}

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

const textField = (data: unknown, key: string) => {
  const value = typeof data === "object" && data !== null ? Reflect.get(data, key) : undefined;
  return typeof value === "string" && value.trim() ? value : undefined;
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
    throw new NoReplyError(OFFLINE_TEXT, { cause });
  } finally {
    clearTimeout(timer);
  }
  let data: unknown;
  try {
    data = text ? JSON.parse(text) : undefined;
  } catch (cause) {
    if (response.ok)
      throw new NoReplyError("Splinzu sent an unreadable reply. Try again.", { cause });
  }
  if (response.ok) return data as T;
  reportUnauthorized(response.status);
  throw new ApiError(
    textField(data, "error") ??
      textField(data, "message") ??
      `Request failed with status ${response.status}`,
    response.status,
  );
}
