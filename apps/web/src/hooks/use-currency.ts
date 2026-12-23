import { useCallback, useEffect, useState } from "react";
import {
  SUPPORTED_CURRENCIES,
  convertCurrency,
  formatCurrency,
  type CurrencyMetadata,
  type SupportedCurrencyCode,
} from "@bill-splitter/core";
import { geoCurrency } from "../lib/geo-currency";

const STORAGE_KEY = "splitly_currency";
// The profile's default lives in its own key so it never counts as the user's pick: a pick wins,
// but a default changed on another device still replaces an older default here.
const DEFAULT_KEY = "splitly_default_currency";
const CURRENCY_CHANGE_EVENT = "splitly:currency-changed";

export function isSupportedCurrency(code: string): code is SupportedCurrencyCode {
  return Object.hasOwn(SUPPORTED_CURRENCIES, code);
}

function normalizeSupportedCurrency(code: string | null | undefined): SupportedCurrencyCode | null {
  if (typeof code !== "string") {
    return null;
  }
  const upper = code.trim().toUpperCase();
  return isSupportedCurrency(upper) ? upper : null;
}

function readStored(key: string): SupportedCurrencyCode | null {
  if (typeof window === "undefined") {
    return null;
  }
  try {
    return normalizeSupportedCurrency(localStorage.getItem(key));
  } catch {
    return null;
  }
}

function writeStored(key: string, code: SupportedCurrencyCode): void {
  if (typeof window === "undefined") {
    return;
  }
  try {
    localStorage.setItem(key, code);
    window.dispatchEvent(new Event(CURRENCY_CHANGE_EVENT));
  } catch {
    // Storage blocked (private mode): this hook still holds the value in state.
  }
}

/** On sign-out: the next person on this device must not start in this account's currency. */
export function clearStoredCurrency(): void {
  try {
    localStorage.removeItem(STORAGE_KEY);
    localStorage.removeItem(DEFAULT_KEY);
    window.dispatchEvent(new Event(CURRENCY_CHANGE_EVENT));
  } catch {
    // Storage blocked (private mode): nothing was stored.
  }
}

/** The user's pick, else the profile default, else the currency of the country they are in. */
function currencyFromStorage(): { currency: SupportedCurrencyCode; hasExplicitSelection: boolean } {
  const picked = readStored(STORAGE_KEY);
  return {
    currency: picked ?? readStored(DEFAULT_KEY) ?? geoCurrency(),
    hasExplicitSelection: picked !== null,
  };
}

export interface UseCurrencyReturn {
  currency: SupportedCurrencyCode;
  setCurrency: (code: string) => void;
  format: (amount: number, overrideCurrency?: string) => string;
  convert: (amount: number, fromCurrency: string) => number;
  convertAndFormat: (amount: number, fromCurrency: string) => string;
  hasExplicitSelection: boolean;
  hydrateDefaultCurrency: (defaultCurrency: string | null | undefined) => void;
  symbol: string;
  supportedCurrencies: readonly CurrencyMetadata[];
}

export function useCurrency(): UseCurrencyReturn {
  const [state, setState] = useState(currencyFromStorage);

  const setCurrency = useCallback((code: string) => {
    const normalized = normalizeSupportedCurrency(code);
    if (!normalized) {
      return;
    }
    setState({ currency: normalized, hasExplicitSelection: true });
    writeStored(STORAGE_KEY, normalized);
  }, []);

  const hydrateDefaultCurrency = useCallback((defaultCurrency: string | null | undefined) => {
    const normalized = normalizeSupportedCurrency(defaultCurrency);
    if (!normalized) {
      return;
    }
    setState((current) =>
      current.hasExplicitSelection
        ? current
        : { currency: normalized, hasExplicitSelection: false },
    );
    if (readStored(DEFAULT_KEY) !== normalized) writeStored(DEFAULT_KEY, normalized);
  }, []);

  // Sync state across components and tabs
  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }
    const sync = () => setState(currencyFromStorage());
    const handleStorage = (e: StorageEvent) => {
      if (e.key === STORAGE_KEY || e.key === DEFAULT_KEY) sync();
    };

    window.addEventListener("storage", handleStorage);
    window.addEventListener(CURRENCY_CHANGE_EVENT, sync);
    return () => {
      window.removeEventListener("storage", handleStorage);
      window.removeEventListener(CURRENCY_CHANGE_EVENT, sync);
    };
  }, []);

  const format = (amount: number, overrideCurrency?: string) => {
    const code = overrideCurrency || state.currency;
    return formatCurrency(amount, code);
  };

  const convert = (amount: number, fromCurrency: string) =>
    convertCurrency(amount, fromCurrency, state.currency);

  const convertAndFormat = (amount: number, fromCurrency: string) =>
    formatCurrency(convertCurrency(amount, fromCurrency, state.currency), state.currency);

  const meta: CurrencyMetadata = SUPPORTED_CURRENCIES[state.currency];
  const symbol = meta.symbol;
  const supportedCurrencies: readonly CurrencyMetadata[] = Object.values(SUPPORTED_CURRENCIES);

  return {
    currency: state.currency,
    setCurrency,
    format,
    convert,
    convertAndFormat,
    hasExplicitSelection: state.hasExplicitSelection,
    hydrateDefaultCurrency,
    symbol,
    supportedCurrencies,
  };
}
