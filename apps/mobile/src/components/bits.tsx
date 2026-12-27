import {
  agoLabel,
  billBalance,
  dayLabel,
  isSettled,
  shortAge,
  splitLabel,
  toGroupId,
  type Bill,
  type GroupCategory,
  type GroupSummary,
} from "@bill-splitter/core";
import { useRouter } from "expo-router";
import {
  BedDouble,
  Car,
  House,
  Pencil,
  Receipt,
  ShoppingBag,
  Users,
  Utensils,
  Zap,
  type LucideIcon,
} from "lucide-react-native";
import { Pressable, View } from "react-native";
import { tint, useColors } from "../theme";
import { BillPhotoStrip } from "./bill-photos";
import { ShareBillButton } from "./share";
import { Amount, Avatar, Card, IconButton, IconTile, Row, T } from "./ui";

export const groupIcons: Record<GroupCategory, LucideIcon> = {
  Home: House,
  Dining: Utensils,
  Groceries: ShoppingBag,
  Friends: Users,
};

const billIcons: Record<string, LucideIcon> = {
  dining: Utensils,
  meal: Utensils,
  transit: Car,
  stays: BedDouble,
  utilities: Zap,
  groceries: ShoppingBag,
};

/** Says a total mixes currencies: those are converted at fixed rates, not today's. */
export function ApproxNote({
  currencies,
  currency,
  onPrimary,
}: {
  currencies: readonly (string | undefined)[];
  currency: string;
  onPrimary?: boolean;
}) {
  if (currencies.every((code) => !code || code === currency)) return null;
  return (
    <T size={12} color={onPrimary ? "primaryForeground" : "mutedForeground"}>
      Totals are approx.: other currencies use fixed rates.
    </T>
  );
}

const toneOf = (net: number) => (net > 0 ? "success" : net < 0 ? "primary" : "mutedForeground");

function MemberStack({ group }: { group: GroupSummary }) {
  const members = group.members ?? [];
  const shown = members.length > 4 ? 3 : 4;
  return (
    <Row gap={2}>
      {members.slice(0, shown).map((member, i) => (
        <Avatar key={member} name={member} photo={group.memberPhotos?.[i]} size={28} />
      ))}
      {members.length > shown && (
        <Avatar name="more" text={`+${members.length - shown}`} size={28} />
      )}
    </Row>
  );
}

export function GroupCard({
  group,
  format,
  showAge = false,
}: {
  group: GroupSummary;
  format: (amount: number) => string;
  /** The All groups list also shows age and whether an even balance is settled. */
  showAge?: boolean;
}) {
  const c = useColors();
  const router = useRouter();
  const Icon = (group.category && groupIcons[group.category]) || Users;
  const net = group.netBalanceDisplay;
  const due = net < 0 && group.lastActivityAt ? `Due ${shortAge(group.lastActivityAt)}` : null;
  const even =
    showAge && net === 0 && group.billCount > 0
      ? isSettled(group)
        ? "Settled"
        : "Not settled"
      : null;
  const items = `${group.billCount} ${group.billCount === 1 ? "item" : "items"}`;
  const member = group.role === "member";
  const owner = group.ownerName ?? "a friend";
  const badge = due ?? even ?? items;
  const amount = member
    ? `${net < 0 ? "You owe " : net > 0 ? "Owed " : even ? `${even} ` : ""}${format(Math.abs(net))}`
    : `${net > 0 ? "+" : ""}${format(net)}`;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${group.name}, ${member ? `owned by ${owner}` : badge}, ${amount}`}
      onPress={() => router.push(`/groups/${group.id || toGroupId(group.name)}`)}
      style={({ pressed }) => ({
        flexGrow: 1,
        flexBasis: member ? "100%" : "45%",
        opacity: pressed ? 0.75 : 1,
      })}
    >
      <Card style={{ flex: 1, padding: 14, gap: 10, justifyContent: "space-between" }}>
        <Row between>
          {member ? (
            <Row gap={6} style={{ flex: 1 }}>
              <Avatar name={owner} photo={group.ownerPhoto} size={24} />
              <T size={12} color="mutedForeground" numberOfLines={1} style={{ flex: 1 }}>
                Owned by {owner}
              </T>
            </Row>
          ) : (
            <View
              style={{
                borderRadius: 999,
                paddingHorizontal: 8,
                paddingVertical: 3,
                flexShrink: 1,
                backgroundColor: net === 0 ? c.containerHigh : tint(c[toneOf(net)], 0.15),
              }}
            >
              <T size={12} weight="500" color={toneOf(net)} numberOfLines={1}>
                {badge}
              </T>
            </View>
          )}
          <Icon size={18} color={c.mutedForeground} />
        </Row>
        <View>
          <T font="display" weight="600" size={16}>
            {group.name}
          </T>
          <Amount weight="600" color={toneOf(net)}>
            {amount}
          </Amount>
        </View>
        <Row between>
          <MemberStack group={group} />
          {showAge && group.lastActivityAt && !member && (
            <T size={12} color="mutedForeground">
              {shortAge(group.lastActivityAt)}
            </T>
          )}
        </Row>
      </Card>
    </Pressable>
  );
}

/** A bill in a list, with edit and share for whoever added it. */
export function BillRow({
  bill,
  aliases,
  isSelf,
  format,
  readOnly = false,
  canEdit,
}: {
  bill: Bill;
  aliases: readonly string[];
  isSelf: (name: string) => boolean;
  format: (amount: number, currency?: string) => string;
  readOnly?: boolean;
  canEdit: boolean;
}) {
  const router = useRouter();
  const balance = billBalance(bill, aliases);
  const currency = bill.currency ?? "USD";
  return (
    <Card>
      <Row gap={12} style={{ alignItems: "flex-start" }}>
        <IconTile
          icon={billIcons[bill.category ?? ""] ?? Receipt}
          size={40}
          tone="containerHighest"
          color="mutedForeground"
        />
        <View style={{ flex: 1 }}>
          <T font="display" weight="600" size={15}>
            {bill.title}
          </T>
          <T size={13} color="mutedForeground">
            {bill.paidBy && isSelf(bill.paidBy) ? "You" : (bill.paidBy ?? "Someone")} paid{" "}
            {format(bill.totalAmount, currency)} · {splitLabel(bill)}
          </T>
        </View>
        <View style={{ alignItems: "flex-end", maxWidth: "38%" }}>
          <Amount color={balance === 0 ? "foreground" : toneOf(balance)}>
            {balance > 0 ? "+" : ""}
            {format(balance, currency)}
          </Amount>
          <T size={12} color="mutedForeground">
            {readOnly ? agoLabel(bill.createdAt) : dayLabel(bill.createdAt)}
          </T>
        </View>
      </Row>
      {bill.photos?.length ? <BillPhotoStrip billId={bill.id} photos={bill.photos} /> : null}
      {canEdit && (
        <Row style={{ justifyContent: "flex-end" }}>
          <IconButton
            icon={Pencil}
            label={`Edit ${bill.title}`}
            tone="containerHigh"
            onPress={() => router.push({ pathname: "/split", params: { billId: bill.id } })}
          />
          <ShareBillButton bill={bill} />
        </Row>
      )}
    </Card>
  );
}
