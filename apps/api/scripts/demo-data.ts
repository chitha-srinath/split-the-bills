import { computeBillSplits, roundToCurrency, type CreateBillInput } from "@bill-splitter/core";

export const DEMO_ACCOUNT = {
  email: "demo@splitly.local",
  password: "SplitlyDemo123!",
  name: "Aarav Sharma",
  handle: "@aarav_demo",
} as const;

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** Throws unless the target is a local, non-production database, so the public demo login never reaches real data. */
export function assertSafeSeedTarget(
  env: { NODE_ENV?: string; MONGODB_URI: string },
  force: boolean,
): void {
  if (force) return;
  let host = "";
  try {
    host = new URL(env.MONGODB_URI).hostname;
  } catch {
    // Multi-host or unparsable URIs are treated as remote.
  }
  if (env.NODE_ENV === "production" || !LOCAL_HOSTS.has(host)) {
    throw new Error(
      "Refusing to touch demo data outside a local development database. Pass --force to do it anyway.",
    );
  }
}

interface DemoBill extends CreateBillInput {
  createdAt: Date;
  settledParticipants?: string[];
  shareToken?: string;
}

const daysAgo = (days: number) => new Date(Date.now() - days * 24 * 60 * 60 * 1_000);

export function buildDemoBills(): DemoBill[] {
  return [
    {
      title: "Sunday brunch at The Courtyard",
      totalAmount: 4860,
      currency: "INR",
      participants: ["Aarav", "Maya", "Rohan", "Zoya"],
      paidBy: "Aarav",
      splitMode: "equal",
      group: "Weekend crew",
      category: "dining",
      createdAt: daysAgo(2),
      settledParticipants: ["Maya", "Rohan"],
      shareToken: "demo-sunday-brunch",
      items: [
        {
          id: "brunch-1",
          name: "Breakfast platters",
          amount: 2880,
          participants: ["Aarav", "Maya", "Rohan", "Zoya"],
        },
        {
          id: "brunch-2",
          name: "Coffee and juices",
          amount: 1260,
          participants: ["Aarav", "Maya", "Rohan", "Zoya"],
        },
        { id: "brunch-3", name: "Desserts", amount: 720, participants: ["Maya", "Rohan", "Zoya"] },
      ],
    },
    {
      title: "Goa villa — three nights",
      totalAmount: 32750,
      currency: "INR",
      participants: ["Aarav", "Maya", "Rohan", "Zoya", "Kabir"],
      paidBy: "Maya",
      splitMode: "percentage",
      splits: [
        { participant: "Aarav", percentage: 20 },
        { participant: "Maya", percentage: 25 },
        { participant: "Rohan", percentage: 20 },
        { participant: "Zoya", percentage: 20 },
        { participant: "Kabir", percentage: 15 },
      ],
      group: "Goa getaway",
      category: "stays",
      createdAt: daysAgo(9),
      settledParticipants: ["Aarav", "Rohan", "Zoya", "Kabir"],
    },
    {
      title: "Airport cabs",
      totalAmount: 3850,
      currency: "INR",
      participants: ["Aarav", "Maya", "Rohan", "Zoya", "Kabir"],
      paidBy: "Rohan",
      splitMode: "exact",
      splits: [
        { participant: "Aarav", amount: 850 },
        { participant: "Maya", amount: 750 },
        { participant: "Rohan", amount: 850 },
        { participant: "Zoya", amount: 700 },
        { participant: "Kabir", amount: 700 },
      ],
      group: "Goa getaway",
      category: "transit",
      createdAt: daysAgo(10),
      settledParticipants: ["Maya"],
    },
    {
      title: "Flat electricity and internet",
      totalAmount: 6240,
      currency: "INR",
      participants: ["Aarav", "Neel", "Ishita"],
      paidBy: "Ishita",
      splitMode: "equal",
      group: "Indiranagar flat",
      category: "utilities",
      createdAt: daysAgo(17),
    },
    {
      title: "Team lunch in London",
      totalAmount: 186.4,
      currency: "GBP",
      participants: ["Aarav", "Olivia", "Noah", "Amelia"],
      paidBy: "Olivia",
      splitMode: "equal",
      group: "Design offsite",
      category: "meal",
      createdAt: daysAgo(31),
      settledParticipants: ["Aarav", "Olivia", "Noah", "Amelia"],
    },
    {
      title: "Museum and metro passes",
      totalAmount: 128.5,
      currency: "EUR",
      participants: ["Aarav", "Maya"],
      paidBy: "Aarav",
      splitMode: "exact",
      splits: [
        { participant: "Aarav", amount: 72.5 },
        { participant: "Maya", amount: 56 },
      ],
      group: "Europe 2026",
      category: "transit",
      createdAt: daysAgo(48),
      settledParticipants: ["Maya"],
    },
    {
      title: "Birthday cake and decorations",
      totalAmount: 2780,
      currency: "INR",
      participants: ["Aarav", "Maya", "Rohan", "Zoya"],
      paidBy: "Zoya",
      splitMode: "equal",
      group: "Weekend crew",
      category: "other",
      createdAt: daysAgo(65),
      settledParticipants: ["Aarav", "Maya", "Rohan", "Zoya"],
    },
  ];
}

export function toBillDocuments(userId: string, bills: DemoBill[]) {
  return bills.map(({ createdAt, settledParticipants = [], shareToken = null, ...input }) => {
    const currency = input.currency ?? "USD";
    const splits = computeBillSplits(input).map((split) => ({
      ...split,
      settled: settledParticipants.includes(split.participant),
    }));

    return {
      ...input,
      userId,
      currency,
      splitAmount: roundToCurrency(input.totalAmount / input.participants.length, currency),
      splits,
      shareToken,
      createdAt,
      updatedAt: createdAt,
    };
  });
}
