import { DEFAULT_CURRENCY, formatCurrency as formatCoreCurrency } from "@bill-splitter/core";

export interface DurationInput {
  years?: number;
  months?: number;
  weeks?: number;
  days?: number;
  hours?: number;
  minutes?: number;
  seconds?: number;
  milliseconds?: number;
  microseconds?: number;
  nanoseconds?: number;
}

interface DurationFormatterLike {
  format(duration: DurationInput): string;
}

type DurationFormatConstructor = new (
  locales?: string | string[],
  options?: { style?: "long" | "short" | "narrow" | "digital" },
) => DurationFormatterLike;

interface IntlWithDurationFormat {
  readonly NumberFormat: typeof Intl.NumberFormat;
  readonly DurationFormat?: DurationFormatConstructor;
}

function toNonNegativeNumber(value: number | undefined): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
    return 0;
  }
  return value;
}

function toValidDate(value: Date | string | number): Date | null {
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function createLocaleFormatter(locale = "en-IN") {
  const compactFormatter = new Intl.NumberFormat(locale, {
    notation: "compact",
    maximumFractionDigits: 1,
  });

  const dateFormatter = new Intl.DateTimeFormat(locale, { dateStyle: "medium" });

  const listFormatter = new Intl.ListFormat(locale, {
    style: "long",
    type: "conjunction",
  });

  const relativeTimeFormatter = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });

  const durationNumberFormatter = new Intl.NumberFormat(locale, {
    maximumFractionDigits: 2,
  });

  function formatDurationFallback(duration: DurationInput): string {
    const days = toNonNegativeNumber(duration.days);
    const hours = toNonNegativeNumber(duration.hours) + days * 24;
    const minutes = toNonNegativeNumber(duration.minutes);
    const seconds = toNonNegativeNumber(duration.seconds);

    const parts: string[] = [];
    if (hours > 0) {
      parts.push(`${durationNumberFormatter.format(hours)}h`);
    }
    if (minutes > 0) {
      parts.push(`${durationNumberFormatter.format(minutes)}m`);
    }
    if (seconds > 0) {
      parts.push(`${durationNumberFormatter.format(seconds)}s`);
    }

    return parts.length > 0 ? parts.join(" ") : `${durationNumberFormatter.format(0)}s`;
  }

  return {
    formatCurrency: (amount: number, currencyCode: string = DEFAULT_CURRENCY): string =>
      formatCoreCurrency(amount, currencyCode, locale),

    formatCompact: (amount: number): string => {
      const safe = Number.isFinite(amount) ? (Object.is(amount, -0) ? 0 : amount) : 0;
      return compactFormatter.format(safe);
    },

    formatDate: (value: Date | string | number): string => {
      const date = toValidDate(value);
      return date ? dateFormatter.format(date) : "";
    },

    formatDateRange: (start: Date | string | number, end: Date | string | number): string => {
      const startDate = toValidDate(start);
      const endDate = toValidDate(end);
      if (!startDate || !endDate) {
        return "";
      }
      if (startDate.getTime() <= endDate.getTime()) {
        return dateFormatter.formatRange(startDate, endDate);
      }
      return dateFormatter.formatRange(endDate, startDate);
    },

    formatList: (items: readonly string[]): string => {
      if (items.length === 0) {
        return "";
      }
      return listFormatter.format([...items]);
    },

    formatRelativeTime: (value: number, unit: Intl.RelativeTimeFormatUnit): string => {
      const safe = Number.isFinite(value) ? (Object.is(value, -0) ? 0 : value) : 0;
      return relativeTimeFormatter.format(safe, unit);
    },

    formatDuration: (duration: DurationInput): string => {
      const intlNamespace: IntlWithDurationFormat = Intl;
      const DurationFormatCtor = intlNamespace.DurationFormat;
      if (typeof DurationFormatCtor === "function") {
        return new DurationFormatCtor(locale, { style: "short" }).format(duration);
      }
      return formatDurationFallback(duration);
    },
  };
}

export const formatters = createLocaleFormatter("en-IN");
