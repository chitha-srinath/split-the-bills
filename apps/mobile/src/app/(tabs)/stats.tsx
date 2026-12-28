import {
  analyticsRangeLabel,
  buildCategoryTotals,
  categoryPeriodLabel,
  computeSpendAnalytics,
  isOwnLedgerBill,
  matchesAnalyticsRange,
  photoOnBill,
  sameName,
  selfAliasesFor,
  type AnalyticsRange,
  type Bill,
} from "@bill-splitter/core";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { ChartColumn } from "lucide-react-native";
import { useState } from "react";
import { View } from "react-native";
import { ApproxNote } from "../../components/bits";
import { CategoryDonut } from "../../components/category-donut";
import { EmptyState, ErrorState, Loading } from "../../components/states";
import {
  Amount,
  Avatar,
  Button,
  Card,
  Chips,
  Pill,
  Row,
  Screen,
  Select,
  T,
  Title,
} from "../../components/ui";
import { currencyOptions, setCurrency, useCurrency } from "../../hooks/use-currency";
import { useSelfAliases } from "../../hooks/use-self-aliases";
import { billsQueryOptions, groupsQueryOptions } from "../../lib/api";
import { useUser } from "../../lib/auth-client";
import { useColors } from "../../theme";

const RANGES: AnalyticsRange[] = ["month", "quarter", "year", "all"];

export default function StatsPage() {
  const c = useColors();
  const router = useRouter();
  const user = useUser();
  const query = useQuery(billsQueryOptions(user?.id, { includeShared: true }));
  // Bills in someone else's group need the groups, to know your name there; others only for photos.
  const hasShared = query.data?.some((bill) => !isOwnLedgerBill(bill, user?.id));
  const hasGroups = query.data?.some((bill) => bill.group);
  const groups = useQuery(groupsQueryOptions(hasGroups ? user?.id : undefined));
  const { currency, format } = useCurrency();
  const { selfAliases } = useSelfAliases();
  const [range, setRange] = useState<AnalyticsRange>("month");

  if (!user || query.isPending || (hasShared && groups.isLoading))
    return (
      <Screen>
        <Loading shape="rows" label="Loading your stats…" />
      </Screen>
    );
  const refresh = () => Promise.all([query.refetch(), hasGroups ? groups.refetch() : null]);
  // Checks for data, not errors: a failed refresh keeps the numbers already on screen.
  if (!query.data || (hasShared && !groups.data))
    return (
      <Screen>
        <ErrorState
          title="Could not load your stats"
          retrying={query.isFetching || groups.isFetching}
          onRetry={() => void refresh()}
        />
      </Screen>
    );

  const groupList = groups.data ?? [];
  const aliasesFor = (bill: Bill) => selfAliasesFor(bill, user.id, selfAliases, groupList);
  const bills = query.data.filter((bill) => aliasesFor(bill) !== null);
  if (!bills.length)
    return (
      <Screen onRefresh={refresh}>
        <EmptyState
          icon={ChartColumn}
          title="No bills yet"
          body="Add a bill to see where your money goes."
        >
          <Button kind="primary" label="Add bill" onPress={() => router.push("/split")} />
        </EmptyState>
      </Screen>
    );

  const summary = computeSpendAnalytics(bills, range, (bill) => aliasesFor(bill) ?? [], currency);
  const partner = summary.topPartner;
  const partnerPhotos = new Set(
    partner &&
      bills
        .filter((bill) =>
          [bill.paidBy, ...bill.participants].some((name) => name && sameName(name, partner.name)),
        )
        .flatMap((bill) => photoOnBill(bill, partner.name, user.id, groupList) ?? []),
  );
  // Two people can share a name across groups; then neither photo is right.
  const partnerPhoto = partnerPhotos.size === 1 ? [...partnerPhotos][0] : null;

  return (
    <Screen gap={24} onRefresh={refresh}>
      <View style={{ gap: 12 }}>
        <Row between>
          <Title size={24}>Spend stats</Title>
          <View style={{ borderRadius: 999, backgroundColor: c.container }}>
            <Select
              compact
              label="Display currency"
              value={currency}
              options={currencyOptions}
              onChange={setCurrency}
            />
          </View>
        </Row>
        <Chips
          label="Time range"
          value={range}
          options={RANGES.map((value) => ({ value, label: analyticsRangeLabel(value) }))}
          onChange={setRange}
        />
        <ApproxNote
          currencies={bills
            .filter((bill) => matchesAnalyticsRange(bill.createdAt, range))
            .map((bill) => bill.currency)}
          currency={currency}
        />
      </View>
      <Row gap={12} style={{ alignItems: "stretch" }}>
        <Card tone="card" style={{ flex: 1, gap: 8 }}>
          <T size={12} weight="500" color="mutedForeground">
            Total split
          </T>
          <Amount font="display" weight="700" size={24}>
            {format(summary.totalSplit)}
          </Amount>
          <T size={12} weight="500" color="success">
            {summary.billCount} {summary.billCount === 1 ? "bill" : "bills"} · {summary.groupCount}{" "}
            {summary.groupCount === 1 ? "group" : "groups"}
          </T>
        </Card>
        <Card tone="card" style={{ flex: 1, gap: 8 }}>
          <T size={12} weight="500" color="mutedForeground">
            Your share
          </T>
          <Amount font="display" weight="700" size={24} color="primary">
            {format(summary.yourShare)}
          </Amount>
          <T size={12} color="mutedForeground">
            {summary.sharePercentage}% of group spend
          </T>
        </Card>
      </Row>
      <Card style={{ padding: 24, gap: 16 }}>
        <Row between>
          <Title>By category</Title>
          <T size={12} color="mutedForeground">
            {categoryPeriodLabel(range)}
          </T>
        </Row>
        <CategoryDonut {...buildCategoryTotals(summary.categories)} format={format} />
      </Card>
      <Card style={{ padding: 24 }}>
        {partner ? (
          <Row gap={12}>
            <Avatar name={partner.name} photo={partnerPhoto} size={48} />
            <View style={{ flex: 1 }}>
              <T size={12} color="mutedForeground">
                Top split partner
              </T>
              <T font="display" weight="600" size={16}>
                {partner.name} · {partner.billCount} {partner.billCount === 1 ? "bill" : "bills"}
              </T>
            </View>
            {partner.settledPercentage !== null && (
              <Pill wide label={`${partner.settledPercentage}% settled`} />
            )}
          </Row>
        ) : (
          <T color="mutedForeground">No partner data yet</T>
        )}
      </Card>
    </Screen>
  );
}
