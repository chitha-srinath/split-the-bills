import { useCallback, useEffect, useRef, useState } from "react";
import {
  DEFAULT_CURRENCY,
  SUPPORTED_CURRENCIES,
  convertCurrency,
  formatCurrency,
  type CurrencyMetadata,
  type SupportedCurrencyCode,
} from "@bill-splitter/core";

const STORAGE_KEY = "splitly_currency";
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

function readStoredCurrency(): SupportedCurrencyCode | null {
  if (typeof window === "undefined") {
    return null;
  }
  try {
    return normalizeSupportedCurrency(localStorage.getItem(STORAGE_KEY));
  } catch {
    return null;
  }
}

function writeStoredCurrency(code: SupportedCurrencyCode): boolean {
  if (typeof window === "undefined") {
    return false;
  }
  try {
    localStorage.setItem(STORAGE_KEY, code);
    window.dispatchEvent(new Event(CURRENCY_CHANGE_EVENT));
    return true;
  } catch {
    return false;
  }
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
  const [state, setState] = useState<{
    currency: SupportedCurrencyCode;
    hasExplicitSelection: boolean;
  }>(() => {
    const stored = readStoredCurrency();
    return {
      currency: stored ?? DEFAULT_CURRENCY,
      hasExplicitSelection: stored !== null,
    };
  });

  const explicitSelectionRef = useRef<boolean>(state.hasExplicitSelection);
  const hydratedRef = useRef<boolean>(false);

  const setCurrency = useCallback((code: string) => {
    const normalized = normalizeSupportedCurrency(code);
    if (!normalized) {
      return;
    }
    explicitSelectionRef.current = true;
    setState({ currency: normalized, hasExplicitSelection: true });
    writeStoredCurrency(normalized);
  }, []);

  const hydrateDefaultCurrency = useCallback((defaultCurrency: string | null | undefined) => {
    const normalized = normalizeSupportedCurrency(defaultCurrency);
    if (!normalized) {
      return;
    }
    if (explicitSelectionRef.current || hydratedRef.current || readStoredCurrency() !== null) {
      return;
    }
    hydratedRef.current = true;
    const persisted = writeStoredCurrency(normalized);
    setState({
      currency: normalized,
      hasExplicitSelection: persisted,
    });
  }, []);

  // Sync state across components and tabs
  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }
    const handleStorage = (e: StorageEvent) => {
      if (e.key !== STORAGE_KEY) {
        return;
      }
      const next = normalizeSupportedCurrency(e.newValue);
      if (!next) {
        return;
      }
      explicitSelectionRef.current = true;
      setState({ currency: next, hasExplicitSelection: true });
    };

    const handleCustom = () => {
      const stored = readStoredCurrency();
      if (!stored) {
        return;
      }
      setState({ currency: stored, hasExplicitSelection: true });
    };

    window.addEventListener("storage", handleStorage);
    window.addEventListener(CURRENCY_CHANGE_EVENT, handleCustom);
    return () => {
      window.removeEventListener("storage", handleStorage);
      window.removeEventListener(CURRENCY_CHANGE_EVENT, handleCustom);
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
