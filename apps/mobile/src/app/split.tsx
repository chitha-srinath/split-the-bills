import {
  BILL_CATEGORIES,
  convertShares,
  createBillSchema,
  groupParticipants,
  groupValue,
  missingGroupError,
  nameSwap,
  newRequestId,
  isBillsSharedGroup,
  MAX_BILL_PHOTOS,
  remainingText,
  sameName,
  sharesReopened,
  splitPreview,
  storedShares,
  SUPPORTED_CURRENCIES,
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
import { Pressable, TextInput, View } from "react-native";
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
  cursorColors,
  ErrorText,
  Field,
  IconButton,
  Input,
  Label,
  Pill,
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
  groupsQueryOptions,
  useAddBillPhoto,
  useCreateBill,
  useDeleteBill,
  useRemoveBillPhoto,
  useUpdateBill,
} from "../lib/api";
import { useUser } from "../lib/auth-client";
import { draftKey, hasContent, type BillDraft } from "../lib/draft";
import { ApiError } from "../lib/http";
import { photoExists, recoverPhotos } from "../lib/image";
import { readStored, removeStored, writeStored } from "../lib/storage";
import { showToast } from "../lib/toast";
import { fonts, tint, useColors } from "../theme";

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
  const createBill = useCreateBill();
  const c = useColors();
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
          ? groupParticipants(initialGroup, { isSelf, creatorName })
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
    requestId,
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
  const money = (n: number) => format(n, currency);
  const values = mode === "exact" ? exact : percent;
  const { total, exactSum, percentSum, formError, splits, shareOf, percentShareOf } = splitPreview({
    amount,
    currency,
    participants,
    paidBy,
    mode,
    exact,
    percent,
    formatAmount: money,
  });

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
      const next = groupParticipants(selected, { isSelf, creatorName });
      setParticipants(next);
      setPickedPayer(next[0]!);
      setExact({});
      setPercent({});
    } else if (sharedGroup?.selfName) {
      // Your name in their group means nothing outside it; back to your own.
      const swap = nameSwap(sharedGroup.selfName, creatorName);
      setParticipants((names) => uniqueNames(names.map(swap.name)));
      setPickedPayer(swap.name(paidBy));
      setExact(swap.shares);
      setPercent(swap.shares);
    }
  };

  async function saveBill(input: CreateBillInput): Promise<Bill> {
    const existingId = editing?.id ?? unfinishedId;
    if (existingId) return updateBill.mutateAsync({ billId: existingId, input });
    // Noted before sending, in case the app is closed while it waits for the reply.
    setUnconfirmed(true);
    try {
      return await createBill.mutateAsync(input);
    } catch (cause) {
      // A plain refusal means nothing was saved. No reply, or a server error, leaves it open.
      if (cause instanceof ApiError && cause.status < 500) setUnconfirmed(false);
      throw cause;
    }
  }

  async function submit() {
    if (saving) return;
    setSavedBill(null);
    if (formError) return setError(formError);
    const groupError = missingGroupError(group, groups, Boolean(editing));
    if (groupError) return setError(groupError);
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
          bill = await addPhoto.mutateAsync({ billId: bill.id, photo: uri });
        } catch (cause) {
          dropSent(newPhotos.slice(0, index));
          setStoredPhotos(bill.photos ?? []);
          setUnfinishedId(bill.id);
          setUnconfirmed(false);
          setSavedBill(bill);
          setError(
            `Bill saved, but a photo didn't upload: ${cause instanceof Error ? cause.message : "try again"}`,
          );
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
  const pickedGroup = groups.find((item) => groupValue(item) === group);
  const photoOf = (name: string) =>
    pickedGroup?.memberPhotos?.[pickedGroup.members.findIndex((member) => sameName(member, name))];
  const knownGroup = !group || groups.some((item) => groupValue(item) === group);
  const shownError = error || (amount ? formError : "");
  return (
    <>
      <PageHeader large title={editing ? "Edit bill" : "New expense"} subtitle="Split a bill">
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
                <Amount weight="600" size={20} color="success">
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
        <Card tone="card" style={{ padding: 24 }}>
          <Row between>
            <Label>Amount</Label>
            <View style={{ borderRadius: 999, backgroundColor: c.container }}>
              <Select
                compact
                label="Currency"
                color="mutedForeground"
                value={currency}
                options={currencyOptions}
                onChange={setPickedCurrency}
              />
            </View>
          </Row>
          <Row gap={4}>
            <T font="display" weight="800" size={32} color="mutedForeground">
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
              style={{
                flex: 1,
                // 40 fits Android's line box; the margins keep the row at 36.
                height: 40,
                minHeight: 40,
                marginVertical: -2,
                paddingHorizontal: 0,
                paddingVertical: 0,
                borderWidth: 0,
                borderRadius: 0,
                backgroundColor: "transparent",
                fontFamily: fonts.display["800"],
                fontSize: 32,
                letterSpacing: -0.64,
              }}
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
          <Row style={{ alignItems: "flex-end", marginTop: 4 }}>
            <Select
              label="Group"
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

        <Card>
          <Row between>
            <Title size={16}>Who paid</Title>
            <Pill wide label={`Paid by ${isSelf(paidBy) ? "You" : paidBy}`} />
          </Row>
          <Chips
            tiny
            label="Who paid"
            value={paidBy}
            options={participants.map((name) => ({
              value: name,
              label: isSelf(name) ? "You" : name,
            }))}
            onChange={setPickedPayer}
          />
          <Row between wrap>
            <Title size={16}>Split type</Title>
            <Pill
              color={formError ? "mutedForeground" : "success"}
              label={formError ? money(total) : `Matches ${money(total)} · 100%`}
            />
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
            <Row between gap={12}>
              <Label>Split by</Label>
              <View style={{ flex: 1, maxWidth: 244 }}>
                <Chips
                  even
                  tiny
                  label="Split by"
                  value={mode}
                  options={[
                    { value: "percentage", label: "Percentage (%)" },
                    { value: "exact", label: `Amount (${symbol})` },
                  ]}
                  onChange={switchTo}
                />
              </View>
            </Row>
          )}
        </Card>

        <View style={{ gap: 8 }}>
          <Row between wrap>
            <Title size={16}>Members ({count})</Title>
            <T size={12} color="mutedForeground">
              {remainingText(mode, total, exactSum, percentSum, money)}
            </T>
          </Row>
          {participants.map((name) => {
            const share = shareOf(name);
            // The boxes show both sides of a share; only the one being split by can be typed in.
            const box = (kind: "percentage" | "exact", shown: string, width: number) => (
              <Row
                gap={0}
                style={{
                  minHeight: 30,
                  width,
                  paddingHorizontal: 8,
                  borderRadius: 16,
                  borderWidth: 1,
                  borderColor: mode === kind ? c.input : tint(c.border, 0.5),
                  backgroundColor: mode === kind ? c.card : c.container,
                }}
              >
                {kind === "exact" && (
                  <T font="mono" color="mutedForeground">
                    {symbol}
                  </T>
                )}
                {mode === kind ? (
                  <TextInput
                    accessibilityLabel={`${name} ${kind === "exact" ? "amount" : "percentage"}`}
                    placeholder={kind === "exact" ? "0.00" : "0"}
                    placeholderTextColor={c.mutedForeground}
                    {...cursorColors(c)}
                    keyboardType="decimal-pad"
                    value={values[name] ?? ""}
                    onChangeText={(value) => {
                      setError("");
                      (kind === "exact" ? setExact : setPercent)((x) => ({ ...x, [name]: value }));
                    }}
                    hitSlop={7}
                    style={{
                      flex: 1,
                      padding: 0,
                      textAlign: "right",
                      color: c.foreground,
                      fontFamily: fonts.mono["500"],
                      fontSize: 14,
                    }}
                  />
                ) : (
                  <Amount style={{ flex: 1, textAlign: "right" }}>{shown}</Amount>
                )}
                {kind === "percentage" && (
                  <T font="mono" color="mutedForeground">
                    %
                  </T>
                )}
              </Row>
            );
            return (
              <Card key={name} style={{ padding: 12 }}>
                <Row>
                  <Avatar name={name} photo={photoOf(name)} size={36} />
                  <View style={{ flex: 1, gap: 4 }}>
                    <T font="display" weight="600" size={16} numberOfLines={1}>
                      {isSelf(name) ? "You" : name}
                    </T>
                    <T size={12} color={name === paidBy ? "success" : "mutedForeground"}>
                      {name === paidBy ? "Paid" : "Owes"}
                    </T>
                  </View>
                  <Row gap={4}>
                    {box("percentage", String(percentShareOf(name)), 70)}
                    {box(
                      "exact",
                      share.toFixed(SUPPORTED_CURRENCIES[currency].decimals),
                      82 + 8 * (symbol.length - 1),
                    )}
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Remove ${name}`}
                      hitSlop={{ top: 12, bottom: 12, left: 0, right: 12 }}
                      onPress={() => removeMember(name)}
                      style={{ padding: 2 }}
                    >
                      <X size={16} color={c.mutedForeground} />
                    </Pressable>
                  </Row>
                </Row>
              </Card>
            );
          })}
          <Row>
            <Input
              accessibilityLabel="Add participant"
              placeholder="Member name"
              maxLength={100}
              value={memberDraft}
              onChangeText={setMemberDraft}
              submitBehavior="submit"
              onSubmitEditing={addMember}
              style={{ flex: 1, minHeight: 38, paddingHorizontal: 12, paddingVertical: 8 }}
            />
            <Button small icon={UserRoundPlus} label="Add" onPress={addMember} />
          </Row>
        </View>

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
