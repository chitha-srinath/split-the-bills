import { create } from "zustand";
import { persist } from "zustand/middleware";

export type Theme = "dark" | "light" | "system";

export const THEME_OPTIONS: { value: Theme; label: string }[] = [
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
  { value: "system", label: "System" },
];

type ThemeState = {
  theme: Theme;
  setTheme: (theme: Theme) => void;
};

const THEME_KEY = "splitly-theme";
const LEGACY_THEME_KEY = "bill-splitter-theme";

function isTheme(value: unknown): value is Theme {
  return value === "dark" || value === "light" || value === "system";
}

function migrateLegacyTheme(): void {
  try {
    if (localStorage.getItem(THEME_KEY) !== null) return;

    const legacyValue = localStorage.getItem(LEGACY_THEME_KEY);
    if (legacyValue === null) return;

    const parsed: unknown = JSON.parse(legacyValue);
    if (typeof parsed !== "object" || parsed === null || !("state" in parsed)) return;

    const state = parsed.state;
    if (typeof state !== "object" || state === null || !("theme" in state)) return;
    if (!isTheme(state.theme)) return;

    localStorage.setItem(THEME_KEY, JSON.stringify({ state: { theme: state.theme }, version: 0 }));
  } catch {
    // Storage access and malformed legacy values must never block application startup.
  }
}

migrateLegacyTheme();

export const useThemeStore = create<ThemeState>()(
  persist(
    (set) => ({
      theme: "system",
      setTheme: (theme) => set({ theme }),
    }),
    {
      name: THEME_KEY,
      partialize: ({ theme }) => ({ theme }),
      merge: (persistedState, currentState) => {
        if (
          typeof persistedState === "object" &&
          persistedState !== null &&
          "theme" in persistedState &&
          isTheme(persistedState.theme)
        ) {
          return { ...currentState, theme: persistedState.theme };
        }
        return currentState;
      },
    },
  ),
);
