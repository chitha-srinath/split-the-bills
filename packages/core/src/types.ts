import type {
  BILL_CATEGORIES,
  GROUP_CATEGORIES,
  SPLIT_MODES,
  SUPPORTED_CURRENCIES,
} from "./constants.js";

/** Supported split modes: equal, exact, or percentage */
export type SplitMode = (typeof SPLIT_MODES)[number];

/** Supported ISO currency codes */
export type SupportedCurrencyCode = keyof typeof SUPPORTED_CURRENCIES;

export type BillCategory = (typeof BILL_CATEGORIES)[number];

/** Currency metadata record */
export interface CurrencyMetadata {
  code: string;
  name: string;
  symbol: string;
  decimals: number;
}

/** Individual participant's split share in a bill */
export interface BillSplit {
  participant: string;
  amount: number;
  percentage?: number;
  settled: boolean;
}

/** A single bill with full split information and metadata */
export interface Bill {
  id: string;
  title: string;
  totalAmount: number;
  participants: string[];
  currency?: string;
  paidBy?: string;
  splitMode?: SplitMode;
  splits?: BillSplit[];
  group?: string | null;
  shareToken?: string | null;
  category?: BillCategory;
  /** Ids of receipt photos, served by GET /bills/:id/photos/:photoId. */
  photos?: string[];
  /** User id of who added the bill: the only person who can change or delete it. */
  createdBy?: string;
  /** Set when the bill was added to a group someone else owns: that owner's user id. */
  groupOwnerId?: string;
  createdAt: string;
}

/** Public bill summary omitting user identifiers and secret tokens */
export interface PublicBillSummary {
  id: string;
  title: string;
  totalAmount: number;
  currency?: string;
  paidBy?: string;
  splitMode?: SplitMode;
  splits?: BillSplit[];
  participants: string[];
  group?: string | null;
  category?: BillCategory;
  createdAt: string;
}

/** Simplified net transfer between two participants in a specific currency */
export interface NetTransfer {
  currency: string;
  from: string;
  to: string;
  amount: number;
}

/** Legacy database bill document shape for schema normalization */
export interface LegacyBillRecord {
  id?: string;
  _id?: unknown;
  title: string;
  totalAmount: number;
  participants: string[];
  currency?: string | null;
  paidBy?: string | null;
  splitMode?: SplitMode | string | null;
  splits?: Array<{
    participant: string;
    amount: number;
    percentage?: number;
    settled?: boolean;
  }> | null;
  group?: string | null;
  shareToken?: string | null;
  category?: BillCategory;
  photos?: string[];
  createdAt: string | Date;
}

export interface UserProfilePreferences {
  userId: string;
  handle: string | null;
  defaultCurrency: SupportedCurrencyCode;
  emailNotifications: boolean;
  /** An image URL (a small data URL without photo storage), or null for initials. */
  avatar: string | null;
  updatedAt: string;
}

/** Permission to send one photo straight to photo storage: POST `fields` plus the `file` to `url`. */
export interface PhotoUpload {
  url: string;
  fields: Record<string, string>;
}

export type ProfileResponse = UserProfilePreferences & {
  name: string | null;
  email: string | null;
};

export type GroupCategory = (typeof GROUP_CATEGORIES)[number];
/** A group member name tied to a friend's account, so they can view the group and add bills to it. */
export interface MemberLink {
  name: string;
  userId: string;
}

export interface CreateGroupInput {
  name: string;
  category: GroupCategory;
  members: string[];
  memberLinks?: MemberLink[];
}

export interface GroupSummary {
  category?: GroupCategory;
  id: string;
  name: string;
  billCount: number;
  currencies: string[];
  members: string[];
  totalSpendDisplay: number;
  netBalanceDisplay: number;
  /** You owe or are owed on some bill here, even when it cancels out to a zero balance. */
  hasOpenDebts?: boolean;
  transfers: NetTransfer[];
  memberLinks?: MemberLink[];
  /** "member" for a group another user owns: you can add bills, but not change the group. */
  role?: "owner" | "member";
  /** For a member: the owner's user id. */
  ownerId?: string;
  ownerName?: string | null;
  ownerPhoto?: string | null;
  /** Photo URLs in the order of `members`; null for a name without an account or a photo. */
  memberPhotos?: (string | null)[];
  /** For a member: the member name that is you, so balances read from your side. */
  selfName?: string;
  /** When the newest bill was added, or undefined for a group with no bills. */
  lastActivityAt?: string;
}

export interface GroupDetail {
  group: GroupSummary;
  bills: Bill[];
}

export interface NetBalanceSummary {
  netAmount: number;
  owedToYou: number;
  youOwe: number;
  openBillCount: number;
  currencyCount: number;
}

export interface SpendAnalyticsSummary {
  billCount: number;
  currencyCount: number;
  totalSplit: number;
  yourShare: number;
  sharePercentage: number;
  /** Distinct groups the bills belong to. */
  groupCount: number;
  categories: Array<{ category: BillCategory; amount: number; percentage: number }>;
  /** settledPercentage: share of what they owed you that they settled, null when they owed nothing. */
  topPartner: { name: string; billCount: number; settledPercentage: number | null } | null;
}

export interface FriendPerson {
  userId: string;
  name: string;
  handle: string | null;
  /** Their photo's URL, when they have one. */
  avatar?: string | null;
}

/** `id` is the friendship id used to accept or remove it. */
export interface FriendEntry extends FriendPerson {
  id: string;
}

export interface FriendsResponse {
  friends: FriendEntry[];
  incoming: FriendEntry[];
  outgoing: FriendEntry[];
  invited: { id: string; email: string }[];
}

/**
 * GET /friends/lookup: what adding an @handle or email would do. An email only shows a person
 * you're already connected to; otherwise it is "email", so lookups can't probe who has an account.
 */
export type FriendLookup =
  | { status: "not_found" | "email" | "self" }
  | { status: "found" | "friends" | "requested" | "incoming"; person: FriendPerson };

export const NOTIFICATION_TYPES = [
  "friend_request",
  "friend_accepted",
  "added_to_group",
  "removed_from_group",
  "bill_added",
  "bill_updated",
  "bill_settled",
  "payment_reminder",
] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

export interface NotificationData {
  fromName: string;
  groupName?: string;
  groupId?: string;
  billTitle?: string;
  friendshipId?: string;
  /** The recipient's share of the bill, in `currency`. */
  amount?: number;
  /** bill_settled, sent to the bill's payer: whose share was paid back to them; `amount` is that share. */
  paidShareOf?: string;
  /** bill_settled: the share was marked as unpaid again. A flag, not a type, so older open tabs can still show it. */
  reopened?: boolean;
  /** bill_updated: the recipient's share before the edit. */
  previousAmount?: number;
  /** bill_updated: receipt photos now on the bill. */
  photoCount?: number;
  currency?: string;
}

export interface AppNotification {
  id: string;
  type: NotificationType;
  data: NotificationData;
  read: boolean;
  createdAt: string;
}

export interface NotificationsResponse {
  notifications: AppNotification[];
  unreadCount: number;
}
