import {
  formatCurrency,
  geoCurrency,
  SUPPORTED_CURRENCIES,
  type SupportedCurrencyCode,
} from "@bill-splitter/core";
import { createStore } from "../lib/store";
import { readStored, removeStored, writeStored } from "../lib/storage";

export const isSupportedCurrency = (code: unknown): code is SupportedCurrencyCode =>
  typeof code === "string" && Object.hasOwn(SUPPORTED_CURRENCIES, code);

type Saved = Partial<Record<"picked" | "fallback", SupportedCurrencyCode>>;
const load = (): Saved => {
  const saved = readStored<Record<string, unknown>>("currency");
  return {
    ...(isSupportedCurrency(saved?.picked) ? { picked: saved.picked } : {}),
    ...(isSupportedCurrency(saved?.fallback) ? { fallback: saved.fallback } : {}),
  };
};
const store = createStore(load());
const save = (next: Saved) => {
  store.set(next);
  writeStored("currency", next);
};

export const setCurrency = (picked: SupportedCurrencyCode) => save({ ...store.get(), picked });
/** The profile's default, kept apart so it never counts as the user's pick on this phone. */
export const setDefaultCurrency = (fallback: SupportedCurrencyCode) => {
  if (store.get().fallback !== fallback) save({ ...store.get(), fallback });
};
/** On sign-out: the next person on this phone must not start in this account's currency. */
export function clearStoredCurrency() {
  removeStored("currency");
  store.set({});
}

export const currencyOptions = Object.values(SUPPORTED_CURRENCIES).map((item) => ({
  value: item.code as SupportedCurrencyCode,
  label: `${item.code} · ${item.name}`,
}));

/** The user's pick, else the profile default, else the currency of the country they are in. */
export function useCurrency() {
  const { picked, fallback } = store.use();
  const currency = picked ?? fallback ?? geoCurrency();
  const format = (amount: number, code?: string) => formatCurrency(amount, code || currency);
  return { currency, format };
}
