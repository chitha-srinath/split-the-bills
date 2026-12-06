export interface ParsedReceipt {
  merchant: string;
  currency: string;
  subtotal: number;
  tax: number;
  tip: number;
  total: number;
  items: Array<{
    id: string;
    name: string;
    amount: number;
  }>;
}

const PRESETS: Record<string, ParsedReceipt> = {
  "ichiran-shibuya": {
    merchant: "Ichiran Shibuya",
    currency: "JPY",
    subtotal: 6400,
    tax: 640,
    tip: 160,
    total: 7200,
    items: [
      { id: "item-1", name: "Tonkotsu Ramen", amount: 1200 },
      { id: "item-2", name: "Tonkotsu Ramen", amount: 1200 },
      { id: "item-3", name: "Gyoza", amount: 2000 },
      { id: "item-4", name: "Edamame", amount: 2000 },
    ],
  },
  "subway-usd": {
    merchant: "Subway",
    currency: "USD",
    subtotal: 24.0,
    tax: 1.92,
    tip: 4.08,
    total: 30.0,
    items: [
      { id: "item-1", name: "6-inch Turkey", amount: 8.0 },
      { id: "item-2", name: "Footlong Veggie", amount: 10.0 },
      { id: "item-3", name: "Chips", amount: 3.0 },
      { id: "item-4", name: "Soda", amount: 3.0 },
    ],
  },
  "cafe-krw": {
    merchant: "Seoul Cafe",
    currency: "KRW",
    subtotal: 45000,
    tax: 4500,
    tip: 500,
    total: 50000,
    items: [
      { id: "item-1", name: "Americano", amount: 15000 },
      { id: "item-2", name: "Latte", amount: 18000 },
      { id: "item-3", name: "Cake", amount: 12000 },
    ],
  },
};

export function parseReceiptPreset(key: string): ParsedReceipt {
  const preset = PRESETS[key];
  if (!preset) {
    throw new Error(`Unknown preset: ${key}`);
  }
  // Return a deep copy to prevent mutation
  return JSON.parse(JSON.stringify(preset));
}

export function parseUploadedReceipt(file: File): ParsedReceipt {
  const { name, size } = file;

  // Deterministic parsing based on file metadata
  const baseAmount = Math.min(size / 100, 100);
  const hash = Array.from(name).reduce((acc, char) => acc + char.charCodeAt(0), 0);
  const currency = hash % 2 === 0 ? "USD" : "EUR";

  const subtotal = Math.round(baseAmount * 100) / 100;
  const tax = Math.round(subtotal * 0.08 * 100) / 100;
  const tip = Math.round(subtotal * 0.15 * 100) / 100;
  const total = subtotal + tax + tip;

  return {
    merchant: name.replace(/\.[^/.]+$/, ""),
    currency,
    subtotal,
    tax,
    tip,
    total,
    items: [
      {
        id: `item-${hash}-1`,
        name: "Item 1",
        amount: Math.round(subtotal * 0.6 * 100) / 100,
      },
      {
        id: `item-${hash}-2`,
        name: "Item 2",
        amount: Math.round(subtotal * 0.4 * 100) / 100,
      },
    ],
  };
}

export function getAvailablePresets(): string[] {
  return Object.keys(PRESETS);
}
