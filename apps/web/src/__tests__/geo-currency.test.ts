import { expect, it } from "vitest";
import { geoCurrency } from "../lib/geo-currency";

it.each([
  ["Asia/Kolkata", "INR"],
  ["Asia/Calcutta", "INR"],
  ["America/New_York", "USD"],
  ["America/Indiana/Knox", "USD"],
  ["America/Toronto", "CAD"],
  ["America/Dawson_Creek", "CAD"],
  ["Europe/London", "GBP"],
  ["Europe/Berlin", "EUR"],
  ["Asia/Tokyo", "JPY"],
  ["Asia/Seoul", "KRW"],
  ["Australia/Sydney", "AUD"],
  // Countries whose currency the app doesn't support, and unknown zones, get the default.
  ["America/Sao_Paulo", "INR"],
  ["Europe/Zurich", "INR"],
  ["UTC", "INR"],
])("maps %s to %s", (zone, currency) => {
  expect(geoCurrency(zone)).toBe(currency);
});
