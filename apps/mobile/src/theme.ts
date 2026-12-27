import { useColorScheme, type TextStyle } from "react-native";
import { createStore } from "./lib/store";
import { readStored, writeStored } from "./lib/storage";

// packages/ui/src/styles/globals.css, converted from oklch.
const light = {
  background: "#faf9fe",
  foreground: "#1b1032",
  card: "#ffffff",
  primary: "#5735ea",
  primaryForeground: "#ffffff",
  primaryContainer: "#6643f7",
  mutedForeground: "#4c4563",
  destructive: "#ba1a1a",
  destructiveContainer: "#ffdad6",
  onDestructiveContainer: "#93000a",
  success: "#006242",
  successForeground: "#ffffff",
  warning: "#b45309",
  border: "#d2cde6",
  input: "#7a7391",
  containerLow: "#f5f3fc",
  container: "#f0eff8",
  containerHigh: "#ebe8f6",
  containerHighest: "#e5e2f3",
  surfaceVariant: "#e6deff",
  chart3: "#8f78df",
};
export type Colors = typeof light;
export const dark: Colors = {
  background: "#13101f",
  foreground: "#e8e6ef",
  card: "#1b182a",
  primary: "#bfb2f9",
  primaryForeground: "#281069",
  primaryContainer: "#6643f7",
  mutedForeground: "#aca7bc",
  destructive: "#fc6e6a",
  destructiveContainer: "#3d2534",
  onDestructiveContainer: "#fc6e6a",
  success: "#4deaaa",
  successForeground: "#030e07",
  warning: "#f5b430",
  border: "#3b3650",
  input: "#7a7693",
  containerLow: "#100d1b",
  container: "#29253c",
  containerHigh: "#312c46",
  containerHighest: "#383350",
  surfaceVariant: "#403663",
  chart3: "#8f78df",
};

/** The light theme's purple: QR codes keep it in dark mode too, so cameras can read them. */
export const QR_COLOR = light.primary;

/** A colour at part strength, for tinted backgrounds. */
export const tint = (hex: string, opacity: number) =>
  `${hex}${Math.round(opacity * 255)
    .toString(16)
    .padStart(2, "0")}`;

export type Theme = "light" | "dark" | "system";
export const THEME_OPTIONS: { value: Theme; label: string }[] = [
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
  { value: "system", label: "System" },
];
const isTheme = (value: unknown): value is Theme =>
  THEME_OPTIONS.some((option) => option.value === value);

const saved = readStored<unknown>("theme");
export const themeStore = createStore<Theme>(isTheme(saved) ? saved : "system");
export function setTheme(theme: Theme) {
  themeStore.set(theme);
  writeStored("theme", theme);
}

export function useIsDark() {
  const system = useColorScheme();
  const theme = themeStore.use();
  return theme === "system" ? system === "dark" : theme === "dark";
}
export const useColors = () => (useIsDark() ? dark : light);

export const fonts = {
  body: {
    "400": "Rubik_400Regular",
    "500": "Rubik_500Medium",
    "600": "Rubik_600SemiBold",
    "700": "Rubik_600SemiBold",
    "800": "Rubik_600SemiBold",
  },
  display: {
    "400": "PlusJakartaSans_600SemiBold",
    "500": "PlusJakartaSans_600SemiBold",
    "600": "PlusJakartaSans_600SemiBold",
    "700": "PlusJakartaSans_700Bold",
    "800": "PlusJakartaSans_800ExtraBold",
  },
  mono: {
    "400": "RedHatMono_500Medium",
    "500": "RedHatMono_500Medium",
    "600": "RedHatMono_600SemiBold",
    "700": "RedHatMono_600SemiBold",
    "800": "RedHatMono_600SemiBold",
  },
} satisfies Record<string, Record<string, NonNullable<TextStyle["fontFamily"]>>>;
export type Weight = keyof (typeof fonts)["body"];
