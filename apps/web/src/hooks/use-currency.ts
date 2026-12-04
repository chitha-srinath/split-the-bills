import { useCallback, useEffect, useState } from "react";
import {
  DEFAULT_CURRENCY,
  SUPPORTED_CURRENCIES,
  formatCurrency,
  type CurrencyMetadata,
} from "@bill-splitter/core";

const STORAGE_KEY = "splitly_currency";

export interface UseCurrencyReturn {
  currency: string;
  setCurrency: (code: string) => void;
  format: (amount: number, overrideCurrency?: string) => string;
  symbol: string;
  supportedCurrencies: readonly CurrencyMetadata[];
}

export function useCurrency(): UseCurrencyReturn {
  const [currency, setCurrencyState] = useState<string>(() => {
    if (typeof window !== "undefined") {
      try {
        const stored = localStorage.getItem(STORAGE_KEY);
        if (stored && stored in SUPPORTED_CURRENCIES) {
          return stored;
        }
      } catch {
        // LocalStorage unavailable
      }
    }
    return DEFAULT_CURRENCY;
  });

  const setCurrency = useCallback((code: string) => {
    const upper = code.trim().toUpperCase();
    if (upper in SUPPORTED_CURRENCIES) {
      setCurrencyState(upper);
      if (typeof window !== "undefined") {
        try {
          localStorage.setItem(STORAGE_KEY, upper);
          window.dispatchEvent(new Event("splitly:currency-changed"));
        } catch {
          // LocalStorage write failed
        }
      }
    }
  }, []);

  // Sync state across components and tabs
  useEffect(() => {
    const handleStorage = (e: StorageEvent) => {
      if (e.key === STORAGE_KEY && e.newValue && e.newValue in SUPPORTED_CURRENCIES) {
        setCurrencyState(e.newValue);
      }
    };
    const handleCustom = () => {
      try {
        const stored = localStorage.getItem(STORAGE_KEY);
        if (stored && stored in SUPPORTED_CURRENCIES) {
          setCurrencyState(stored);
        }
      } catch {
        // ignore
      }
    };

    window.addEventListener("storage", handleStorage);
    window.addEventListener("splitly:currency-changed", handleCustom);
    return () => {
      window.removeEventListener("storage", handleStorage);
      window.removeEventListener("splitly:currency-changed", handleCustom);
    };
  }, []);

  const format = useCallback(
    (amount: number, overrideCurrency?: string) => {
      const code = overrideCurrency || currency;
      return formatCurrency(amount, code);
    },
    [currency],
  );

  const meta = SUPPORTED_CURRENCIES[currency as keyof typeof SUPPORTED_CURRENCIES] as
    | CurrencyMetadata
    | undefined;
  const symbol = meta?.symbol || "$";
  const supportedCurrencies = Object.values(SUPPORTED_CURRENCIES);

  return {
    currency,
    setCurrency,
    format,
    symbol,
    supportedCurrencies,
  };
}
