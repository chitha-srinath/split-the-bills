// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { useCurrency } from "../hooks/use-currency";
import { DEFAULT_CURRENCY, SUPPORTED_CURRENCIES } from "@bill-splitter/core";

describe("ST-007: UI Smoke & Integration Tests", () => {
  it("provides default currency as USD and formats numbers correctly", () => {
    const { result } = renderHook(() => useCurrency());
    expect(result.current.currency).toBe(DEFAULT_CURRENCY);
    expect(result.current.symbol).toBe("$");

    const formatted = result.current.format(100);
    expect(formatted).toContain("100");
  });

  it("switches currency and formats across supported ISO codes", () => {
    const { result } = renderHook(() => useCurrency());

    act(() => {
      result.current.setCurrency("EUR");
    });
    expect(result.current.currency).toBe("EUR");
    expect(result.current.symbol).toBe("€");
    expect(result.current.format(50)).toContain("50");

    act(() => {
      result.current.setCurrency("INR");
    });
    expect(result.current.currency).toBe("INR");
    expect(result.current.symbol).toBe("₹");
    expect(result.current.format(12480)).toContain("12,480");

    act(() => {
      result.current.setCurrency("GBP");
    });
    expect(result.current.currency).toBe("GBP");
    expect(result.current.symbol).toBe("£");
  });

  it("contains all required supported currencies in core registry", () => {
    expect(SUPPORTED_CURRENCIES).toHaveProperty("USD");
    expect(SUPPORTED_CURRENCIES).toHaveProperty("EUR");
    expect(SUPPORTED_CURRENCIES).toHaveProperty("GBP");
    expect(SUPPORTED_CURRENCIES).toHaveProperty("INR");
    expect(SUPPORTED_CURRENCIES).toHaveProperty("JPY");
  });
});
