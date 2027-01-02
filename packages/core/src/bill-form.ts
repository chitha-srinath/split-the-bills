// Like api-client.ts: what createBillForm was given does not exist at the top of the file.
"use no memo";

import type * as React from "react";
import { SUPPORTED_CURRENCIES } from "./constants.js";
import { createBillSchema, type CreateBillInput } from "./schemas.js";
import {
  convertShares,
  groupParticipants,
  groupValue,
  missingGroupError,
  newRequestId,
  peopleForGroup,
  sharesReopened,
  splitPreview,
  storedShares,
  withoutShare,
  type FormatAmount,
} from "./split-form.js";
import type {
  Bill,
  BillCategory,
  GroupSummary,
  SplitMode,
  SupportedCurrencyCode,
} from "./types.js";
import { sameName } from "./utils.js";

/** Everything typed in the bill form, exactly as typed. The phone app keeps a new bill's on the phone. */
export interface BillDraft {
  title: string;
  amount: string;
  pickedCurrency: SupportedCurrencyCode | null;
  group: string;
  category: BillCategory;
  mode: SplitMode;
  participants: string[];
  paidBy: string;
  exact: Record<string, string>;
  percent: Record<string, string>;
  /** Photos not uploaded yet. */
  photos: string[];
  /** The bill was saved without all its photos: saving again must update it. */
  unfinishedId: string | null;
  /** A save that got no reply: the server may have the bill already. */
  unconfirmed: boolean;
  /** Sent with the bill, so the server knows a repeated save. */
  requestId: string;
}

/** Worth keeping: something was typed, added or already sent. */
export const hasContent = (draft: BillDraft) =>
  Boolean(
    draft.title.trim() ||
    draft.amount.trim() ||
    draft.photos.length ||
    draft.unfinishedId ||
    draft.unconfirmed,
  );

/** A plain refusal: the server answered and saved nothing. No reply, or a server error, leaves it open. */
const isRefusal = (cause: unknown) =>
  cause instanceof Error && "status" in cause && Number(cause.status) < 500;

const errorText = (cause: unknown, fallback: string) =>
  cause instanceof Error ? cause.message : fallback;

/** What differs between the website and the phone app. */
export interface BillFormPlatform {
  /** The app's own React. Imported here it could be a second copy, whose hooks don't work. */
  react: Pick<typeof React, "useEffect" | "useState">;
  useCreateBill: () => { mutateAsync: (input: CreateBillInput) => Promise<Bill> };
  useUpdateBill: () => {
    mutateAsync: (change: { billId: string; input: CreateBillInput }) => Promise<Bill>;
  };
  useAddBillPhoto: () => {
    mutateAsync: (added: { billId: string; photo: string }) => Promise<Bill>;
  };
  useRemoveBillPhoto: () => {
    mutateAsync: (removed: { billId: string; photoId: string }) => Promise<Bill>;
  };
  /** Asks before a save that marks these people's shares as unpaid again. */
  confirmReopen: (names: string[]) => boolean | Promise<boolean>;
  showToast: (message: string) => void;
}

export interface BillFormOptions {
  groups: GroupSummary[];
  initialGroup?: GroupSummary;
  /** The bill being edited; without it the form adds a new bill. */
  editing?: Bill;
  /** A new bill typed earlier. */
  restored?: BillDraft | null;
  creatorName: string;
  isSelf: (name: string) => boolean;
  preferredCurrency: SupportedCurrencyCode;
  format: (amount: number, currency?: string) => string;
  /** A new bill is fully saved, maybe after its page was closed. Gets the form as it was sent. */
  onAdded?: (sent: BillDraft) => void;
}

/** The bill form's state and how it is saved. Each app draws its own screen around it. */
export function createBillForm({
  react,
  useCreateBill,
  useUpdateBill,
  useAddBillPhoto,
  useRemoveBillPhoto,
  confirmReopen,
  showToast,
}: BillFormPlatform) {
  const { useEffect, useState } = react;

  return function useBillForm({
    groups,
    initialGroup,
    editing,
    restored,
    creatorName,
    isSelf,
    preferredCurrency,
    format,
    onAdded,
  }: BillFormOptions) {
    const createBill = useCreateBill();
    const updateBill = useUpdateBill();
    const addPhoto = useAddBillPhoto();
    const removePhoto = useRemoveBillPhoto();
    const [title, setTitle] = useState(restored?.title ?? editing?.title ?? "");
    const [amount, setAmount] = useState(
      restored?.amount ?? (editing ? String(editing.totalAmount) : ""),
    );
    // Follow the user's app currency (it can load after first render) until they pick one here.
    const [pickedCurrency, setCurrency] = useState<SupportedCurrencyCode | null>(
      restored?.pickedCurrency ??
        (editing?.currency && Object.hasOwn(SUPPORTED_CURRENCIES, editing.currency)
          ? (editing.currency as SupportedCurrencyCode)
          : null),
    );
    const currency = pickedCurrency ?? preferredCurrency;
    const [group, setGroup] = useState(
      restored?.group ?? (initialGroup ? groupValue(initialGroup) : (editing?.group ?? "")),
    );
    const sharedGroup = groups.find((item) => item.role === "member" && item.id === group);
    const [category, setCategory] = useState<BillCategory>(
      restored?.category ?? editing?.category ?? "dining",
    );
    const [mode, setMode] = useState<SplitMode>(restored?.mode ?? editing?.splitMode ?? "equal");
    const [participants, setParticipants] = useState<string[]>(
      () =>
        restored?.participants ??
        (editing
          ? [...editing.participants]
          : initialGroup
            ? groupParticipants(initialGroup, { isSelf, creatorName })
            : [creatorName || "You", "Friend"]),
    );
    const [pickedPayer, setPaidBy] = useState(
      restored?.paidBy ?? editing?.paidBy ?? (creatorName || "You"),
    );
    const [exact, setExact] = useState<Record<string, string>>(
      () => restored?.exact ?? storedShares(editing, "amount"),
    );
    const [percent, setPercent] = useState<Record<string, string>>(
      () => restored?.percent ?? storedShares(editing, "percentage"),
    );
    const [storedPhotos, setStoredPhotos] = useState(editing?.photos ?? []);
    const [newPhotos, setNewPhotos] = useState<string[]>(() => restored?.photos ?? []);
    // A new bill saved without all its photos: saving again must update it, not add it twice.
    const [unfinishedId, setUnfinishedId] = useState(restored?.unfinishedId ?? null);
    // A save that got no reply: the server may have the bill already.
    const [unconfirmed, setUnconfirmed] = useState(Boolean(restored?.unconfirmed));
    // Kept until the bill is saved, so sending it again changes that bill instead of adding another.
    const [requestId, setRequestId] = useState(() => restored?.requestId ?? newRequestId());
    const [memberDraft, setMemberDraft] = useState("");
    const [error, setError] = useState("");
    const [savedBill, setSavedBill] = useState<Bill | null>(null);
    const [saving, setSaving] = useState(false);
    useEffect(() => {
      if (!editing)
        setParticipants((p) => p.map((x, i) => (i === 0 && x === "You" ? creatorName : x)));
    }, [creatorName, editing]);

    const typed: BillDraft = {
      title,
      amount,
      pickedCurrency,
      group,
      category,
      mode,
      participants,
      paidBy: pickedPayer,
      exact,
      percent,
      photos: newPhotos,
      unfinishedId,
      unconfirmed,
      requestId,
    };
    const snapshot = JSON.stringify(typed);
    const [savedSnapshot, setSavedSnapshot] = useState(snapshot);

    // A removed payer falls back to you (or the creator) without an effect round-trip.
    const paidBy = participants.includes(pickedPayer)
      ? pickedPayer
      : (sharedGroup?.selfName ?? participants.find(isSelf) ?? creatorName);
    const formatAmount: FormatAmount = (n) => format(n, currency);
    const preview = splitPreview({
      amount,
      currency,
      participants,
      paidBy,
      mode,
      exact,
      percent,
      formatAmount,
    });
    const { total, formError, splits } = preview;

    const switchTo = (next: "exact" | "percentage") => {
      if (next === mode) return;
      setError("");
      setMode(next);
      const toPct = next === "percentage";
      const converted = convertShares({
        toPct,
        source: toPct ? exact : percent,
        participants,
        total,
        currency,
        complete: !formError,
      });
      if (converted) (toPct ? setPercent : setExact)(converted);
    };
    const addMember = () => {
      const typedName = memberDraft.trim();
      if (!typedName) return;
      setError("");
      // "You" and your @handle are you, and go on the bill by your name, or the one your own group
      // lists you by. Not in a shared group: there you are the member name its owner linked you to.
      const me = !sharedGroup && isSelf(typedName);
      const ownGroup = groups.find((item) => groupValue(item) === group);
      const name = me ? (ownGroup?.members.find(isSelf) ?? creatorName) : typedName;
      if (me && participants.some(isSelf)) setError("You're already added.");
      else if (participants.some((p) => sameName(p, name))) setError("Participant already exists.");
      else setParticipants((p) => [...p, name]);
      setMemberDraft("");
    };
    const removeMember = (name: string) => {
      setError("");
      setParticipants((p) => p.filter((x) => x !== name));
      setExact((shares) => withoutShare(shares, name));
      setPercent((shares) => withoutShare(shares, name));
    };
    const pickGroup = (value: string) => {
      setGroup(value);
      const next = peopleForGroup(
        groups.find((item) => groupValue(item) === value),
        sharedGroup,
        { participants, paidBy, exact, percent },
        { isSelf, creatorName },
      );
      if (!next) return;
      setParticipants(next.participants);
      setPaidBy(next.paidBy);
      setExact(next.exact);
      setPercent(next.percent);
    };
    const setShare = (name: string, value: string) => {
      setError("");
      (mode === "exact" ? setExact : setPercent)((shares) => ({ ...shares, [name]: value }));
    };
    const photoBillId = editing?.id ?? unfinishedId ?? undefined;
    const removeStoredPhoto = async (photoId: string) => {
      if (!photoBillId) return;
      setError("");
      try {
        const bill = await removePhoto.mutateAsync({ billId: photoBillId, photoId });
        setStoredPhotos(bill.photos ?? []);
      } catch (cause) {
        setError(errorText(cause, "Could not remove this photo."));
      }
    };

    async function saveBill(input: CreateBillInput): Promise<Bill> {
      if (photoBillId)
        try {
          return await updateBill.mutateAsync({ billId: photoBillId, input });
        } catch (cause) {
          const gone = cause instanceof Error && "status" in cause && cause.status === 404;
          if (editing || !gone) throw cause;
          // The new bill saved without its photo was deleted elsewhere: add it again.
          setUnfinishedId(null);
          setStoredPhotos([]);
        }
      // Noted before sending, in case the app is closed while it waits for the reply.
      setUnconfirmed(true);
      try {
        return await createBill.mutateAsync(input);
      } catch (cause) {
        if (isRefusal(cause)) setUnconfirmed(false);
        throw cause;
      }
    }

    async function submit() {
      if (saving) return;
      setSavedBill(null);
      const problem = formError || missingGroupError(group, groups, Boolean(editing));
      if (problem) return setError(problem);
      const parsed = createBillSchema.safeParse({
        title,
        totalAmount: total,
        currency,
        paidBy,
        participants,
        splitMode: mode,
        splits,
        group: sharedGroup?.name ?? (group.trim() || null),
        sharedGroupId: sharedGroup?.id,
        category,
        requestId,
      });
      if (!parsed.success)
        return setError(parsed.error.issues[0]?.message || "Check the split details.");
      const reopened = editing ? sharesReopened(editing, { ...parsed.data, splits }) : [];
      if (reopened.length > 0 && !(await confirmReopen(reopened))) return;
      setError("");
      setSaving(true);
      try {
        let bill = await saveBill(parsed.data);
        // Photos go up after the bill exists; a failed one leaves the bill saved and says so.
        // Photos picked meanwhile stay in the form.
        const dropSent = (sent: string[]) =>
          setNewPhotos((photos) => photos.filter((photo) => !sent.includes(photo)));
        for (const [index, photo] of newPhotos.entries()) {
          try {
            bill = await addPhoto.mutateAsync({ billId: bill.id, photo });
          } catch (cause) {
            dropSent(newPhotos.slice(0, index));
            setStoredPhotos(bill.photos ?? []);
            setUnfinishedId(bill.id);
            setUnconfirmed(false);
            setSavedBill(bill);
            setError(`Bill saved, but a photo didn't upload: ${errorText(cause, "try again")}`);
            return;
          }
        }
        setUnfinishedId(null);
        setUnconfirmed(false);
        dropSent(newPhotos);
        if (editing) {
          setStoredPhotos(bill.photos ?? []);
          setSavedSnapshot(
            JSON.stringify({
              ...typed,
              photos: [],
              unfinishedId: null,
              unconfirmed: false,
            } satisfies BillDraft),
          );
        } else {
          // Ready for the next bill; left filled in, a second press would add this one again.
          setRequestId(newRequestId());
          setTitle("");
          setAmount("");
          setExact({});
          setPercent({});
          setStoredPhotos([]);
          onAdded?.(typed);
        }
        setSavedBill(bill);
        // Only now: leaving the page on an earlier toast would drop photos still uploading.
        showToast(editing ? "Bill updated" : "Bill added");
      } catch (cause) {
        setError(errorText(cause, "Could not save this split."));
      } finally {
        setSaving(false);
      }
    }

    return {
      ...preview,
      title,
      setTitle,
      amount,
      setAmount,
      currency,
      setCurrency,
      group,
      pickGroup,
      category,
      setCategory,
      mode,
      setMode,
      switchTo,
      participants,
      paidBy,
      setPaidBy,
      values: mode === "exact" ? exact : percent,
      setShare,
      memberDraft,
      setMemberDraft,
      addMember,
      removeMember,
      photoBillId,
      storedPhotos,
      removeStoredPhoto,
      newPhotos,
      setNewPhotos,
      formatAmount,
      error,
      setError,
      savedBill,
      saving,
      submit,
      /** The form as a draft, in JSON. */
      snapshot,
      /** Leaving now would lose something typed. */
      unsaved: editing ? snapshot !== savedSnapshot : hasContent(typed),
    };
  };
}
