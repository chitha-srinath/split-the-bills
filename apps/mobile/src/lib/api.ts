import { createApi } from "@bill-splitter/core/api-client";
import type { PhotoUpload } from "@bill-splitter/core";
import {
  QueryClient,
  queryOptions,
  skipToken,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query";
import { File } from "expo-file-system";
import { WEB_ORIGIN } from "./config";
import { requestJson, withTimeout } from "./http";
import { photoDataUrl } from "./image";
import { dismissToast, showToast } from "./toast";

export const queryClient = new QueryClient({
  defaultOptions: {
    // "always": offline, a request fails at once and says so. It is never queued to run later.
    queries: { staleTime: 30_000, retry: false, networkMode: "always" },
    mutations: { networkMode: "always" },
  },
});

/** Sends a photo file straight to photo storage. No cookies: storage is another site. */
async function uploadPhoto({ url, fields }: PhotoUpload, uri: string): Promise<void> {
  const form = new FormData();
  for (const [name, value] of Object.entries(fields)) form.append(name, value);
  form.append("file", new File(uri));
  const response = await withTimeout((signal) =>
    fetch(url, { method: "POST", body: form, credentials: "omit", signal }),
  );
  if (!response.ok) throw new Error(`The photo didn't upload (${response.status}). Try again.`);
}

/** A receipt photo's address; the API checks access, then sends the photo or redirects to it. */
export const billPhotoUrl = (billId: string, photoId: string) =>
  `${WEB_ORIGIN}/api/bills/${encodeURIComponent(billId)}/photos/${encodeURIComponent(photoId)}`;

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
} = createApi({
  query: { queryOptions, skipToken, useMutation, useQueryClient },
  requestJson,
  showToast,
  dismissToast,
  uploadPhoto,
  photoDataUrl,
});
