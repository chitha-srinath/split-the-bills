import { Check, Moon, Sun } from "lucide-react";

import { Button } from "@bill-splitter/ui/components/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@bill-splitter/ui/components/dropdown-menu";

import { useThemeStore, type Theme } from "../stores/theme-store";

const THEME_OPTIONS: { value: Theme; label: string }[] = [
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
  { value: "system", label: "System" },
];

export function ModeToggle({ className = "" }: { className?: string }) {
  const theme = useThemeStore((state) => state.theme);
  const setTheme = useThemeStore((state) => state.setTheme);

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="tonal"
            size="icon-touch"
            aria-label="Choose color theme"
            className={`rounded-full border border-border/40 shadow-card-rest ${className}`}
          />
        }
      >
        <Moon className="size-5 scale-100 rotate-0 transition-transform dark:scale-0 dark:-rotate-90" />
        <Sun className="absolute size-5 scale-0 rotate-90 transition-transform dark:scale-100 dark:rotate-0" />
        <span className="sr-only">Choose color theme</span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {THEME_OPTIONS.map(({ value, label }) => (
          <DropdownMenuItem key={value} className="min-h-11 gap-2" onClick={() => setTheme(value)}>
            {label}
            {theme === value && <Check className="ml-auto size-4" />}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
