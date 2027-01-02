// React Compiler moves small functions out of the hooks below to the top of the file, where what
// createApi was given (requestJson and the rest) does not exist.
"use no memo";

import type * as ReactQuery from "@tanstack/react-query";
import { geoCurrency } from "./geo-currency.js";
import { ApiError } from "./http-reply.js";
import type {
  CreateBillInput,
  SettleBillInput,
  ShareBillInput,
  UpdateProfileInput,
} from "./schemas.js";
import type {
  Bill,
  CreateGroupInput,
  FriendPerson,
  FriendLookup,
  FriendsResponse,
  GroupDetail,
  MemberLink,
  NotificationsResponse,
  PhotoUpload,
  GroupSummary,
  ProfileResponse,
  SupportedCurrencyCode,
} from "./types.js";
import { convertCurrency } from "./utils.js";

export interface SettleBillVariables extends SettleBillInput {
  billId: string;
}

export interface ShareBillVariables extends ShareBillInput {
  billId: string;
}

export type AddFriendResult =
  | { status: "requested" | "accepted"; friend: FriendPerson }
  | { status: "invited" };

function normalizeOptionalString(value: string | null | undefined): string | null {
  if (typeof value !== "string") {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * Repeats of a request still in flight (double-click, Enter spam) share it; a different one is sent.
 * Buttons also disable on isPending, but that state lands a tick after the click, so it can't stop
 * a fast double-click.
 */
export function singleFlight<V, R>(fn: (variables: V) => Promise<R>) {
  const inflight = new Map<string, Promise<R>>();
  return (variables: V) => {
    const key = JSON.stringify(variables);
    const running = inflight.get(key);
    if (running) return running;
    const request = fn(variables).finally(() => inflight.delete(key));
    inflight.set(key, request);
    return request;
  };
}

/** What differs between the website and the phone app. */
export interface ApiPlatform {
  /** The app's own React Query. Imported here it could be a second copy, which can't see the app's cache. */
  query: Pick<typeof ReactQuery, "queryOptions" | "skipToken" | "useMutation" | "useQueryClient">;
  requestJson: <T>(path: string, init?: { method?: string; body?: string }) => Promise<T>;
  /** An `errorTitle` makes it an error message. */
  showToast: (
    message: string,
    action?: { label: string; onClick: () => void },
    errorTitle?: string,
  ) => void;
  dismissToast: () => void;
  /** Sends a photo straight to photo storage. A photo is a data URL on the web, a file address on a phone. */
  uploadPhoto: (upload: PhotoUpload, photo: string) => Promise<void>;
  photoDataUrl: (photo: string) => string | Promise<string>;
}

/** Every API call both apps make, and what each one refreshes on screen. */
export function createApi({
  query: reactQuery,
  requestJson,
  showToast,
  dismissToast,
  uploadPhoto,
  photoDataUrl,
}: ApiPlatform) {
  const { queryOptions, useMutation, useQueryClient } = reactQuery;
  // Destructured, it would lose its own type and count as any symbol.
  const skipToken: ReactQuery.SkipToken = reactQuery.skipToken;

  async function requestNoContent(
    apiPath: string,
    init: { method: string; body?: string },
  ): Promise<void> {
    await requestJson<unknown>(apiPath, init);
  }

  /** `includeShared` adds the bills others filed in groups shared with you; your name there comes from `selfAliasesFor`. */
  function billsQueryOptions(userId: string | null | undefined, { includeShared = false } = {}) {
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

  function groupsQueryOptions(userId: string | null | undefined, currency?: SupportedCurrencyCode) {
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

  function groupQueryOptions(
    userId: string | null | undefined,
    groupId?: string,
    currency?: SupportedCurrencyCode,
  ) {
    const normalizedUserId = normalizeOptionalString(userId);
    const normalizedGroupId = normalizeOptionalString(groupId);
    const query = currency ? `?currency=${encodeURIComponent(currency)}` : "";
    return queryOptions({
      queryKey: [
        "groups",
        "detail",
        normalizedUserId,
        normalizedGroupId,
        currency ?? null,
      ] as const,
      queryFn:
        normalizedUserId && normalizedGroupId
          ? () =>
              requestJson<GroupDetail>(
                `/api/groups/${encodeURIComponent(normalizedGroupId)}${query}`,
              )
          : skipToken,
    });
  }

  function profileQueryOptions(userId: string | null | undefined) {
    const normalizedUserId = normalizeOptionalString(userId);
    return queryOptions({
      queryKey: ["profile", normalizedUserId] as const,
      // The currency is only used when this request creates the profile (first Google or email-code sign-in).
      queryFn: normalizedUserId
        ? () => requestJson<ProfileResponse>(`/api/profile?currency=${geoCurrency()}`)
        : skipToken,
    });
  }

  const postGroup = singleFlight((group: CreateGroupInput) =>
    requestJson<GroupSummary>("/api/groups", {
      method: "POST",
      body: JSON.stringify(group),
    }),
  );

  function useCreateGroup() {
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

  const useCreateBill = () => useBillMutation(postBill);

  function billQueryOptions(userId: string | null | undefined, billId?: string) {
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

  const useUpdateBill = () => useBillMutation(putBill);

  const deleteBill = singleFlight((billId: string) =>
    requestJson<{ success: boolean }>(`/api/bills/${encodeURIComponent(billId)}`, {
      method: "DELETE",
    }),
  );

  const useDeleteBill = () => useBillMutation(deleteBill, "Bill deleted");

  async function addBillPhoto({ billId, photo }: { billId: string; photo: string }) {
    const photos = `/api/bills/${encodeURIComponent(billId)}/photos`;
    const started = await requestJson<{ photoId: string; upload: PhotoUpload } | { upload: null }>(
      `${photos}/upload`,
      // An empty JSON body: Fastify rejects a POST that declares a type but sends no body.
      { method: "POST", body: "{}" },
    );
    if (!started.upload)
      return requestJson<Bill>(photos, {
        method: "POST",
        body: JSON.stringify({ dataUrl: await photoDataUrl(photo) }),
      });
    await uploadPhoto(started.upload, photo);
    return requestJson<Bill>(`${photos}/${started.photoId}`, { method: "PUT", body: "{}" });
  }

  const useAddBillPhoto = () => useBillMutation(addBillPhoto);

  const useRemoveBillPhoto = () =>
    useBillMutation(({ billId, photoId }: { billId: string; photoId: string }) =>
      requestJson<Bill>(
        `/api/bills/${encodeURIComponent(billId)}/photos/${encodeURIComponent(photoId)}`,
        { method: "DELETE" },
      ),
    );

  const useSettleBill = () =>
    useBillMutation(({ billId, ...input }: SettleBillVariables) =>
      requestJson<Bill>(`/api/bills/${encodeURIComponent(billId)}/settle`, {
        method: "PATCH",
        body: JSON.stringify(input satisfies SettleBillInput),
      }),
    );

  /** Marks a share as paid (with Undo) or unpaid, and says how it went in the toast. */
  function useSettle() {
    const client = useQueryClient();
    const mutation = useSettleBill();
    const settle = (share: SettleBillVariables) => {
      // An error from an earlier try stays until dismissed.
      dismissToast();
      // mutateAsync: Undo must still report after the user has left the page it was settled on.
      void mutation.mutateAsync(share).then(
        () => {
          if (share.settled)
            showToast("Marked as paid", {
              label: "Undo",
              onClick: () => settle({ ...share, settled: false }),
            });
        },
        (error: Error) => {
          const title = share.settled ? "Settle failed" : "Undo failed";
          if (error instanceof ApiError && error.status < 500) {
            // The bill was edited or deleted elsewhere: show it as it is now. Retrying can't help.
            for (const queryKey of [["bills"], ["groups"]])
              void client.invalidateQueries({ queryKey });
            return showToast(error.message, undefined, title);
          }
          showToast(
            `Could not ${share.settled ? "settle" : "reopen"} this bill. Check your connection.`,
            { label: "Retry", onClick: () => settle(share) },
            title,
          );
        },
      );
    };
    return { settle, settling: mutation.isPending };
  }

  const useShareBill = () =>
    useBillMutation(({ billId, enabled }: ShareBillVariables) =>
      requestJson<Bill>(`/api/bills/${encodeURIComponent(billId)}/share`, {
        method: "POST",
        body: JSON.stringify({ enabled } satisfies ShareBillInput),
      }),
    );

  function useUpdateProfile() {
    const client = useQueryClient();
    return useMutation({
      mutationFn: async (input: UpdateProfileInput) => {
        // A new photo is only ever saved on its own.
        if (input.avatar) {
          const { upload } = await requestJson<{ upload: PhotoUpload | null }>(
            "/api/profile/avatar/upload",
            { method: "POST", body: "{}" },
          );
          if (upload) {
            await uploadPhoto(upload, input.avatar);
            return requestJson<ProfileResponse>("/api/profile/avatar", {
              method: "PUT",
              body: "{}",
            });
          }
          input = { ...input, avatar: await photoDataUrl(input.avatar) };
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

  function friendsQueryOptions(userId: string | null | undefined) {
    const normalizedUserId = normalizeOptionalString(userId);
    return queryOptions({
      queryKey: ["friends", normalizedUserId] as const,
      queryFn: normalizedUserId ? () => requestJson<FriendsResponse>("/api/friends") : skipToken,
    });
  }

  /** Polled: there is no push channel, so new notifications show up within 30 seconds. */
  function notificationsQueryOptions(userId: string | null | undefined) {
    const normalizedUserId = normalizeOptionalString(userId);
    return queryOptions({
      queryKey: ["notifications", normalizedUserId] as const,
      queryFn: normalizedUserId
        ? () => requestJson<NotificationsResponse>("/api/notifications")
        : skipToken,
      refetchInterval: 30_000,
    });
  }

  const isGone = (error: unknown) =>
    error instanceof Error && "status" in error && error.status === 404;

  /** Why answering a friend request failed. */
  const requestErrorText = (error: Error) =>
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

  const postFriend = singleFlight((query: string) =>
    requestJson<AddFriendResult>("/api/friends", {
      method: "POST",
      body: JSON.stringify({ query }),
    }),
  );

  const useAddFriend = () => useFriendsMutation(postFriend);

  const useAcceptFriend = () =>
    useFriendsMutation((id: string) =>
      requestJson<{ status: string }>(`/api/friends/${encodeURIComponent(id)}/accept`, {
        method: "POST",
        // An empty JSON body: Fastify rejects a POST that declares a type but sends no body.
        body: "{}",
      }),
    );

  const useRemoveFriend = () =>
    useFriendsMutation((id: string) =>
      requestNoContent(`/api/friends/${encodeURIComponent(id)}`, { method: "DELETE" }),
    );

  /** Gives a friend access to your group; only the group's creator can. */
  const useLinkGroupMember = () =>
    useFriendsMutation(({ groupId, ...link }: { groupId: string } & MemberLink) =>
      requestJson<{ memberLinks: MemberLink[] }>(
        `/api/groups/${encodeURIComponent(groupId)}/members`,
        { method: "POST", body: JSON.stringify(link) },
      ),
    );

  /** Owner removes a friend's access; passing your own id leaves a shared group. */
  const useUnlinkGroupMember = () =>
    useFriendsMutation(({ groupId, userId }: { groupId: string; userId: string }) =>
      requestNoContent(
        `/api/groups/${encodeURIComponent(groupId)}/members/${encodeURIComponent(userId)}`,
        { method: "DELETE" },
      ),
    );

  /** `before` (ISO time) limits marking to notifications the user has actually seen. */
  function useMarkNotificationsRead() {
    const client = useQueryClient();
    return useMutation({
      mutationFn: (body: { ids?: string[]; before?: string }) =>
        requestNoContent("/api/notifications/read", { method: "POST", body: JSON.stringify(body) }),
      onSuccess: () => client.invalidateQueries({ queryKey: ["notifications"] }),
    });
  }

  /** What adding an @handle or email would do; each lookup spends one of the hourly friend lookups. */
  function friendLookupQueryOptions(query: string) {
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

  return {
    billsQueryOptions,
    groupsQueryOptions,
    groupQueryOptions,
    profileQueryOptions,
    useCreateGroup,
    useCreateBill,
    billQueryOptions,
    useUpdateBill,
    useDeleteBill,
    useAddBillPhoto,
    useRemoveBillPhoto,
    useSettleBill,
    useSettle,
    useShareBill,
    useUpdateProfile,
    friendsQueryOptions,
    notificationsQueryOptions,
    requestErrorText,
    useAddFriend,
    useAcceptFriend,
    useRemoveFriend,
    useLinkGroupMember,
    useUnlinkGroupMember,
    useMarkNotificationsRead,
    friendLookupQueryOptions,
    useFriendsMutation,
  };
}
