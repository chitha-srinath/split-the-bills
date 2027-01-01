export class ApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

const textField = (data: unknown, key: string) => {
  const value = typeof data === "object" && data !== null ? Reflect.get(data, key) : undefined;
  return typeof value === "string" && value.trim() ? value : undefined;
};

/** The data in a server reply. Every error reply becomes an ApiError. */
export function readReply<T>(
  { ok, status, statusText }: { ok: boolean; status: number; statusText?: string },
  text: string,
): T {
  let data: unknown;
  try {
    data = text ? JSON.parse(text) : undefined;
  } catch (cause) {
    // A proxy's error page is still an error reply; a page instead of data is not a success.
    if (ok) throw new Error("Splinzu sent an unreadable reply. Try again.", { cause });
  }
  if (ok) return data as T;
  throw new ApiError(
    textField(data, "error") ??
      textField(data, "message") ??
      (statusText
        ? `Request failed (${status} ${statusText})`
        : `Request failed with status ${status}`),
    status,
  );
}
