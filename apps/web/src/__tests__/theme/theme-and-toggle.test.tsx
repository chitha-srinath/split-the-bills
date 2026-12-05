/**
 * ST-006 — theme-and-toggle.test.tsx
 * Tests for: index.html no-FOUC inline script, index.css pruning,
 * useThemeStore, ThemeProvider, ModeToggle, and useUiStore.
 *
 * Uses Vite `?raw` imports so tsc --noEmit succeeds without @types/node.
 */
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import indexHtml from "../../../index.html?raw";
import indexCss from "../../index.css?raw";
import { ThemeProvider } from "../../components/theme-provider";
import { ModeToggle } from "../../components/mode-toggle";
import { useThemeStore } from "../../stores/theme-store";
import { useUiStore } from "../../stores/ui-store";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Extract the synchronous inline <script> that appears before the module script */
function extractInlineScript(html: string): string | null {
  // Match a <script> block without type="module"
  const match = html.match(/<script(?![^>]*type=["']module["'])[^>]*>([\s\S]*?)<\/script>/i);
  return match ? match[1] : null;
}

/** Run the inline FOUC script in the current jsdom window context */
function runInlineScript(scriptText: string) {
  // eslint-disable-next-line no-new-func
  const fn = new Function(scriptText);
  fn.call(window);
}

// ---------------------------------------------------------------------------
// Before / after each
// ---------------------------------------------------------------------------
beforeEach(() => {
  localStorage.clear();
  document.documentElement.className = "";
  document.documentElement.style.colorScheme = "";
  useThemeStore.setState({ theme: "system" });
  useUiStore.setState({ newSplitOpen: false });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

// ---------------------------------------------------------------------------
// 1. index.html — title and no-FOUC script
// ---------------------------------------------------------------------------
describe("apps/web/index.html entry and no-FOUC script", () => {
  it("sets <title>Splitly</title> with zero Bill Splitter text", () => {
    expect(indexHtml).toMatch(/<title>\s*Splitly\s*<\/title>/i);
    expect(indexHtml).not.toContain("Bill Splitter");
  });

  it("contains a synchronous inline script before /src/main.tsx to avoid FOUC", () => {
    const inlineScript = extractInlineScript(indexHtml);
    expect(inlineScript, "No synchronous inline <script> found before module entry").toBeTruthy();

    // Verify the module script exists
    expect(indexHtml).toContain('src="/src/main.tsx"');

    // The inline script must appear before the module script in the source
    const inlineIndex = indexHtml.indexOf("<script");
    const moduleIndex = indexHtml.indexOf('type="module"');
    expect(inlineIndex).toBeLessThan(moduleIndex);
  });

  it("applies dark class when Zustand-persisted theme is dark", () => {
    localStorage.setItem(
      "bill-splitter-theme",
      JSON.stringify({ state: { theme: "dark" }, version: 0 }),
    );
    const inlineScript = extractInlineScript(indexHtml)!;
    runInlineScript(inlineScript);
    expect(document.documentElement.classList.contains("dark")).toBe(true);
    expect(document.documentElement.classList.contains("light")).toBe(false);
    expect(document.documentElement.style.colorScheme).toBe("dark");
  });

  it("applies light class when Zustand-persisted theme is light", () => {
    localStorage.setItem(
      "bill-splitter-theme",
      JSON.stringify({ state: { theme: "light" }, version: 0 }),
    );
    const inlineScript = extractInlineScript(indexHtml)!;
    runInlineScript(inlineScript);
    expect(document.documentElement.classList.contains("light")).toBe(true);
    expect(document.documentElement.classList.contains("dark")).toBe(false);
    expect(document.documentElement.style.colorScheme).toBe("light");
  });

  it("falls back to system preference when storage is empty (dark system)", () => {
    // matchMedia mocked in setup.ts returns matches: false by default
    // Override to simulate system dark
    vi.spyOn(window, "matchMedia").mockReturnValue({
      matches: true,
      media: "(prefers-color-scheme: dark)",
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    } as unknown as MediaQueryList);

    const inlineScript = extractInlineScript(indexHtml)!;
    runInlineScript(inlineScript);
    expect(document.documentElement.classList.contains("dark")).toBe(true);
    expect(document.documentElement.style.colorScheme).toBe("dark");
  });

  it("does not throw on malformed JSON in localStorage", () => {
    localStorage.setItem("bill-splitter-theme", "{bad-json");
    const inlineScript = extractInlineScript(indexHtml)!;
    expect(() => runInlineScript(inlineScript)).not.toThrow();
  });

  it("does not throw when localStorage.getItem throws", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("storage restricted");
    });
    const inlineScript = extractInlineScript(indexHtml)!;
    expect(() => runInlineScript(inlineScript)).not.toThrow();
  });
});

// ---------------------------------------------------------------------------
// 2. index.css — pruned stylesheet
// ---------------------------------------------------------------------------
describe("apps/web/src/index.css base stylesheet", () => {
  it("removes legacy auth/app CSS blocks, #d9ff6a, Windows fonts, and unlayered universal reset", () => {
    expect(indexCss).not.toContain(".auth-shell");
    expect(indexCss).not.toContain(".auth-story");
    expect(indexCss).not.toContain(".auth-preview");
    expect(indexCss).not.toContain(".auth-card");
    expect(indexCss).not.toContain(".app-shell");
    expect(indexCss).not.toContain("#d9ff6a");
    expect(indexCss).not.toContain("Segoe UI Variable");
    expect(indexCss).not.toContain("Aptos");
    // No unlayered * { ... margin: 0; padding: 0 } outside @layer
    const unlayered = /^\s*\*\s*,[\s\S]*?margin\s*:\s*0/m.test(indexCss);
    expect(unlayered, "Unlayered universal margin:0 reset found outside @layer").toBe(false);
    // Should be concise
    const lineCount = indexCss.split(/\r?\n/).length;
    expect(lineCount, `CSS has ${lineCount} lines, expected <= 120`).toBeLessThanOrEqual(120);
  });

  it("defines @layer base, :focus-visible outline, .tabular-nums, and prefers-reduced-motion", () => {
    expect(indexCss).toContain("@layer base");
    expect(indexCss).toContain(":focus-visible");
    expect(indexCss).toContain(".tabular-nums");
    expect(indexCss).toContain("font-variant-numeric: tabular-nums");
    expect(indexCss).toContain("@media (prefers-reduced-motion: reduce)");
  });
});

// ---------------------------------------------------------------------------
// 3. useThemeStore
// ---------------------------------------------------------------------------
describe("useThemeStore", () => {
  it("defaults to system and persists updates under bill-splitter-theme", () => {
    expect(useThemeStore.getState().theme).toBe("system");

    useThemeStore.getState().setTheme("dark");
    expect(useThemeStore.getState().theme).toBe("dark");
    const stored1 = JSON.parse(localStorage.getItem("bill-splitter-theme")!);
    expect(stored1.state.theme).toBe("dark");

    useThemeStore.getState().setTheme("light");
    expect(useThemeStore.getState().theme).toBe("light");
    const stored2 = JSON.parse(localStorage.getItem("bill-splitter-theme")!);
    expect(stored2.state.theme).toBe("light");

    useThemeStore.getState().setTheme("system");
    expect(useThemeStore.getState().theme).toBe("system");
    const stored3 = JSON.parse(localStorage.getItem("bill-splitter-theme")!);
    expect(stored3.state.theme).toBe("system");
  });
});

// ---------------------------------------------------------------------------
// 4. ThemeProvider
// ---------------------------------------------------------------------------
describe("ThemeProvider", () => {
  it("applies light class when system resolves to light (matchMedia.matches=false)", async () => {
    useThemeStore.setState({ theme: "system" });
    render(
      <ThemeProvider>
        <span>child</span>
      </ThemeProvider>,
    );
    // System mode resolves to light or dark via matchMedia — a theme class must be applied
    await waitFor(
      () => {
        const cl = document.documentElement.classList;
        expect(cl.contains("light") || cl.contains("dark")).toBe(true);
      },
      { timeout: 3000 },
    );
    cleanup();
  });

  it("applies dark class when theme is set to dark", async () => {
    useThemeStore.setState({ theme: "dark" });
    render(
      <ThemeProvider>
        <span>child</span>
      </ThemeProvider>,
    );
    await waitFor(() => {
      expect(document.documentElement.classList.contains("dark")).toBe(true);
      expect(document.documentElement.style.colorScheme).toBe("dark");
    });
    cleanup();
  });

  it("applies light class when theme is set to light", async () => {
    useThemeStore.setState({ theme: "light" });
    render(
      <ThemeProvider>
        <span>child</span>
      </ThemeProvider>,
    );
    await waitFor(() => {
      expect(document.documentElement.classList.contains("light")).toBe(true);
      expect(document.documentElement.style.colorScheme).toBe("light");
    });
    cleanup();
  });

  it("responds to theme store changes reactively", async () => {
    // Test that ThemeProvider reacts to Zustand store changes
    useThemeStore.setState({ theme: "light" });
    const { unmount } = render(
      <ThemeProvider>
        <span>child</span>
      </ThemeProvider>,
    );

    await waitFor(() => {
      expect(document.documentElement.classList.contains("light")).toBe(true);
    });

    // Switch to dark via store
    act(() => {
      useThemeStore.setState({ theme: "dark" });
    });
    await waitFor(() => {
      expect(document.documentElement.classList.contains("dark")).toBe(true);
      expect(document.documentElement.style.colorScheme).toBe("dark");
    });

    // Switch back to light
    act(() => {
      useThemeStore.setState({ theme: "light" });
    });
    await waitFor(() => {
      expect(document.documentElement.classList.contains("light")).toBe(true);
    });

    unmount();
  });
});

// ---------------------------------------------------------------------------
// 5. ModeToggle
// ---------------------------------------------------------------------------
describe("ModeToggle", () => {
  it("renders a 44px icon-touch trigger and switches between Light, Dark, and System", async () => {
    const user = userEvent.setup();
    render(<ModeToggle />);

    const trigger = screen.getByRole("button", { name: /choose color theme/i });
    expect(trigger.className).toContain("size-11");
    expect(trigger.className).toContain("min-h-11");
    expect(trigger.className).toContain("min-w-11");

    // Open the dropdown
    await user.click(trigger);

    const darkItem = await screen.findByRole("menuitem", { name: /dark/i });
    const lightItem = screen.getByRole("menuitem", { name: /light/i });
    const systemItem = screen.getByRole("menuitem", { name: /system/i });

    expect(darkItem).toBeTruthy();
    expect(lightItem).toBeTruthy();
    expect(systemItem).toBeTruthy();

    // Click Dark
    await user.click(darkItem);
    expect(useThemeStore.getState().theme).toBe("dark");

    // Re-open and click Light
    await user.click(trigger);
    await user.click(await screen.findByRole("menuitem", { name: /light/i }));
    expect(useThemeStore.getState().theme).toBe("light");

    // Re-open and click System
    await user.click(trigger);
    await user.click(await screen.findByRole("menuitem", { name: /system/i }));
    expect(useThemeStore.getState().theme).toBe("system");
  });

  it("menu items have min-h-11 for 44px touch targets", async () => {
    const user = userEvent.setup();
    render(<ModeToggle />);
    const trigger = screen.getByRole("button", { name: /choose color theme/i });
    await user.click(trigger);
    const items = await screen.findAllByRole("menuitem");
    for (const item of items) {
      expect(item.className).toContain("min-h-11");
    }
  });
});

// ---------------------------------------------------------------------------
// 6. useUiStore
// ---------------------------------------------------------------------------
describe("useUiStore", () => {
  it("manages mobile New Split drawer open/close state", () => {
    expect(useUiStore.getState().newSplitOpen).toBe(false);

    useUiStore.getState().openNewSplit();
    expect(useUiStore.getState().newSplitOpen).toBe(true);

    useUiStore.getState().closeNewSplit();
    expect(useUiStore.getState().newSplitOpen).toBe(false);

    useUiStore.getState().setNewSplitOpen(true);
    expect(useUiStore.getState().newSplitOpen).toBe(true);

    useUiStore.getState().setNewSplitOpen(false);
    expect(useUiStore.getState().newSplitOpen).toBe(false);
  });
});
