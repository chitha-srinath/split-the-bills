import {
  convertCurrency,
  geoCurrency,
  type Bill,
  type CreateBillInput,
  type CreateGroupInput,
  type FriendPerson,
  type FriendLookup,
  type FriendsResponse,
  type GroupDetail,
  type MemberLink,
  type NotificationsResponse,
  type PhotoUpload,
  type GroupSummary,
  type ProfileResponse,
  type SettleBillInput,
  type ShareBillInput,
  type SupportedCurrencyCode,
  type UpdateProfileInput,
} from "@bill-splitter/core";
import {
  QueryClient,
  queryOptions,
  skipToken,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query";
import { File } from "expo-file-system";
import { WEB_ORIGIN } from "./config";
import { ApiError, requestJson } from "./http";
import { photoDataUrl } from "./image";
import { showToast } from "./toast";

// The app's copy of apps/web/src/lib/api-client.ts; both follow the types in packages/core.

export const queryClient = new QueryClient({
  defaultOptions: {
    // "always": offline, a request fails at once and says so. It is never queued to run later.
    queries: { staleTime: 30_000, retry: false, networkMode: "always" },
    mutations: { networkMode: "always" },
  },
});

function normalizeOptionalString(value: string | null | undefined): string | null {
  if (typeof value !== "string") {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

async function requestNoContent(
  apiPath: string,
  init: { method: string; body?: string },
): Promise<void> {
  await requestJson<unknown>(apiPath, init);
}

/** `includeShared` adds the bills others filed in groups shared with you; your name there comes from `selfAliasesFor`. */
export function billsQueryOptions(
  userId: string | null | undefined,
  { includeShared = false } = {},
) {
  const normalizedUserId = normalizeOptionalString(userId);
  return queryOptions({
    queryKey: ["bills", normalizedUserId, ...(includeShared ? ["with-shared"] : [])] as const,
    queryFn: normalizedUserId
      ? async () => {
          const payload = await requestJson<{ bills: Bill[] }>(
            includeShared ? "/api/bills?include=shared" : "/api/bills",
          );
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
    // Until the new currency's totals arrive, shows the old ones converted at the API's own rates.
    placeholderData: (previous, previousQuery) => {
      const [, , previousUserId, from] = previousQuery?.queryKey ?? [];
      if (!from || !currency || previousUserId !== normalizedUserId) return undefined;
      return previous?.map((group) => ({
        ...group,
        totalSpendDisplay: convertCurrency(group.totalSpendDisplay, from, currency),
        netBalanceDisplay: convertCurrency(group.netBalanceDisplay, from, currency),
      }));
    },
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
    // The currency is only used when this request creates the profile (first Google or email-code sign-in).
    queryFn: normalizedUserId
      ? () => requestJson<ProfileResponse>(`/api/profile?currency=${geoCurrency()}`)
      : skipToken,
  });
}

/**
 * Repeat calls while one is in flight (double-click, Enter spam) share that one request. Buttons
 * also disable on isPending, but that state lands a tick after the click, so it can't stop a fast double-click.
 * shortcut: one lock per mutation for the whole app, fine while only one form of each is mounted.
 */
export function singleFlight<V, R>(fn: (variables: V) => Promise<R>) {
  let inflight: Promise<R> | null = null;
  return (variables: V) =>
    (inflight ??= fn(variables).finally(() => {
      inflight = null;
    }));
}

const postGroup = singleFlight((group: CreateGroupInput) =>
  requestJson<GroupSummary>("/api/groups", {
    method: "POST",
    body: JSON.stringify(group),
  }),
);

export function useCreateGroup() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: postGroup,
    onSuccess: () => {
      showToast("Group created");
      return client.invalidateQueries({ queryKey: ["groups"] });
    },
  });
}

const postBill = singleFlight((input: CreateBillInput) =>
  requestJson<Bill>("/api/bills", {
    method: "POST",
    body: JSON.stringify(input),
  }),
);

export const useCreateBill = () => useBillMutation(postBill);

export function billQueryOptions(userId: string | null | undefined, billId?: string) {
  const normalizedUserId = normalizeOptionalString(userId);
  const id = normalizeOptionalString(billId);
  return queryOptions({
    queryKey: ["bills", normalizedUserId, "detail", id] as const,
    queryFn:
      normalizedUserId && id
        ? () => requestJson<Bill>(`/api/bills/${encodeURIComponent(id)}`)
        : skipToken,
    // Fills the edit form once, so never from a kept copy: saving it would undo a newer change
    // made on another device.
    gcTime: 0,
  });
}

/** Bill writes change balances everywhere: lists, groups, and the bill itself. */
function useBillMutation<TVariables, TResult = Bill>(
  mutationFn: (variables: TVariables) => Promise<TResult>,
  successToast?: string,
) {
  const client = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: () => {
      if (successToast) showToast(successToast);
      return Promise.all([
        client.invalidateQueries({ queryKey: ["bills"] }),
        client.invalidateQueries({ queryKey: ["groups"] }),
      ]);
    },
  });
}

const putBill = singleFlight(({ billId, input }: { billId: string; input: CreateBillInput }) =>
  requestJson<Bill>(`/api/bills/${encodeURIComponent(billId)}`, {
    method: "PUT",
    body: JSON.stringify(input),
  }),
);

export const useUpdateBill = () => useBillMutation(putBill);

const deleteBill = singleFlight((billId: string) =>
  requestJson<{ success: boolean }>(`/api/bills/${encodeURIComponent(billId)}`, {
    method: "DELETE",
  }),
);

export const useDeleteBill = () => useBillMutation(deleteBill, "Bill deleted");

/** Sends a photo file straight to photo storage. No cookies: storage is another site. */
async function uploadPhoto({ url, fields }: PhotoUpload, uri: string): Promise<void> {
  const form = new FormData();
  for (const [name, value] of Object.entries(fields)) form.append(name, value);
  form.append("file", new File(uri));
  const response = await fetch(url, { method: "POST", body: form, credentials: "omit" });
  if (!response.ok) throw new Error(`The photo didn't upload (${response.status}). Try again.`);
}

async function addBillPhoto({ billId, uri }: { billId: string; uri: string }) {
  const photos = `/api/bills/${encodeURIComponent(billId)}/photos`;
  const started = await requestJson<{ photoId: string; upload: PhotoUpload } | { upload: null }>(
    `${photos}/upload`,
    // An empty JSON body: Fastify rejects a POST that declares a type but sends no body.
    { method: "POST", body: "{}" },
  );
  if (!started.upload)
    return requestJson<Bill>(photos, {
      method: "POST",
      body: JSON.stringify({ dataUrl: await photoDataUrl(uri) }),
    });
  await uploadPhoto(started.upload, uri);
  return requestJson<Bill>(`${photos}/${started.photoId}`, { method: "PUT", body: "{}" });
}

export const useAddBillPhoto = () => useBillMutation(addBillPhoto);

export const useRemoveBillPhoto = () =>
  useBillMutation(({ billId, photoId }: { billId: string; photoId: string }) =>
    requestJson<Bill>(
      `/api/bills/${encodeURIComponent(billId)}/photos/${encodeURIComponent(photoId)}`,
      { method: "DELETE" },
    ),
  );

/** A receipt photo's address; the API checks access, then sends the photo or redirects to it. */
export const billPhotoUrl = (billId: string, photoId: string) =>
  `${WEB_ORIGIN}/api/bills/${encodeURIComponent(billId)}/photos/${encodeURIComponent(photoId)}`;

export interface SettleBillVariables extends SettleBillInput {
  billId: string;
}

export const useSettleBill = () =>
  useBillMutation(({ billId, ...input }: SettleBillVariables) =>
    requestJson<Bill>(`/api/bills/${encodeURIComponent(billId)}/settle`, {
      method: "PATCH",
      body: JSON.stringify(input satisfies SettleBillInput),
    }),
  );

export interface ShareBillVariables extends ShareBillInput {
  billId: string;
}

export const useShareBill = () =>
  useBillMutation(({ billId, enabled }: ShareBillVariables) =>
    requestJson<Bill>(`/api/bills/${encodeURIComponent(billId)}/share`, {
      method: "POST",
      body: JSON.stringify({ enabled } satisfies ShareBillInput),
    }),
  );

export function useUpdateProfile() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async ({ photoUri, ...input }: UpdateProfileInput & { photoUri?: string }) => {
      // A new photo is only ever saved on its own.
      if (photoUri) {
        const { upload } = await requestJson<{ upload: PhotoUpload | null }>(
          "/api/profile/avatar/upload",
          { method: "POST", body: "{}" },
        );
        if (upload) {
          await uploadPhoto(upload, photoUri);
          return requestJson<ProfileResponse>("/api/profile/avatar", { method: "PUT", body: "{}" });
        }
        input.avatar = await photoDataUrl(photoUri);
      }
      return requestJson<ProfileResponse>("/api/profile", {
        method: "PATCH",
        body: JSON.stringify(input),
      });
    },
    onSuccess: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: ["profile"] }),
        client.invalidateQueries({ queryKey: ["groups"] }),
      ]);
    },
  });
}

export function friendsQueryOptions(userId: string | null | undefined) {
  const normalizedUserId = normalizeOptionalString(userId);
  return queryOptions({
    queryKey: ["friends", normalizedUserId] as const,
    queryFn: normalizedUserId ? () => requestJson<FriendsResponse>("/api/friends") : skipToken,
  });
}

/** Polled: there is no push channel, so new notifications show up within 30 seconds. */
export function notificationsQueryOptions(userId: string | null | undefined) {
  const normalizedUserId = normalizeOptionalString(userId);
  return queryOptions({
    queryKey: ["notifications", normalizedUserId] as const,
    queryFn: normalizedUserId
      ? () => requestJson<NotificationsResponse>("/api/notifications")
      : skipToken,
    refetchInterval: 30_000,
  });
}

const isGone = (error: unknown) => error instanceof ApiError && error.status === 404;

/** Why answering a friend request failed. */
export const requestErrorText = (error: Error) =>
  isGone(error) ? "This request is no longer open." : error.message;

/** Friend changes can also change groups (shared access) and notifications. */
function useFriendsMutation<TVariables, TResult>(
  mutationFn: (variables: TVariables) => Promise<TResult>,
) {
  const client = useQueryClient();
  const refresh = () => {
    // Look people up afresh next time. Not refetched now: each lookup spends the hourly budget.
    void client.invalidateQueries({ queryKey: ["friend-lookup"], refetchType: "none" });
    return Promise.all(
      ["friends", "groups", "notifications"].map((key) =>
        client.invalidateQueries({ queryKey: [key] }),
      ),
    );
  };
  return useMutation({
    mutationFn,
    onSuccess: refresh,
    // Gone on the server (a request taken back, say): stop showing it.
    onError: (error) => (isGone(error) ? refresh() : undefined),
  });
}

export type AddFriendResult =
  | { status: "requested" | "accepted"; friend: FriendPerson }
  | { status: "invited" };

export const useAddFriend = () =>
  useFriendsMutation((query: string) =>
    requestJson<AddFriendResult>("/api/friends", {
      method: "POST",
      body: JSON.stringify({ query }),
    }),
  );

export const useAcceptFriend = () =>
  useFriendsMutation((id: string) =>
    requestJson<{ status: string }>(`/api/friends/${encodeURIComponent(id)}/accept`, {
      method: "POST",
      // An empty JSON body: Fastify rejects a POST that declares a type but sends no body.
      body: "{}",
    }),
  );

export const useRemoveFriend = () =>
  useFriendsMutation((id: string) =>
    requestNoContent(`/api/friends/${encodeURIComponent(id)}`, { method: "DELETE" }),
  );

/** Gives a friend access to your group; only the group's creator can. */
export const useLinkGroupMember = () =>
  useFriendsMutation(({ groupId, ...link }: { groupId: string } & MemberLink) =>
    requestJson<{ memberLinks: MemberLink[] }>(
      `/api/groups/${encodeURIComponent(groupId)}/members`,
      { method: "POST", body: JSON.stringify(link) },
    ),
  );

/** Owner removes a friend's access; passing your own id leaves a shared group. */
export const useUnlinkGroupMember = () =>
  useFriendsMutation(({ groupId, userId }: { groupId: string; userId: string }) =>
    requestNoContent(
      `/api/groups/${encodeURIComponent(groupId)}/members/${encodeURIComponent(userId)}`,
      { method: "DELETE" },
    ),
  );

/** `before` (ISO time) limits marking to notifications the user has actually seen. */
export function useMarkNotificationsRead() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: { ids?: string[]; before?: string }) =>
      requestNoContent("/api/notifications/read", { method: "POST", body: JSON.stringify(body) }),
    onSuccess: () => client.invalidateQueries({ queryKey: ["notifications"] }),
  });
}

/** Every bill you added, fresh from the server: did a save that got no reply go through? */
export const fetchOwnBills = async () => (await requestJson<{ bills: Bill[] }>("/api/bills")).bills;

/** What adding an @handle or email would do; each lookup spends one of the hourly friend lookups. */
export function friendLookupQueryOptions(query: string) {
  const q = query.trim();
  return queryOptions({
    queryKey: ["friend-lookup", q] as const,
    queryFn:
      q.length >= 2
        ? () => requestJson<FriendLookup>(`/api/friends/lookup?q=${encodeURIComponent(q)}`)
        : skipToken,
    retry: false,
    staleTime: 60_000,
  });
}
