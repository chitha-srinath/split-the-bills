import {
  BILL_CATEGORIES,
  computeBillSplits,
  convertShares,
  createBillSchema,
  groupValue,
  isBillsSharedGroup,
  MAX_BILL_PHOTOS,
  remainingText,
  roundToCurrency,
  sameName,
  sharesReopened,
  splitFormError,
  storedShares,
  SUPPORTED_CURRENCIES,
  typedNumber,
  uniqueNames,
  type Bill,
  type BillCategory,
  type CreateBillInput,
  type GroupSummary,
  type SplitMode,
  type SupportedCurrencyCode,
} from "@bill-splitter/core";
import { useQuery } from "@tanstack/react-query";
import { useLocalSearchParams, usePreventRemove, useRouter } from "expo-router";
import { Trash2, UserRoundPlus, X } from "lucide-react-native";
import { useEffect, useState, type ReactNode } from "react";
import { View } from "react-native";
import { BillPhotoPicker } from "../components/bill-photos";
import { PageHeader } from "../components/header";
import { ShareBillButton } from "../components/share";
import { ErrorState, GroupNoAccess, Loading, NoAccess } from "../components/states";
import {
  Amount,
  Avatar,
  Button,
  Card,
  Chips,
  confirm,
  ErrorText,
  Field,
  IconButton,
  Input,
  Row,
  Screen,
  Select,
  StatusText,
  T,
  Title,
} from "../components/ui";
import { currencyOptions, isSupportedCurrency, useCurrency } from "../hooks/use-currency";
import { useSelfAliases } from "../hooks/use-self-aliases";
import { useSettle } from "../hooks/use-settle";
import {
  billQueryOptions,
  fetchOwnBills,
  groupsQueryOptions,
  useAddBillPhoto,
  useCreateBill,
  useDeleteBill,
  useRemoveBillPhoto,
  useUpdateBill,
} from "../lib/api";
import { useUser } from "../lib/auth-client";
import { draftKey, findUnconfirmed, hasContent, type BillDraft } from "../lib/draft";
import { ApiError } from "../lib/http";
import { photoExists, recoverPhotos } from "../lib/image";
import { readStored, removeStored, writeStored } from "../lib/storage";
import { showToast } from "../lib/toast";

export default function SplitRoute() {
  const { groupId, billId } = useLocalSearchParams<{ groupId?: string; billId?: string }>();
  const user = useUser();
  const groups = useQuery(groupsQueryOptions(user?.id));
  const bill = useQuery(billQueryOptions(user?.id, billId));
  // Discarding a draft starts the form again.
  const [round, setRound] = useState(0);
  const message = (content: ReactNode) => (
    <>
      <PageHeader title={billId ? "Edit bill" : "New expense"} />
      <Screen>{content}</Screen>
    </>
  );
  if (!user || (billId && bill.isPending)) return message(<Loading label="Loading bill…" />);
  if (billId && !bill.data)
    return message(
      bill.error instanceof ApiError && bill.error.status === 404 ? (
        <NoAccess
          title="Can't open this bill"
          body="Only people who can edit this bill can open it here, or it no longer exists."
        />
      ) : (
        <ErrorState
          title="Could not load this bill"
          retrying={bill.isFetching}
          onRetry={() => void bill.refetch()}
        />
      ),
    );
  const sharedOwner = bill.data?.groupOwnerId;
  const inSharedGroup = Boolean(sharedOwner && sharedOwner !== user.id);
  const needsGroup = Boolean(groupId || inSharedGroup);
  if (needsGroup && groups.isLoading) return message(<Loading label="Loading group…" />);
  const selected = groups.data?.find((group) =>
    bill.data ? inSharedGroup && isBillsSharedGroup(group, bill.data) : group.id === groupId,
  );
  // Without its group, saving would silently move the bill out of it.
  if (needsGroup && !selected)
    return message(
      groups.isError ? (
        <ErrorState
          title="Could not load this group"
          retrying={groups.isFetching}
          onRetry={() => void groups.refetch()}
        />
      ) : (
        <GroupNoAccess />
      ),
    );
  return (
    <SplitPage
      key={`${groupId ?? ""}:${billId ?? ""}:${round}`}
      userId={user.id}
      groups={groups.data ?? []}
      initialGroup={selected}
      editing={billId ? bill.data : undefined}
      onDiscard={() => setRound((n) => n + 1)}
    />
  );
}

function SplitPage({
  userId,
  groups,
  initialGroup,
  editing,
  onDiscard,
}: {
  userId: string;
  groups: GroupSummary[];
  initialGroup?: GroupSummary;
  /** The bill being edited; without it the page adds a new bill. */
  editing?: Bill;
  onDiscard: () => void;
}) {
  const router = useRouter();
  const { creatorName, isSelf } = useSelfAliases();
  const { currency: preferredCurrency, format } = useCurrency();
  // A group may already list you under another alias (e.g. your handle); keep its name, don't add yourself twice.
  const groupParticipants = ({ members, selfName }: GroupSummary) => {
    // In a group shared with you, "you" is the member name its owner linked you to.
    const isMe = selfName === undefined ? isSelf : (m: string) => sameName(m, selfName);
    return [
      selfName ?? members.find(isSelf) ?? creatorName,
      ...uniqueNames(members.filter((m) => !isMe(m))),
    ];
  };
  const createBill = useCreateBill();
  const updateBill = useUpdateBill();
  const addPhoto = useAddBillPhoto();
  const removePhoto = useRemoveBillPhoto();
  const deleteBill = useDeleteBill();

  // Only new bills keep a draft: an old copy of an edited bill could undo a newer change.
  const storageKey = draftKey(userId, initialGroup?.id);
  const [restored] = useState(() => (editing ? null : readStored<BillDraft>(storageKey)));
  const [title, setTitle] = useState(restored?.title ?? editing?.title ?? "");
  const [amount, setAmount] = useState(
    restored?.amount ?? (editing ? String(editing.totalAmount) : ""),
  );
  // Follow the user's app currency (it can load after first render) until they pick one here.
  const [pickedCurrency, setPickedCurrency] = useState<SupportedCurrencyCode | null>(
    restored?.pickedCurrency ?? (isSupportedCurrency(editing?.currency) ? editing.currency : null),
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
          ? groupParticipants(initialGroup)
          : [creatorName || "You", "Friend"]),
  );
  const [pickedPayer, setPickedPayer] = useState(
    restored?.paidBy ?? editing?.paidBy ?? (creatorName || "You"),
  );
  const [exact, setExact] = useState<Record<string, string>>(
    () => restored?.exact ?? storedShares(editing, "amount"),
  );
  const [percent, setPercent] = useState<Record<string, string>>(
    () => restored?.percent ?? storedShares(editing, "percentage"),
  );
  const [storedPhotos, setStoredPhotos] = useState(editing?.photos ?? []);
  const [newPhotos, setNewPhotos] = useState<string[]>(
    () => restored?.photos.filter(photoExists) ?? [],
  );
  const photosLost = (restored?.photos ?? []).some((photo) => !photoExists(photo));
  // A new bill saved without all its photos: saving again must update it, not add it twice.
  const [unfinishedId, setUnfinishedId] = useState(restored?.unfinishedId ?? null);
  // A save that got no reply: the server may have the bill already.
  const [unconfirmed, setUnconfirmed] = useState(restored?.unconfirmed ?? null);

  const [memberDraft, setMemberDraft] = useState("");
  const [error, setError] = useState("");
  const [savedBill, setSavedBill] = useState<Bill | null>(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (!editing)
      setParticipants((p) => p.map((x, i) => (i === 0 && x === "You" ? creatorName : x)));
  }, [creatorName, editing]);
  useEffect(() => {
    if (editing) return;
    void recoverPhotos().then((photos) => {
      if (photos.length)
        setNewPhotos((current) => [...current, ...photos].slice(0, MAX_BILL_PHOTOS));
    });
  }, [editing]);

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
  };
  const snapshot = JSON.stringify(typed);
  const worthKeeping = !editing && hasContent(typed);
  // Kept after every change, as Android can close the app at any moment.
  useEffect(() => {
    if (editing) return;
    if (worthKeeping) writeStored(storageKey, JSON.parse(snapshot));
    else removeStored(storageKey);
  }, [editing, snapshot, storageKey, worthKeeping]);

  const [savedSnapshot, setSavedSnapshot] = useState(snapshot);
  const unsavedEdit = Boolean(editing) && snapshot !== savedSnapshot;
  const [leaving, setLeaving] = useState(false);
  const disablePrevention = usePreventRemove(!leaving && (saving || unsavedEdit), ({ repeat }) => {
    void confirm(
      saving ? "Still saving" : "Leave without saving?",
      saving
        ? "This bill is still being saved. If you leave now, check that it was added."
        : "Your changes to this bill will be lost.",
      "Leave",
      true,
    ).then((sure) => {
      if (!sure) return;
      setLeaving(true);
      repeat();
    });
  });

  // A removed payer falls back to you (or the creator).
  const paidBy = participants.includes(pickedPayer)
    ? pickedPayer
    : (sharedGroup?.selfName ?? participants.find(isSelf) ?? creatorName);
  const total = roundToCurrency(typedNumber(amount) || 0, currency);
  const money = (n: number) => format(n, currency);
  const values = mode === "exact" ? exact : percent;
  const sum = (shares: Record<string, string>) =>
    participants.reduce((s, p) => s + (typedNumber(shares[p] ?? "") || 0), 0);
  const exactSum = sum(exact);
  const percentSum = sum(percent);
  const formError = splitFormError({
    participants,
    paidBy,
    amountUnreadable: !Number.isFinite(typedNumber(amount)),
    total,
    mode,
    exactSum,
    percentSum,
    unreadable: participants.find(
      (p) => mode !== "equal" && values[p]?.trim() && !Number.isFinite(typedNumber(values[p])),
    ),
    formatAmount: money,
  });
  const numbers = (shares: Record<string, string>) =>
    Object.fromEntries(Object.entries(shares).map(([k, v]) => [k, typedNumber(v)]));
  const splits = computeBillSplits({
    totalAmount: total,
    currency,
    participants,
    paidBy,
    splitMode: mode,
    customAmounts: mode === "exact" ? numbers(exact) : undefined,
    customPercentages: mode === "percentage" ? numbers(percent) : undefined,
  });
  // While unequal shares don't add up, the engine smears the gap across people; preview what was typed.
  const shareOf = (p: string) => {
    if (mode === "equal" || !formError) return splits.find((s) => s.participant === p)?.amount ?? 0;
    const share = typedNumber(values[p] ?? "") || 0;
    return mode === "exact" ? share : roundToCurrency((total * share) / 100, currency);
  };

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
    const name = memberDraft.trim();
    if (!name) return;
    setError("");
    if (participants.some((p) => sameName(p, name))) setError("Participant already exists.");
    else setParticipants((p) => [...p, name]);
    setMemberDraft("");
  };
  const removeMember = (name: string) => {
    setError("");
    setParticipants((p) => p.filter((x) => x !== name));
    const drop = (x: Record<string, string>) =>
      Object.fromEntries(Object.entries(x).filter(([key]) => key !== name));
    setExact(drop);
    setPercent(drop);
  };
  const pickGroup = (value: string) => {
    setGroup(value);
    const selected = groups.find((item) => groupValue(item) === value);
    if (selected) {
      const next = groupParticipants(selected);
      setParticipants(next);
      setPickedPayer(next[0]!);
      setExact({});
      setPercent({});
    } else if (sharedGroup?.selfName) {
      // Your name in their group means nothing outside it; back to your own.
      const { selfName } = sharedGroup;
      const rename = (name: string) => (sameName(name, selfName) ? creatorName : name);
      const renameKeys = (shares: Record<string, string>) =>
        Object.fromEntries(Object.entries(shares).map(([name, share]) => [rename(name), share]));
      setParticipants((names) => uniqueNames(names.map(rename)));
      setPickedPayer(rename(paidBy));
      setExact(renameKeys);
      setPercent(renameKeys);
    }
  };

  /** Creates the bill, unless an earlier try that got no reply already did: then updates that one. */
  async function saveBill(input: CreateBillInput): Promise<Bill> {
    let existingId = editing?.id ?? unfinishedId;
    if (!existingId && unconfirmed) {
      existingId = findUnconfirmed(await fetchOwnBills(), unconfirmed, userId)?.id ?? null;
      if (existingId) setUnfinishedId(existingId);
    }
    if (existingId) return updateBill.mutateAsync({ billId: existingId, input });
    // Noted before sending, in case the app is closed while it waits for the reply.
    setUnconfirmed({ input, at: Date.now() });
    try {
      return await createBill.mutateAsync(input);
    } catch (cause) {
      // A plain refusal means nothing was saved. No reply, or a server error, leaves it open.
      if (cause instanceof ApiError && cause.status < 500) setUnconfirmed(null);
      throw cause;
    }
  }

  async function submit() {
    if (saving) return;
    setSavedBill(null);
    if (formError) return setError(formError);
    if (!editing && group && !groups.some((item) => groupValue(item) === group))
      return setError("That group isn't available right now. Pick another one, or No group.");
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
    });
    if (!parsed.success)
      return setError(parsed.error.issues[0]?.message || "Check the split details.");
    const reopened = editing ? sharesReopened(editing, { ...parsed.data, splits }) : [];
    if (
      reopened.length > 0 &&
      !(await confirm(
        "Mark as unpaid again?",
        `Saving this marks these shares as unpaid again: ${reopened.join(", ")}.`,
        "Save anyway",
      ))
    )
      return;
    setError("");
    setSaving(true);
    try {
      let bill = await saveBill(parsed.data);
      // Photos go up after the bill exists; a failed one leaves the bill saved and says so.
      // Photos picked meanwhile stay in the form.
      const dropSent = (sent: string[]) =>
        setNewPhotos((photos) => photos.filter((photo) => !sent.includes(photo)));
      for (const [index, uri] of newPhotos.entries()) {
        try {
          bill = await addPhoto.mutateAsync({ billId: bill.id, uri });
        } catch (cause) {
          dropSent(newPhotos.slice(0, index));
          setStoredPhotos(bill.photos ?? []);
          setUnfinishedId(bill.id);
          setUnconfirmed(null);
          setSavedBill(bill);
          setError(
            `Bill saved, but a photo didn't upload: ${cause instanceof Error ? cause.message : "try again"}`,
          );
          return;
        }
      }
      setUnfinishedId(null);
      setUnconfirmed(null);
      dropSent(newPhotos);
      if (editing) {
        setStoredPhotos(bill.photos ?? []);
        setSavedSnapshot(
          JSON.stringify({
            ...typed,
            photos: [],
            unfinishedId: null,
            unconfirmed: null,
          } satisfies BillDraft),
        );
      } else {
        // Ready for the next bill; left filled in, a second press would add this one again.
        setTitle("");
        setAmount("");
        setExact({});
        setPercent({});
        setStoredPhotos([]);
      }
      setSavedBill(bill);
      showToast(editing ? "Bill updated" : "Bill added");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save this split.");
    } finally {
      setSaving(false);
    }
  }

  async function removeBill() {
    if (
      !editing ||
      !(await confirm(`Delete "${editing.title}"?`, "This can't be undone.", "Delete", true))
    )
      return;
    setError("");
    deleteBill.mutate(editing.id, {
      onSuccess: () => {
        setLeaving(true);
        disablePrevention();
        if (router.canGoBack()) router.back();
        else router.replace("/");
      },
      onError: (cause) => setError(cause.message),
    });
  }
  async function discard() {
    if (!(await confirm("Discard this bill?", "What you typed will be deleted.", "Discard", true)))
      return;
    removeStored(storageKey);
    onDiscard();
  }

  const { symbol } = SUPPORTED_CURRENCIES[currency];
  const count = participants.length;
  const knownGroup = !group || groups.some((item) => groupValue(item) === group);
  const shownError = error || (amount ? formError : "");
  return (
    <>
      <PageHeader title={editing ? "Edit bill" : "New expense"} subtitle="Split a bill">
        {!editing && worthKeeping && (
          <IconButton
            icon={Trash2}
            label="Discard this bill"
            disabled={saving}
            onPress={() => void discard()}
          />
        )}
      </PageHeader>
      <Screen
        footer={
          <>
            <ErrorText>{shownError}</ErrorText>
            {savedBill && <ShareBillButton bill={savedBill} />}
            <Row between gap={12}>
              <View style={{ flex: 1 }}>
                <T size={12} color="mutedForeground">
                  {mode === "equal"
                    ? "Equal split"
                    : mode === "exact"
                      ? `Unequal · Amount (${symbol})`
                      : "Unequal · Percentage (%)"}{" "}
                  · {count} {count === 1 ? "member" : "members"}
                </T>
                <Amount weight="600">
                  {mode === "equal" && count > 0
                    ? `${money(total / count)} each (${Math.round(1000 / count) / 10}%)`
                    : `${money(total)} total`}
                </Amount>
              </View>
              <Button
                kind="primary"
                label={saving ? "Saving…" : editing ? "Save changes" : "Save bill"}
                busy={saving}
                disabled={Boolean(formError)}
                onPress={() => void submit()}
              />
            </Row>
          </>
        }
      >
        {restored && !savedBill && worthKeeping && (
          <StatusText>
            {restored.unconfirmed
              ? "Your last save got no reply. Press Save bill: it won't be added twice."
              : "We kept the bill you were adding."}
          </StatusText>
        )}
        {photosLost && !savedBill && (
          <ErrorText>Some photos are no longer on this phone. Add them again.</ErrorText>
        )}
        <Card tone="card">
          <Row between>
            <T weight="600">Amount</T>
            <Select
              compact
              label="Currency"
              value={currency}
              options={currencyOptions}
              onChange={setPickedCurrency}
            />
          </Row>
          <Row>
            <T font="display" weight="700" size={28} color="mutedForeground">
              {symbol}
            </T>
            <Input
              accessibilityLabel="Amount"
              placeholder="0.00"
              keyboardType="decimal-pad"
              value={amount}
              onChangeText={(text) => {
                setError("");
                setAmount(text);
              }}
              style={{ flex: 1, fontSize: 26, minHeight: 60 }}
            />
          </Row>
          <Field
            label="Description"
            placeholder="What was this for?"
            value={title}
            onChangeText={(text) => {
              setError("");
              setTitle(text);
            }}
          />
          <Row gap={12} style={{ alignItems: "flex-end" }}>
            <Select
              label="Group (optional)"
              value={group}
              options={[
                { value: "", label: "No group" },
                ...groups.map((item) => ({
                  value: groupValue(item),
                  label:
                    item.role === "member"
                      ? `${item.name} (${item.ownerName ?? "shared"})`
                      : item.name,
                })),
                ...(knownGroup
                  ? []
                  : [{ value: group, label: editing ? group : "Unavailable group" }]),
              ]}
              onChange={pickGroup}
            />
            <Select
              label="Category"
              value={category}
              options={BILL_CATEGORIES.map((value) => ({
                value,
                label: value[0]!.toUpperCase() + value.slice(1),
              }))}
              onChange={setCategory}
            />
          </Row>
        </Card>

        <BillPhotoPicker
          billId={editing?.id ?? unfinishedId ?? undefined}
          stored={storedPhotos}
          onRemoveStored={(photoId) => {
            const billId = editing?.id ?? unfinishedId;
            if (!billId) return;
            setError("");
            removePhoto.mutate(
              { billId, photoId },
              {
                onSuccess: (bill) => setStoredPhotos(bill.photos ?? []),
                onError: (cause) => setError(cause.message),
              },
            );
          }}
          added={newPhotos}
          onAdded={setNewPhotos}
        />

        <Card tone="card">
          <Title size={16}>Who paid</Title>
          <Chips
            label="Who paid"
            value={paidBy}
            options={participants.map((name) => ({ value: name, label: name }))}
            onChange={setPickedPayer}
          />
          <Row between wrap>
            <Title size={16}>Split type</Title>
            <T size={12} weight="600" color={formError ? "mutedForeground" : "success"}>
              {formError ? money(total) : `Matches ${money(total)} · 100%`}
            </T>
          </Row>
          <Chips
            even
            label="Split type"
            value={mode === "equal" ? "equal" : "unequal"}
            options={[
              { value: "equal", label: "Equal" },
              { value: "unequal", label: "Unequal" },
            ]}
            onChange={(next) => {
              if ((next === "equal") === (mode === "equal")) return;
              setError("");
              setMode(next === "equal" ? "equal" : "exact");
            }}
          />
          {mode !== "equal" && (
            <Chips
              even
              label="Split by"
              value={mode}
              options={[
                { value: "percentage", label: "Percentage (%)" },
                { value: "exact", label: `Amount (${symbol})` },
              ]}
              onChange={switchTo}
            />
          )}
        </Card>

        <Card tone="card">
          <Row between wrap>
            <Title size={16}>Members ({count})</Title>
            <T size={12} color="mutedForeground">
              {remainingText(mode, total, exactSum, percentSum, money)}
            </T>
          </Row>
          <Row>
            <Input
              accessibilityLabel="Add participant"
              placeholder="Member name"
              maxLength={100}
              value={memberDraft}
              onChangeText={setMemberDraft}
              submitBehavior="submit"
              onSubmitEditing={addMember}
              style={{ flex: 1 }}
            />
            <Button icon={UserRoundPlus} label="Add" onPress={addMember} />
          </Row>
          {participants.map((name) => (
            <View key={name} style={{ gap: 6 }}>
              <Row gap={10}>
                <Avatar name={name} size={36} />
                <View style={{ flex: 1 }}>
                  <T weight="600">{name}</T>
                  <T size={12} color={name === paidBy ? "success" : "mutedForeground"}>
                    {name === paidBy ? "Paid" : "Owes"} ·{" "}
                    {total ? Math.round((shareOf(name) / total) * 1000) / 10 : 0}%
                  </T>
                </View>
                <Amount style={{ maxWidth: "35%" }}>{money(shareOf(name))}</Amount>
                <IconButton icon={X} label={`Remove ${name}`} onPress={() => removeMember(name)} />
              </Row>
              {mode !== "equal" && (
                <Input
                  accessibilityLabel={`${name} ${mode === "exact" ? "amount" : "percentage"}`}
                  placeholder={mode === "exact" ? `${symbol} 0.00` : "0 %"}
                  keyboardType="decimal-pad"
                  value={values[name] ?? ""}
                  onChangeText={(value) => {
                    setError("");
                    (mode === "exact" ? setExact : setPercent)((x) => ({ ...x, [name]: value }));
                  }}
                />
              )}
            </View>
          ))}
        </Card>

        {editing && <PaidBackSection bill={editing} />}
        {editing && (
          <Button
            kind="dangerOutline"
            label={deleteBill.isPending ? "Deleting…" : "Delete bill"}
            busy={deleteBill.isPending}
            disabled={saving}
            onPress={() => void removeBill()}
          />
        )}
      </Screen>
    </>
  );
}

/** Who has paid back the saved bill: the only place to settle a debt between two others, or to reopen a share later. */
function PaidBackSection({ bill }: { bill: Bill }) {
  const { format } = useCurrency();
  const { settle, settling } = useSettle();
  const paidBy = bill.paidBy ?? "";
  const shares = (bill.splits ?? []).filter(
    ({ participant, amount }) => amount > 0 && !sameName(participant, paidBy),
  );
  if (shares.length === 0) return null;
  return (
    <Card tone="card">
      <Row between wrap>
        <Title size={16}>Paid back to {paidBy}</Title>
        <T size={12} color="mutedForeground">
          As last saved
        </T>
      </Row>
      {shares.map(({ participant, amount, settled }) => {
        const owed = format(amount, bill.currency);
        const label = settled ? "Reopen" : "Mark as paid";
        const change = async () => {
          if (
            settled ||
            (await confirm(
              "Mark as paid?",
              `Mark ${participant}'s ${owed} for "${bill.title}" as paid?`,
              "Mark as paid",
            ))
          )
            settle({
              billId: bill.id,
              participant,
              amount,
              currency: bill.currency,
              paidBy: bill.paidBy,
              settled: !settled,
            });
        };
        return (
          <Row key={participant}>
            <View style={{ flex: 1 }}>
              <T weight="600">{participant}</T>
              <T size={13} color={settled ? "success" : "mutedForeground"}>
                {settled ? `Paid ${owed}` : `Owes ${owed}`}
              </T>
            </View>
            <Button
              small
              label={label}
              accessibilityLabel={`${label}: ${participant}`}
              disabled={settling}
              onPress={() => void change()}
            />
          </Row>
        );
      })}
    </Card>
  );
}
