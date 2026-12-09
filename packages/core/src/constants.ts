import type { CurrencyMetadata, SupportedCurrencyCode } from "./types.js";

/** Default currency symbol */
export const DEFAULT_CURRENCY = "USD";

/** Application name */
export const APP_NAME = "Splitly";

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

/** Group types offered when creating a group. */
export const GROUP_CATEGORIES = ["Home", "Dining", "Groceries", "Friends"] as const;

/** Supported bill categories. */
export const BILL_CATEGORIES = [
  "dining",
  "meal",
  "transit",
  "stays",
  "utilities",
  "other",
] as const;

/**
 * Mapping from ISO 3166-1 alpha-2 region codes to default ISO 4217 currency codes.
 */
export const LOCALE_CURRENCY_MAP: Readonly<Record<string, string>> = {
  US: "USD",
  IN: "INR",
  GB: "GBP",
  JP: "JPY",
  CA: "CAD",
  AU: "AUD",
  KR: "KRW",
  AT: "EUR",
  BE: "EUR",
  CY: "EUR",
  DE: "EUR",
  EE: "EUR",
  ES: "EUR",
  FI: "EUR",
  FR: "EUR",
  GR: "EUR",
  HR: "EUR",
  IE: "EUR",
  IT: "EUR",
  LT: "EUR",
  LU: "EUR",
  LV: "EUR",
  MT: "EUR",
  NL: "EUR",
  PT: "EUR",
  SI: "EUR",
  SK: "EUR",
};
