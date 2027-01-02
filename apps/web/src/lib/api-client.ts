import { createApi } from "@bill-splitter/core/api-client";
import type { PhotoUpload, PublicBillSummary } from "@bill-splitter/core";
import {
  QueryClient,
  queryOptions,
  skipToken,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query";
import { getApiBaseUrl } from "./api-base";
import { OFFLINE_TEXT, requestJson, TIMEOUT_MS } from "./http";
import { dismissToast, showToast } from "./toast";

export { ApiError } from "./http";
export type { SettleBillVariables } from "@bill-splitter/core/api-client";

/** Sole production QueryClient singleton consumed by the app root provider and cache mutations. */
export const queryClient = new QueryClient({
  defaultOptions: {
    // "always": offline, a request fails at once and says so. Queued, it would be lost with the tab.
    queries: { staleTime: 30_000, retry: false, networkMode: "always" },
    mutations: { networkMode: "always" },
  },
});

/** Sends a photo straight to photo storage. No cookies: storage is another site. */
async function uploadPhoto({ url, fields }: PhotoUpload, dataUrl: string): Promise<void> {
  const form = new FormData();
  for (const [name, value] of Object.entries(fields)) form.set(name, value);
  const bytes = Uint8Array.from(atob(dataUrl.split(",")[1]!), (char) => char.charCodeAt(0));
  form.set("file", new Blob([bytes]));
  const response = await fetch(url, {
    method: "POST",
    body: form,
    signal: AbortSignal.timeout(TIMEOUT_MS),
  }).catch((cause: unknown) => {
    throw new Error(OFFLINE_TEXT, { cause });
  });
  if (!response.ok) throw new Error(`The photo didn't upload (${response.status}). Try again.`);
}

const api = createApi({
  query: { queryOptions, skipToken, useMutation, useQueryClient },
  requestJson,
  showToast,
  dismissToast,
  uploadPhoto,
  photoDataUrl: (photo) => photo,
});
export const {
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
} = api;

/** A receipt photo's address; the API checks access, then sends the photo or redirects to it. */
export const billPhotoUrl = (billId: string, photoId: string) =>
  `${getApiBaseUrl()}/api/bills/${encodeURIComponent(billId)}/photos/${encodeURIComponent(photoId)}`;

export function sharedBillQueryOptions(token?: string) {
  const normalizedToken = token?.trim() || null;
  return queryOptions({
    queryKey: ["shared", normalizedToken] as const,
    queryFn: normalizedToken
      ? () => requestJson<PublicBillSummary>(`/api/shared/${encodeURIComponent(normalizedToken)}`)
      : skipToken,
  });
}

/** Who sent an invite link, so the user can choose before it is claimed. */
export function inviteQueryOptions(token: string | null) {
  return queryOptions({
    queryKey: ["invite", token] as const,
    queryFn: token
      ? () =>
          requestJson<{ fromName: string; fromHandle: string | null; fromAvatar?: string | null }>(
            `/api/friends/invites/${encodeURIComponent(token)}`,
          )
      : skipToken,
    retry: false,
  });
}

export const useClaimInvite = () =>
  api.useFriendsMutation((token: string) =>
    requestJson<{ status: string }>(`/api/friends/invites/${encodeURIComponent(token)}/claim`, {
      method: "POST",
      // An empty JSON body: Fastify rejects a POST that declares a type but sends no body.
      body: "{}",
    }),
  );
