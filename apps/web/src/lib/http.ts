import axios, { AxiosError } from "axios";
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

/** Shared axios instance; the fetch adapter keeps requests going through globalThis.fetch (tests mock it). */
export const http = axios.create({
  adapter: "fetch",
  withCredentials: true,
  headers: { Accept: "application/json" },
});

// Request: resolve the base URL per request. No configured API URL means same origin; it must be
// absolute because axios builds a `new Request(url)`.
http.interceptors.request.use((config) => {
  config.baseURL = getApiBaseUrl() || window.location.origin;
  return config;
});

// Response: unwrap nothing on success; turn every failure into an ApiError.
http.interceptors.response.use(undefined, (error: unknown) => {
  if (error instanceof AxiosError && error.code === AxiosError.ERR_NETWORK)
    return Promise.reject(
      new Error("Could not reach Splinzu. Check your connection and try again", { cause: error }),
    );
  if (!(error instanceof AxiosError) || !error.response) {
    return Promise.reject(error);
  }
  const { status, statusText, data } = error.response;
  const fallbackMessage = statusText
    ? `Request failed (${status} ${statusText})`
    : `Request failed with status ${status}`;
  const { message, issues } = extractErrorDetails(data);
  return Promise.reject(new ApiError(message ?? fallbackMessage, status, issues));
});
