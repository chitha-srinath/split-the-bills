import type { CurrencyMetadata, SupportedCurrencyCode } from "./types.js";

/** What a bill stored without a currency is read as; changing it would revalue old bills. */
export const DEFAULT_CURRENCY = "USD";

/** Starting currency for a new user whose country is unknown. */
export const DEFAULT_PROFILE_CURRENCY = "INR";

/** Application name */
export const APP_NAME = "Splinzu";

/** Supported split modes */
export const SPLIT_MODES = ["equal", "exact", "percentage"] as const;

/** Supported currency metadata with decimal precision */
export const SUPPORTED_CURRENCIES = {
  USD: { code: "USD", name: "US Dollar", symbol: "$", decimals: 2 },
  EUR: { code: "EUR", name: "Euro", symbol: "€", decimals: 2 },
  GBP: { code: "GBP", name: "British Pound", symbol: "£", decimals: 2 },
  INR: { code: "INR", name: "Indian Rupee", symbol: "₹", decimals: 2 },
  JPY: { code: "JPY", name: "Japanese Yen", symbol: "¥", decimals: 0 },
  CAD: { code: "CAD", name: "Canadian Dollar", symbol: "CA$", decimals: 2 },
  AUD: { code: "AUD", name: "Australian Dollar", symbol: "A$", decimals: 2 },
  KRW: { code: "KRW", name: "South Korean Won", symbol: "₩", decimals: 0 },
} as const satisfies Record<string, CurrencyMetadata>;

/** Deterministic USD-relative reference rates used for display conversion. */
export const REFERENCE_FX_RATES = {
  USD: 1,
  EUR: 0.92,
  GBP: 0.79,
  INR: 83.5,
  JPY: 150,
  CAD: 1.36,
  AUD: 1.52,
  KRW: 1380,
} as const satisfies Record<SupportedCurrencyCode, number>;

/** Receipt photos one bill can hold, and the largest photo the API stores (after decoding). */
export const MAX_BILL_PHOTOS = 6;
export const MAX_BILL_PHOTO_BYTES = 3 * 1024 * 1024;
/** Receipt photos one account can store in all, so one user can't fill the shared database. */
export const MAX_USER_PHOTOS = 100;
/** Bills and groups one account can have, for the same reason. */
export const MAX_USER_BILLS = 2000;
export const MAX_USER_GROUPS = 200;

/** Group types offered when creating a group. */
export const GROUP_CATEGORIES = ["Home", "Dining", "Groceries", "Friends"] as const;

/** Supported bill categories. */
export const BILL_CATEGORIES = [
  "dining",
  "meal",
  "transit",
  "stays",
  "utilities",
  "groceries",
  "other",
] as const;
