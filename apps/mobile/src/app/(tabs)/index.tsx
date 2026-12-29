import {
  agoLabel,
  canEditBill,
  computeNetBalanceSummary,
  convertCurrency,
  photoOnBill,
  selfAliasesFor,
  selfOpenShares,
  type Bill,
} from "@bill-splitter/core";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { ArrowRight, Plus, UserPlus, Users } from "lucide-react-native";
import { View } from "react-native";
import { ApproxNote, GroupCard } from "../../components/bits";
import { AddFriendButton } from "../../components/friends";
import { EmptyState, ErrorState, Loading } from "../../components/states";
import {
  Amount,
  Avatar,
  Button,
  Card,
  confirm,
  Pill,
  REST_SHADOW,
  Row,
  Screen,
  Select,
  T,
  Title,
} from "../../components/ui";
import { currencyOptions, setCurrency, useCurrency } from "../../hooks/use-currency";
import { useSelfAliases } from "../../hooks/use-self-aliases";
import { useSettle } from "../../hooks/use-settle";
import { billsQueryOptions, groupsQueryOptions } from "../../lib/api";
import { useUser } from "../../lib/auth-client";
import { useColors } from "../../theme";

type OpenShare = ReturnType<typeof selfOpenShares>[number] & { bill: Bill };

export default function HomePage() {
  const c = useColors();
  const router = useRouter();
  const user = useUser();
  const { currency, format } = useCurrency();
  const { selfAliases } = useSelfAliases();
  const bills = useQuery(billsQueryOptions(user?.id, { includeShared: true }));
  const groups = useQuery(groupsQueryOptions(user?.id, currency));
  const { settle, settling } = useSettle();
  if (!user || bills.isPending || groups.isPending)
    return (
      <Screen>
        <Loading shape="home" label="Loading your balances…" />
      </Screen>
    );
  const refresh = () => Promise.all([bills.refetch(), groups.refetch()]);
  // Not isError: a failed refresh keeps the balances already on screen.
  if (!bills.data || !groups.data)
    return (
      <Screen>
        <ErrorState
          title="Could not load your workspace"
          retrying={bills.isFetching || groups.isFetching}
          onRetry={() => void refresh()}
        />
      </Screen>
    );
  const groupList = groups.data;
  // Bills in a shared group you left count for nothing.
  const aliasesOn = (bill: Bill) => selfAliasesFor(bill, user.id, selfAliases, groupList) ?? [];
  const summary = computeNetBalanceSummary(bills.data, aliasesOn, currency);
  // Your debts first, then what friends owe you, each largest first.
  const shown = ({ bill, split }: OpenShare) =>
    convertCurrency(split.amount, bill.currency ?? currency, currency);
  const open = bills.data
    .flatMap((bill) => selfOpenShares(bill, aliasesOn(bill)).map((share) => ({ bill, ...share })))
    .sort((a, b) => Number(a.owedToYou) - Number(b.owedToYou) || shown(b) - shown(a));

  if (bills.data.length === 0 && groupList.length === 0)
    return (
      <Screen gap={24} onRefresh={refresh}>
        <Card style={{ padding: 24, gap: 8 }}>
          <Row between>
            <Pill wide color="mutedForeground" label="Net balance" />
            <T size={12} weight="500" color="mutedForeground">
              All settled
            </T>
          </Row>
          <Amount font="display" weight="800" size={32}>
            {format(0)}
          </Amount>
          <T color="mutedForeground">No active balances yet</T>
        </Card>
        <EmptyState
          icon={Users}
          title="No groups or bills yet"
          body="Create your first group to start splitting dinner, rent, or trips with friends."
        >
          <Button
            kind="primary"
            icon={Plus}
            label="Create group"
            onPress={() => router.push("/groups/new")}
          />
          <Button icon={UserPlus} label="Add friends" onPress={() => router.navigate("/friends")} />
        </EmptyState>
      </Screen>
    );

  async function askToSettle({ bill, split, owedToYou }: OpenShare) {
    const whose = owedToYou ? `${split.participant}'s` : "your";
    // The bill's own currency: a converted amount would be the wrong one to pay.
    const amount = format(split.amount, bill.currency);
    if (
      await confirm(
        "Mark as paid?",
        `Mark ${whose} ${amount} for "${bill.title}" as paid?`,
        "Mark as paid",
      )
    )
      settle({
        billId: bill.id,
        participant: split.participant,
        amount: split.amount,
        currency: bill.currency,
        paidBy: bill.paidBy,
        settled: true,
      });
  }

  return (
    <Screen gap={24} onRefresh={refresh}>
      <Card style={{ backgroundColor: c.primary, borderWidth: 0, padding: 24, gap: 16 }}>
        <Row between>
          <View
            style={{
              borderRadius: 999,
              paddingHorizontal: 12,
              paddingVertical: 4,
              backgroundColor: "#00000033",
            }}
          >
            <T size={12} weight="500" color="primaryForeground">
              Net balance
            </T>
          </View>
          <View style={{ borderRadius: 999, backgroundColor: "#00000033" }}>
            <Select
              compact
              label="Display currency"
              color="primaryForeground"
              value={currency}
              options={currencyOptions}
              onChange={setCurrency}
            />
          </View>
        </Row>
        <View style={{ gap: 4 }}>
          <Amount font="display" weight="800" size={32} color="primaryForeground">
            {(summary.netAmount > 0 ? "+" : "") + format(summary.netAmount)}
          </Amount>
          <T color="primaryForeground">
            Friends owe you {format(summary.owedToYou)} · You owe {format(summary.youOwe)}
          </T>
          <ApproxNote
            onPrimary
            currencies={open.map(({ bill }) => bill.currency)}
            currency={currency}
          />
        </View>
        <View style={{ gap: 8 }}>
          <Button
            kind="card"
            icon={Plus}
            label="Add bill"
            style={{ borderRadius: 16 }}
            onPress={() => router.push("/split")}
          />
          <Row>
            <Button
              grow
              kind="onPrimary"
              icon={UserPlus}
              label="Add group"
              style={{ borderRadius: 16 }}
              onPress={() => router.push("/groups/new")}
            />
            <AddFriendButton grow kind="onPrimary" style={{ borderRadius: 16 }} />
          </Row>
        </View>
      </Card>

      <View style={{ gap: 12 }}>
        <Row between>
          <Title>Recent groups</Title>
          <Button
            tiny
            kind="card"
            iconAfter
            icon={ArrowRight}
            label="Show all groups"
            style={{ boxShadow: REST_SHADOW }}
            onPress={() => router.push("/groups")}
          />
        </Row>
        {groupList.length === 0 ? (
          <Card>
            <T>No active groups yet.</T>
          </Card>
        ) : (
          <Row wrap gap={12} style={{ alignItems: "stretch" }}>
            {groupList.slice(0, 4).map((group) => (
              <GroupCard key={group.id} group={group} format={format} />
            ))}
          </Row>
        )}
      </View>

      <View style={{ gap: 8 }}>
        <Row between style={{ marginBottom: 4 }}>
          <Title style={{ flexShrink: 1 }}>Top amount you owe & IOUs</Title>
          {open.some(({ bill }) => canEditBill(bill, user.id)) && (
            <T size={12} weight="500" color="mutedForeground">
              Tap to settle
            </T>
          )}
        </Row>
        {open.length === 0 && (
          <Card>
            <T>Nothing open. Nice work.</T>
          </Card>
        )}
        {open.map((share) => {
          const { bill, split, owedToYou } = share;
          const other = owedToYou ? split.participant : (bill.paidBy ?? "?");
          const amount = format(split.amount, bill.currency);
          const canSettle = canEditBill(bill, user.id);
          return (
            <Card key={`${bill.id}-${split.participant}`}>
              <Row gap={12}>
                <Avatar
                  name={other}
                  photo={photoOnBill(bill, other, user.id, groupList)}
                  size={44}
                />
                <View style={{ flex: 1 }}>
                  <T font="display" weight="600" size={16}>
                    {bill.title}
                  </T>
                  <T color="mutedForeground">
                    {owedToYou ? `${split.participant} owes you` : `You owe ${bill.paidBy}`} ·{" "}
                    {bill.group ?? agoLabel(bill.createdAt)}
                  </T>
                </View>
                <View style={{ maxWidth: "42%", alignItems: "flex-end", gap: 6 }}>
                  {(owedToYou || !canSettle) && (
                    <Amount color={owedToYou ? "success" : "primary"}>
                      {owedToYou ? "+" : "-"}
                      {amount}
                    </Amount>
                  )}
                  {canSettle && (
                    <Button
                      small
                      kind={owedToYou ? "card" : "primary"}
                      label={owedToYou ? "Settle" : `Pay ${amount}`}
                      accessibilityLabel={
                        owedToYou
                          ? `Settle ${bill.title} for ${split.participant}`
                          : `Settle ${bill.title} with ${bill.paidBy}`
                      }
                      disabled={settling}
                      onPress={() => void askToSettle(share)}
                    />
                  )}
                </View>
              </Row>
            </Card>
          );
        })}
      </View>
    </Screen>
  );
}
