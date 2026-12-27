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
        <Loading label="Loading your balances…" />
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
      <Screen onRefresh={refresh}>
        <Card>
          <T weight="600" color="mutedForeground">
            Net balance
          </T>
          <Amount font="display" weight="700" size={32}>
            {format(0)}
          </Amount>
          <T color="mutedForeground">No active balances yet</T>
        </Card>
        <EmptyState
          icon={UserPlus}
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
    <Screen onRefresh={refresh}>
      <Card style={{ backgroundColor: c.primary, borderWidth: 0, padding: 20, gap: 14 }}>
        <Row between>
          <T weight="600" color="primaryForeground">
            Net balance
          </T>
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
          <Amount font="display" weight="700" size={34} color="primaryForeground">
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
        <Button kind="card" icon={Plus} label="Add bill" onPress={() => router.push("/split")} />
        <Row>
          <Button
            grow
            kind="onPrimary"
            icon={Users}
            label="Add group"
            onPress={() => router.push("/groups/new")}
          />
          <AddFriendButton grow kind="onPrimary" />
        </Row>
      </Card>

      <Row between>
        <Title>Recent groups</Title>
        <Button small icon={ArrowRight} label="All groups" onPress={() => router.push("/groups")} />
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

      <Title>Top amount you owe & IOUs</Title>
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
              <Avatar name={other} photo={photoOnBill(bill, other, user.id, groupList)} size={44} />
              <View style={{ flex: 1 }}>
                <T font="display" weight="600" size={15}>
                  {bill.title}
                </T>
                <T size={13} color="mutedForeground">
                  {owedToYou ? `${split.participant} owes you` : `You owe ${bill.paidBy}`} ·{" "}
                  {bill.group ?? agoLabel(bill.createdAt)}
                </T>
              </View>
              {(owedToYou || !canSettle) && (
                <Amount color={owedToYou ? "success" : "primary"} style={{ maxWidth: "35%" }}>
                  {owedToYou ? "+" : "-"}
                  {amount}
                </Amount>
              )}
            </Row>
            {canSettle && (
              <Button
                kind="primary"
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
          </Card>
        );
      })}
    </Screen>
  );
}
