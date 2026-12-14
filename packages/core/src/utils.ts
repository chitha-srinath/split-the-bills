import { DEFAULT_CURRENCY, REFERENCE_FX_RATES, SUPPORTED_CURRENCIES } from "./constants.js";
import type {
  Bill,
  BillLineItem,
  BillSplit,
  LegacyBillRecord,
  NetTransfer,
  SplitMode,
  SupportedCurrencyCode,
} from "./types.js";
import type { BillSplitInput } from "./schemas.js";

/**
 * Retrieve decimal precision for an ISO currency code.
 * Defaults to 2 for unknown currencies, 0 for JPY.
 */
export function getCurrencyDecimals(currencyCode?: string): number {
  if (!currencyCode) return 2;
  const code = currencyCode.toUpperCase();
  if (code in SUPPORTED_CURRENCIES) {
    return SUPPORTED_CURRENCIES[code as keyof typeof SUPPORTED_CURRENCIES].decimals;
  }
  try {
    return (
      new Intl.NumberFormat("en-US", {
        style: "currency",
        currency: code,
      }).resolvedOptions().maximumFractionDigits ?? 2
    );
  } catch {
    return 2;
  }
}

/**
 * Round an amount according to currency decimal rules.
 * Safely handles NaN, Infinity, and normalizes -0 to 0.
 */
export function roundToCurrency(amount: number, currencyCode: string = DEFAULT_CURRENCY): number {
  if (!Number.isFinite(amount)) return 0;
  const decimals = getCurrencyDecimals(currencyCode);
  const factor = 10 ** decimals;
  const rounded = Math.round((amount + Math.sign(amount) * 1e-12) * factor) / factor;
  return Object.is(rounded, -0) ? 0 : rounded;
}

export function convertCurrency(amount: number, fromCurrency: string, toCurrency: string): number {
  if (!Number.isFinite(amount)) return 0;
  const from = fromCurrency.trim().toUpperCase();
  const to = toCurrency.trim().toUpperCase();
  if (from === to || !(from in REFERENCE_FX_RATES) || !(to in REFERENCE_FX_RATES)) {
    return roundToCurrency(amount, to);
  }
  const converted =
    (amount / REFERENCE_FX_RATES[from as SupportedCurrencyCode]) *
    REFERENCE_FX_RATES[to as SupportedCurrencyCode];
  return roundToCurrency(converted, to);
}

export interface ComputeItemizedSplitsParams {
  totalAmount: number;
  currency?: string;
  items: readonly BillLineItem[];
  /** Added on top of totalAmount and split equally among everyone with an item (e.g. tax and tip). */
  equalExtra?: number;
}

export interface ComputeItemizedSplitsResult {
  roundedTotal: number;
  splits: BillSplit[];
}

export function computeItemizedSplits(
  params: ComputeItemizedSplitsParams,
): ComputeItemizedSplitsResult {
  const currency = params.currency || DEFAULT_CURRENCY;
  const factor = 10 ** getCurrencyDecimals(currency);
  if (params.equalExtra) {
    const result = computeItemizedSplits({ ...params, equalExtra: undefined });
    const count = result.splits.length;
    // Nobody has an item, so nobody can carry the extra; it stays out of the total.
    if (count === 0) return result;
    const extraMinor = Math.max(
      0,
      Math.round(roundToCurrency(params.equalExtra, currency) * factor),
    );
    const base = Math.floor(extraMinor / count);
    let remainder = extraMinor - base * count;
    return {
      roundedTotal: (Math.round(result.roundedTotal * factor) + extraMinor) / factor,
      splits: result.splits.map((split) => ({
        ...split,
        amount: (Math.round(split.amount * factor) + base + (remainder-- > 0 ? 1 : 0)) / factor,
      })),
    };
  }
  const roundedTotal = roundToCurrency(params.totalAmount, currency);
  const totalMinor = Math.max(0, Math.round(roundedTotal * factor));
  const order: string[] = [];
  const amounts = new Map<string, number>();

  for (const item of params.items ?? []) {
    if (!Number.isFinite(item.amount) || item.amount < 0) continue;
    const participants = [
      ...new Set(item.participants.map((value) => value.trim()).filter(Boolean)),
    ];
    if (participants.length === 0) continue;
    for (const participant of participants) {
      if (!amounts.has(participant)) {
        order.push(participant);
        amounts.set(participant, 0);
      }
    }
    const itemMinor = Math.max(0, Math.round(roundToCurrency(item.amount, currency) * factor));
    const base = Math.floor(itemMinor / participants.length);
    let remainder = itemMinor - base * participants.length;
    for (const participant of participants) {
      amounts.set(participant, (amounts.get(participant) ?? 0) + base + (remainder-- > 0 ? 1 : 0));
    }
  }

  if (order.length === 0 || totalMinor === 0) {
    return {
      roundedTotal: totalMinor / factor,
      splits: order.map((participant) => ({ participant, amount: 0, settled: false })),
    };
  }

  const subtotal = order.reduce((sum, participant) => sum + (amounts.get(participant) ?? 0), 0);
  if (subtotal === 0) {
    const base = Math.floor(totalMinor / order.length);
    let remainder = totalMinor - base * order.length;
    for (const participant of order) amounts.set(participant, base + (remainder-- > 0 ? 1 : 0));
  } else {
    const subtotalBig = BigInt(subtotal);
    const totalBig = BigInt(totalMinor);
    const exact = order.map((participant, index) => {
      const shareBig = BigInt(amounts.get(participant) ?? 0);
      const numerator = shareBig * totalBig;
      const remainder = numerator % subtotalBig;
      const floor = Number((numerator - remainder) / subtotalBig);
      return {
        participant,
        index,
        floor,
        remainder,
      };
    });
    for (const allocation of exact) {
      amounts.set(allocation.participant, allocation.floor);
    }
    let leftover = totalMinor - exact.reduce((sum, allocation) => sum + allocation.floor, 0);
    exact.sort((a, b) =>
      a.remainder === b.remainder ? a.index - b.index : b.remainder > a.remainder ? 1 : -1,
    );
    for (let index = 0; leftover > 0; index = (index + 1) % exact.length) {
      const participant = exact[index].participant;
      amounts.set(participant, (amounts.get(participant) ?? 0) + 1);
      leftover--;
    }
  }

  return {
    roundedTotal: totalMinor / factor,
    splits: order.map((participant) => ({
      participant,
      amount: (amounts.get(participant) ?? 0) / factor,
      settled: false,
    })),
  };
}

/** Parameters for computing bill splits */
export interface ComputeBillSplitsParams {
  totalAmount: number;
  currency?: string;
  participants: string[];
  paidBy: string;
  splitMode?: SplitMode;
  splits?: BillSplitInput[];
  customAmounts?: Record<string, number>;
  customPercentages?: Record<string, number>;
}

type SplitCalculator = (
  params: ComputeBillSplitsParams,
  totalMinor: number,
  factor: number,
) => BillSplit[];

const equalSplits: SplitCalculator = (params, totalMinor, factor) => {
  const count = params.participants.length;
  const baseMinor = Math.floor(totalMinor / count);
  const remainder = totalMinor - baseMinor * count;

  return params.participants.map((participant, index) => {
    const minor = baseMinor + (index < remainder ? 1 : 0);
    const inputSplit = params.splits?.find((s) => s.participant === participant);
    return {
      participant,
      amount: minor / factor,
      settled: Boolean(inputSplit?.settled),
    };
  });
};

const exactSplits: SplitCalculator = (params, totalMinor, factor) => {
  const splits = params.participants.map((participant) => {
    const inputSplit = params.splits?.find((s) => s.participant === participant);
    const rawAmount = params.customAmounts?.[participant] ?? inputSplit?.amount ?? 0;
    const minor = Math.round(rawAmount * factor);
    return {
      participant,
      minor,
      settled: Boolean(inputSplit?.settled),
    };
  });

  const sumMinor = splits.reduce((acc, s) => acc + s.minor, 0);
  let diff = totalMinor - sumMinor;

  if (diff !== 0) {
    for (let i = 0; i < splits.length && diff !== 0; i++) {
      const step = Math.sign(diff);
      if (splits[i].minor + step >= 0) {
        splits[i].minor += step;
        diff -= step;
      }
    }
  }

  return splits.map((s) => ({
    participant: s.participant,
    amount: s.minor / factor,
    settled: s.settled,
  }));
};

const percentageSplits: SplitCalculator = (params, totalMinor, factor) => {
  const count = params.participants.length;
  const inputs = params.participants.map((participant) => {
    const inputSplit = params.splits?.find((s) => s.participant === participant);
    const pct = params.customPercentages?.[participant] ?? inputSplit?.percentage ?? 100 / count;
    return { participant, pct, settled: Boolean(inputSplit?.settled) };
  });
  // Divide by the real sum, not 100: the schema lets percentages miss 100 by 0.01, and the
  // shares must still add up to the total, so the leftover below is always under one per person.
  const pctSum = inputs.reduce((sum, input) => sum + input.pct, 0) || 100;
  const allocations = inputs.map(({ participant, pct, settled }, idx) => {
    const exactMinor = (totalMinor * pct) / pctSum;
    const floorMinor = Math.floor(exactMinor);
    return { participant, idx, pct, floorMinor, fraction: exactMinor - floorMinor, settled };
  });

  const sumFloor = allocations.reduce((acc, a) => acc + a.floorMinor, 0);
  const remainder = totalMinor - sumFloor;

  const sortedByFraction = [...allocations].sort((a, b) => {
    const diff = b.fraction - a.fraction;
    if (Math.abs(diff) > 1e-9) return diff;
    return a.idx - b.idx;
  });

  const minorMap = new Map<string, number>();
  for (const a of allocations) {
    minorMap.set(a.participant, a.floorMinor);
  }

  for (let i = 0; i < remainder && i < sortedByFraction.length; i++) {
    const p = sortedByFraction[i].participant;
    minorMap.set(p, (minorMap.get(p) ?? 0) + 1);
  }

  return allocations.map((a) => ({
    participant: a.participant,
    amount: (minorMap.get(a.participant) ?? 0) / factor,
    percentage: a.pct,
    settled: a.settled,
  }));
};

const splitCalculators: Record<SplitMode, SplitCalculator> = {
  equal: equalSplits,
  exact: exactSplits,
  percentage: percentageSplits,
};

/**
 * Pure split engine computing per-participant amounts with minor unit precision.
 */
export function computeBillSplits(params: ComputeBillSplitsParams): BillSplit[] {
  if (!params.participants || params.participants.length === 0) {
    return [];
  }

  const currency = params.currency || DEFAULT_CURRENCY;
  const splitMode = params.splitMode || "equal";
  const decimals = getCurrencyDecimals(currency);
  const factor = 10 ** decimals;
  const totalRounded = roundToCurrency(params.totalAmount, currency);
  const totalMinor = Math.round(totalRounded * factor);

  return (splitCalculators[splitMode] ?? equalSplits)(params, totalMinor, factor);
}

/**
 * Normalizes legacy database records or partial inputs to strict Bill schema.
 */
export function normalizeLegacyBill(raw: LegacyBillRecord): Bill {
  const id = raw.id ?? (raw._id !== undefined && raw._id !== null ? String(raw._id) : "");
  const rawCurrency = typeof raw.currency === "string" ? raw.currency.trim().toUpperCase() : "";
  const currency = /^[A-Z]{3}$/.test(rawCurrency) ? rawCurrency : DEFAULT_CURRENCY;
  const participants = Array.isArray(raw.participants)
    ? raw.participants.map((p) => String(p).trim()).filter(Boolean)
    : [];
  const paidBy =
    typeof raw.paidBy === "string" && raw.paidBy.trim().length > 0
      ? raw.paidBy.trim()
      : (participants[0] ?? "Unknown");
  const splitMode: SplitMode =
    raw.splitMode === "exact" || raw.splitMode === "percentage" || raw.splitMode === "equal"
      ? raw.splitMode
      : "equal";
  const totalAmount =
    typeof raw.totalAmount === "number" && !isNaN(raw.totalAmount) ? raw.totalAmount : 0;
  const splitAmount =
    participants.length > 0 ? roundToCurrency(totalAmount / participants.length, currency) : 0;

  let splits: BillSplit[];
  if (raw.splits && raw.splits.length > 0) {
    splits = raw.splits.map((s) => ({
      participant: s.participant,
      amount: roundToCurrency(s.amount, currency),
      ...(s.percentage !== undefined ? { percentage: s.percentage } : {}),
      settled: Boolean(s.settled),
    }));
  } else {
    splits = computeBillSplits({
      totalAmount,
      currency,
      participants,
      paidBy,
      splitMode,
    });
  }

  const group =
    typeof raw.group === "string" && raw.group.trim().length > 0 ? raw.group.trim() : null;
  const shareToken =
    typeof raw.shareToken === "string" && raw.shareToken.trim().length > 0
      ? raw.shareToken.trim()
      : null;

  let createdAt: string;
  if (raw.createdAt instanceof Date) {
    createdAt = raw.createdAt.toISOString();
  } else if (typeof raw.createdAt === "string" && !isNaN(Date.parse(raw.createdAt))) {
    createdAt = new Date(raw.createdAt).toISOString();
  } else {
    createdAt = String(raw.createdAt || new Date().toISOString());
  }

  return {
    id,
    title: raw.title ?? "",
    totalAmount,
    participants,
    splitAmount,
    currency,
    paidBy,
    splitMode,
    splits,
    group,
    shareToken,
    ...(raw.category !== undefined ? { category: raw.category } : {}),
    ...(raw.items !== undefined
      ? { items: raw.items.map((item) => ({ ...item, participants: [...item.participants] })) }
      : {}),
    ...(raw.photos?.length ? { photos: [...raw.photos] } : {}),
    createdAt,
  };
}

/** Module-level formatters cache */
const numberFormatCache = new Map<string, Intl.NumberFormat>();

/**
 * Format a number as currency using Intl.NumberFormat with module-level caching.
 */
export function formatCurrency(
  amount: number,
  currencyCode: string = DEFAULT_CURRENCY,
  locale?: string,
): string {
  const safeAmount = Number.isFinite(amount) ? (Object.is(amount, -0) ? 0 : amount) : 0;
  const rawCode = typeof currencyCode === "string" ? currencyCode.trim().toUpperCase() : "";
  const code = /^[A-Z]{3}$/.test(rawCode) ? rawCode : DEFAULT_CURRENCY;
  const decimals = getCurrencyDecimals(code);
  const loc = locale?.trim() || "en-US";
  const cacheKey = `${loc}|${code}|${decimals}`;

  let formatter = numberFormatCache.get(cacheKey);
  if (!formatter) {
    try {
      formatter = new Intl.NumberFormat(loc, {
        style: "currency",
        currency: code,
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
      });
    } catch {
      formatter = new Intl.NumberFormat("en-US", {
        style: "currency",
        currency: DEFAULT_CURRENCY,
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      });
    }
    numberFormatCache.set(cacheKey, formatter);
  }

  return formatter.format(safeAmount);
}

/**
 * Calculate simplified net balance transfers grouped by currency.
 */
export function calculateNetBalances(bills: readonly Bill[]): NetTransfer[] {
  const currencyBalances = new Map<string, Map<string, number>>();
  // Names match ignoring case, like the rest of the analytics; the first spelling seen is shown.
  const displayNames = new Map<string, string>();
  const keyOf = (name: string) => {
    const key = name.trim().toLowerCase();
    if (!displayNames.has(key)) displayNames.set(key, name.trim());
    return key;
  };

  for (const bill of bills) {
    const currency = bill.currency || DEFAULT_CURRENCY;
    const decimals = getCurrencyDecimals(currency);
    const factor = 10 ** decimals;

    let balanceMap = currencyBalances.get(currency);
    if (!balanceMap) {
      balanceMap = new Map<string, number>();
      currencyBalances.set(currency, balanceMap);
    }

    const paidBy = keyOf(bill.paidBy ?? bill.participants?.[0] ?? "Unknown");
    const splits = bill.splits ?? [];

    for (const split of splits) {
      if (split.settled) continue;
      const participant = keyOf(split.participant);
      if (participant === paidBy) continue;
      if (split.amount <= 0) continue;

      const minor = Math.round(split.amount * factor);
      balanceMap.set(paidBy, (balanceMap.get(paidBy) ?? 0) + minor);
      balanceMap.set(participant, (balanceMap.get(participant) ?? 0) - minor);
    }
  }

  const transfers: NetTransfer[] = [];
  const sortedCurrencies = [...currencyBalances.keys()].sort();

  for (const currency of sortedCurrencies) {
    const balanceMap = currencyBalances.get(currency)!;
    const decimals = getCurrencyDecimals(currency);
    const factor = 10 ** decimals;

    const creditors: { name: string; amount: number }[] = [];
    const debtors: { name: string; amount: number }[] = [];

    for (const [key, balance] of balanceMap.entries()) {
      const name = displayNames.get(key) ?? key;
      if (balance > 0) {
        creditors.push({ name, amount: balance });
      } else if (balance < 0) {
        debtors.push({ name, amount: -balance });
      }
    }

    creditors.sort((a, b) => b.amount - a.amount || a.name.localeCompare(b.name));
    debtors.sort((a, b) => b.amount - a.amount || a.name.localeCompare(b.name));

    let c = 0;
    let d = 0;

    while (c < creditors.length && d < debtors.length) {
      const creditor = creditors[c];
      const debtor = debtors[d];
      const settledMinor = Math.min(creditor.amount, debtor.amount);

      if (settledMinor > 0) {
        transfers.push({
          currency,
          from: debtor.name,
          to: creditor.name,
          amount: settledMinor / factor,
        });
      }

      creditor.amount -= settledMinor;
      debtor.amount -= settledMinor;

      if (creditor.amount === 0) c++;
      if (debtor.amount === 0) d++;
    }
  }

  return transfers;
}

/** "Chrome on Windows" from a User-Agent header; used for session lists and sign-in alerts. */
export function describeUserAgent(userAgent?: string | null): string {
  const ua = userAgent ?? "";
  // Order matters: Edge and Opera also say "Chrome", and Chrome also says "Safari".
  const browser = /Edg\//.test(ua)
    ? "Edge"
    : /OPR\//.test(ua)
      ? "Opera"
      : /Firefox\//.test(ua)
        ? "Firefox"
        : /Chrome\//.test(ua)
          ? "Chrome"
          : /Safari\//.test(ua)
            ? "Safari"
            : null;
  const os = /iPhone|iPad|iPod/.test(ua)
    ? "iOS"
    : /Android/.test(ua)
      ? "Android"
      : /Windows/.test(ua)
        ? "Windows"
        : /Mac OS X|Macintosh/.test(ua)
          ? "macOS"
          : /Linux/.test(ua)
            ? "Linux"
            : null;
  if (browser && os) return `${browser} on ${os}`;
  return browser ?? os ?? "Unknown device";
}
