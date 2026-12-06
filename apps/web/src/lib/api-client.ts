import {
  QueryClient,
  queryOptions,
  skipToken,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query";
import type {
  Bill,
  CreateBillInput,
  CreateGroupInput,
  GroupDetail,
  GroupSummary,
  ProfileResponse,
  PublicBillSummary,
  SettleBillInput,
  ShareBillInput,
  SupportedCurrencyCode,
  UpdateProfileInput,
} from "@bill-splitter/core";
import { getApiBaseUrl } from "./api-base";

/** Sole production QueryClient singleton consumed by the app root provider and cache mutations. */
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      retry: false,
    },
  },
});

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

function normalizeOptionalString(value: string | null | undefined): string | null {
  if (typeof value !== "string") {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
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

async function parseErrorResponse(response: Response): Promise<ApiError> {
  const fallbackMessage = response.statusText
    ? `Request failed (${response.status} ${response.statusText})`
    : `Request failed with status ${response.status}`;

  try {
    const body: unknown = await response.json();
    const { message, issues } = extractErrorDetails(body);
    return new ApiError(message ?? fallbackMessage, response.status, issues);
  } catch {
    return new ApiError(fallbackMessage, response.status);
  }
}

function buildJsonHeaders(initHeaders?: HeadersInit, hasBody = false): Record<string, string> {
  const result: Record<string, string> = {};
  if (initHeaders instanceof Headers) {
    for (const [key, value] of initHeaders.entries()) {
      result[key] = value;
    }
  } else if (Array.isArray(initHeaders)) {
    for (const [key, value] of initHeaders) {
      result[key] = value;
    }
  } else if (initHeaders) {
    Object.assign(result, initHeaders);
  }

  const hasHeader = (target: string) =>
    Object.keys(result).some((key) => key.toLowerCase() === target.toLowerCase());

  if (!hasHeader("Accept")) {
    result.Accept = "application/json";
  }
  if (hasBody && !hasHeader("Content-Type")) {
    result["Content-Type"] = "application/json";
  }

  return result;
}

async function requestJson<T>(apiPath: string, init: RequestInit = {}): Promise<T> {
  const url = `${getApiBaseUrl()}${apiPath}`;
  const headers = buildJsonHeaders(init.headers, init.body !== undefined);

  const response = await fetch(url, {
    ...init,
    credentials: "include",
    headers,
  });

  if (!response.ok) {
    throw await parseErrorResponse(response);
  }

  const payload: T = await response.json();
  return payload;
}

export function billsQueryOptions(userId: string | null | undefined) {
  const normalizedUserId = normalizeOptionalString(userId);
  return queryOptions({
    queryKey: ["bills", normalizedUserId] as const,
    queryFn: normalizedUserId
      ? async () => {
          const payload = await requestJson<{ bills: Bill[] }>("/api/bills");
          return payload.bills;
        }
      : skipToken,
  });
}

export function groupsQueryOptions(
  userId: string | null | undefined,
  currency?: SupportedCurrencyCode,
) {
  const normalizedUserId = normalizeOptionalString(userId);
  const query = currency ? `?currency=${encodeURIComponent(currency)}` : "";
  return queryOptions({
    queryKey: ["groups", "list", normalizedUserId, currency ?? null] as const,
    queryFn: normalizedUserId
      ? () => requestJson<GroupSummary[]>(`/api/groups${query}`)
      : skipToken,
  });
}

export function groupQueryOptions(
  userId: string | null | undefined,
  groupId?: string,
  currency?: SupportedCurrencyCode,
) {
  const normalizedUserId = normalizeOptionalString(userId);
  const normalizedGroupId = normalizeOptionalString(groupId);
  const query = currency ? `?currency=${encodeURIComponent(currency)}` : "";
  return queryOptions({
    queryKey: ["groups", "detail", normalizedUserId, normalizedGroupId, currency ?? null] as const,
    queryFn:
      normalizedUserId && normalizedGroupId
        ? () =>
            requestJson<GroupDetail>(`/api/groups/${encodeURIComponent(normalizedGroupId)}${query}`)
        : skipToken,
  });
}

export function profileQueryOptions(userId: string | null | undefined) {
  const normalizedUserId = normalizeOptionalString(userId);
  return queryOptions({
    queryKey: ["profile", normalizedUserId] as const,
    queryFn: normalizedUserId ? () => requestJson<ProfileResponse>("/api/profile") : skipToken,
  });
}

export function sharedBillQueryOptions(token?: string) {
  const normalizedToken = normalizeOptionalString(token);
  return queryOptions({
    queryKey: ["shared", normalizedToken] as const,
    queryFn: normalizedToken
      ? () => requestJson<PublicBillSummary>(`/api/shared/${encodeURIComponent(normalizedToken)}`)
      : skipToken,
  });
}

export function useCreateGroup() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (group: CreateGroupInput) =>
      requestJson<GroupSummary>("/api/groups", {
        method: "POST",
        body: JSON.stringify(group),
      }),
    onSuccess: () => client.invalidateQueries({ queryKey: ["groups"] }),
  });
}

export function useCreateBill() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateBillInput) =>
      requestJson<Bill>("/api/bills", {
        method: "POST",
        body: JSON.stringify(input),
      }),
    onSuccess: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: ["bills"] }),
        client.invalidateQueries({ queryKey: ["groups"] }),
      ]);
    },
  });
}

export interface SettleBillVariables extends SettleBillInput {
  billId: string;
}

export function useSettleBill() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ billId, participant, settled }: SettleBillVariables) =>
      requestJson<Bill>(`/api/bills/${encodeURIComponent(billId)}/settle`, {
        method: "PATCH",
        body: JSON.stringify({ participant, settled } satisfies SettleBillInput),
      }),
    onSuccess: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: ["bills"] }),
        client.invalidateQueries({ queryKey: ["groups"] }),
      ]);
    },
  });
}

export interface ShareBillVariables extends ShareBillInput {
  billId: string;
}

export function useShareBill() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ billId, enabled, rotate }: ShareBillVariables) => {
      const payload: ShareBillInput = rotate !== undefined ? { enabled, rotate } : { enabled };
      return requestJson<Bill>(`/api/bills/${encodeURIComponent(billId)}/share`, {
        method: "POST",
        body: JSON.stringify(payload),
      });
    },
    onSuccess: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: ["bills"] }),
        client.invalidateQueries({ queryKey: ["groups"] }),
      ]);
    },
  });
}

export function useUpdateProfile() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: UpdateProfileInput) =>
      requestJson<ProfileResponse>("/api/profile", {
        method: "PATCH",
        body: JSON.stringify(input),
      }),
    onSuccess: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: ["profile"] }),
        client.invalidateQueries({ queryKey: ["groups"] }),
      ]);
    },
  });
}
