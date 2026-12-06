import { describe, expect, it, vi } from "vitest";
import { render, screen, act } from "@testing-library/react";
import { twMerge } from "cn";
import fs from "node:fs";
import path from "node:path";
import { Button, buttonVariants } from "../src/components/button";
import { Badge, badgeVariants } from "../src/components/badge";
import { Sheet, SheetContent, SheetTitle } from "../src/components/sheet";
import { Dialog, DialogContent, DialogTitle } from "../src/components/dialog";
import { Toaster, toast } from "../src/components/toast";

if (typeof window !== "undefined") {
  class MockResizeObserver {
    observe = vi.fn();
    unobserve = vi.fn();
    disconnect = vi.fn();
  }
  globalThis.ResizeObserver = MockResizeObserver as unknown as typeof ResizeObserver;
}

interface OklchColor {
  l: number;
  c: number;
  h: number;
}

function parseOklch(value: string): OklchColor {
  const match = value.match(/oklch\(\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)(?:\s*\/\s*[\d.%]+)?\s*\)/);
  if (!match) {
    throw new Error(`Failed to parse oklch color from: "${value}"`);
  }
  return {
    l: parseFloat(match[1]),
    c: parseFloat(match[2]),
    h: parseFloat(match[3]),
  };
}

function oklchToLinearSrgb(color: OklchColor): { r: number; g: number; b: number } {
  const { l: L, c: C, h: H } = color;
  const hRad = (H * Math.PI) / 180;
  const a = C * Math.cos(hRad);
  const b = C * Math.sin(hRad);

  const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = L - 0.0894841775 * a - 1.291485548 * b;

  const l = l_ ** 3;
  const m = m_ ** 3;
  const s = s_ ** 3;

  const r = +4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s;
  const g = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s;
  const b_rgb = -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s;

  return { r, g, b: b_rgb };
}

function relativeLuminance(rgb: { r: number; g: number; b: number }): number {
  return 0.2126 * rgb.r + 0.7152 * rgb.g + 0.0722 * rgb.b;
}

function getContrast(colA: OklchColor, colB: OklchColor): number {
  const lumA = relativeLuminance(oklchToLinearSrgb(colA));
  const lumB = relativeLuminance(oklchToLinearSrgb(colB));
  const lighter = Math.max(lumA, lumB);
  const darker = Math.min(lumA, lumB);
  return (lighter + 0.05) / (darker + 0.05);
}

function extractCssBlock(css: string, selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const regex = new RegExp(`${escaped}\\s*\\{([\\s\\S]*?)\\}`, "m");
  const match = css.match(regex);
  if (!match) {
    throw new Error(`Selector "${selector}" not found in CSS`);
  }
  return match[1];
}

function parseCustomProperties(block: string): Map<string, string> {
  const map = new Map<string, string>();
  const lines = block.split(";");
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || !trimmed.startsWith("--")) continue;
    const colonIdx = trimmed.indexOf(":");
    if (colonIdx === -1) continue;
    const prop = trimmed.slice(0, colonIdx).trim();
    const val = trimmed.slice(colonIdx + 1).trim();
    map.set(prop, val);
  }
  return map;
}

function findDuplicateProperties(block: string): string[] {
  const seen = new Set<string>();
  const duplicates: string[] = [];
  for (const line of block.split(";")) {
    const trimmed = line.trim();
    if (!trimmed || !trimmed.startsWith("--")) continue;
    const colonIdx = trimmed.indexOf(":");
    if (colonIdx === -1) continue;
    const prop = trimmed.slice(0, colonIdx).trim();
    if (seen.has(prop)) {
      duplicates.push(prop);
    } else {
      seen.add(prop);
    }
  }
  return duplicates;
}

function resolveRadiusPx(
  rawValue: string,
  props: Map<string, string>,
  fallbackProps?: Map<string, string>,
): number {
  const trimmed = rawValue.trim();
  const varMatch = trimmed.match(/^var\((--[a-zA-Z0-9-]+)\)$/);
  if (varMatch) {
    const target = props.get(varMatch[1]) ?? fallbackProps?.get(varMatch[1]);
    if (!target) {
      throw new Error(`Unresolved CSS variable: ${varMatch[1]}`);
    }
    return resolveRadiusPx(target, props, fallbackProps);
  }
  if (trimmed.endsWith("rem")) {
    return parseFloat(trimmed) * 16;
  }
  if (trimmed.endsWith("px")) {
    return parseFloat(trimmed);
  }
  throw new Error(`Unsupported radius value: "${rawValue}"`);
}

describe("ST-003: Tokens & Accessibility", () => {
  const globalsCssPath = path.resolve(import.meta.dirname, "../src/styles/globals.css");
  const globalsCss = fs.readFileSync(globalsCssPath, "utf-8");

  describe("Case 1 — Stitch token and typography contract (AC-001)", () => {
    const rootBlock = extractCssBlock(globalsCss, ":root");
    const darkBlock = extractCssBlock(globalsCss, ".dark");
    const rootProps = parseCustomProperties(rootBlock);
    const darkProps = parseCustomProperties(darkBlock);
    const themeBlock = extractCssBlock(globalsCss, "@theme inline");
    const themeProps = parseCustomProperties(themeBlock);

    it("has zero duplicate CSS custom properties in :root, .dark, and @theme inline", () => {
      expect(findDuplicateProperties(rootBlock)).toEqual([]);
      expect(findDuplicateProperties(darkBlock)).toEqual([]);
      expect(findDuplicateProperties(themeBlock)).toEqual([]);
    });

    it("defines Stitch warm-paper light canvas (#FCF9F3 equivalent)", () => {
      const bg = parseOklch(rootProps.get("--background")!);
      expect(bg.l).toBeGreaterThanOrEqual(0.97);
      expect(bg.l).toBeLessThanOrEqual(0.99);
    });

    it("defines Stitch dark canvas (#131410 equivalent)", () => {
      const bg = parseOklch(darkProps.get("--background")!);
      expect(bg.l).toBeGreaterThanOrEqual(0.11);
      expect(bg.l).toBeLessThanOrEqual(0.14);
    });

    it("defines terracotta primary (#9B2F00 light, #FFB59D dark)", () => {
      const lightPrimary = parseOklch(rootProps.get("--primary")!);
      expect(lightPrimary.h).toBeGreaterThanOrEqual(20);
      expect(lightPrimary.h).toBeLessThanOrEqual(40);

      const darkPrimary = parseOklch(darkProps.get("--primary")!);
      expect(darkPrimary.l).toBeGreaterThanOrEqual(0.78);
      expect(darkPrimary.l).toBeLessThanOrEqual(0.85);
    });

    it("defines mint accent/success (#006242 light, #4EDEA3 dark)", () => {
      const lightAccent = parseOklch(rootProps.get("--accent")!);
      expect(lightAccent.h).toBeGreaterThanOrEqual(145);
      expect(lightAccent.h).toBeLessThanOrEqual(165);

      const darkAccent = parseOklch(darkProps.get("--accent")!);
      expect(darkAccent.l).toBeGreaterThanOrEqual(0.75);
      expect(darkAccent.l).toBeLessThanOrEqual(0.85);

      const lightSuccess = parseOklch(rootProps.get("--success")!);
      expect(lightSuccess.h).toBeGreaterThanOrEqual(145);
      expect(lightSuccess.h).toBeLessThanOrEqual(165);
      expect(lightSuccess.l).toBeGreaterThanOrEqual(0.38);
      expect(lightSuccess.l).toBeLessThanOrEqual(0.48);

      const darkSuccess = parseOklch(darkProps.get("--success")!);
      expect(darkSuccess.h).toBeGreaterThanOrEqual(145);
      expect(darkSuccess.h).toBeLessThanOrEqual(165);
      expect(darkSuccess.l).toBeGreaterThanOrEqual(0.75);
      expect(darkSuccess.l).toBeLessThanOrEqual(0.85);
    });

    it("defines tonal container tokens in :root, .dark, and @theme inline", () => {
      const tonalTokens = [
        "--surface-container-lowest",
        "--surface-container-low",
        "--surface-container",
        "--surface-container-high",
        "--surface-container-highest",
        "--primary-container",
        "--on-primary-container",
      ] as const;

      for (const token of tonalTokens) {
        expect(rootProps.has(token), `:root missing ${token}`).toBe(true);
        expect(darkProps.has(token), `.dark missing ${token}`).toBe(true);
        const themeKey = `--color-${token.slice(2)}`;
        expect(themeProps.get(themeKey), `@theme inline missing ${themeKey}`).toBe(`var(${token})`);
      }
    });

    it("defines Stitch radii (24px, 16px, 12px, 9999px) monotonically without inverted calc()", () => {
      const radius = rootProps.get("--radius");
      const radiusMedium = rootProps.get("--radius-medium");
      const radiusSmall = rootProps.get("--radius-small");
      const radiusPill = rootProps.get("--radius-pill");

      expect(radius).toMatch(/^(24px|1\.5rem)$/);
      expect(radiusMedium).toMatch(/^(16px|1rem)$/);
      expect(radiusSmall).toMatch(/^(12px|0\.75rem)$/);
      expect(radiusPill).toBe("9999px");

      expect(themeBlock).not.toContain("calc(var(--radius) -");

      const smPx = resolveRadiusPx(themeProps.get("--radius-sm") ?? "", themeProps, rootProps);
      const mdPx = resolveRadiusPx(themeProps.get("--radius-md") ?? "", themeProps, rootProps);
      const lgPx = resolveRadiusPx(themeProps.get("--radius-lg") ?? "", themeProps, rootProps);
      const xlPx = resolveRadiusPx(themeProps.get("--radius-xl") ?? "", themeProps, rootProps);
      const x2lPx = resolveRadiusPx(themeProps.get("--radius-2xl") ?? "", themeProps, rootProps);
      const x3lPx = resolveRadiusPx(themeProps.get("--radius-3xl") ?? "", themeProps, rootProps);
      const fullPx = resolveRadiusPx(themeProps.get("--radius-full") ?? "", themeProps, rootProps);

      expect(smPx).toBeLessThan(mdPx);
      expect(mdPx).toBeLessThan(lgPx);
      expect(lgPx).toBeLessThan(xlPx);
      expect(xlPx).toBe(12);
      expect(x2lPx).toBe(16);
      expect(x3lPx).toBe(24);
      expect(fullPx).toBe(9999);
    });

    it("maps Plus Jakarta Sans, Rubik, and Red Hat Mono in @theme inline", () => {
      expect(themeProps.get("--font-sans")).toContain("Plus Jakarta Sans");
      expect(themeProps.get("--font-sans")).toContain("Rubik");
      expect(themeProps.get("--font-display")).toContain("Plus Jakarta Sans");
      expect(themeProps.get("--font-mono")).toContain("Red Hat Mono");
    });

    it("preserves apps/web @source and custom dark variant", () => {
      expect(globalsCss).toContain('@source "../../../../apps/web/src/**/*.{ts,tsx}";');
      expect(globalsCss).toContain("@custom-variant dark (&:is(.dark *));");
    });
  });

  describe("Case 2 — Unified Electric Bento tokens in :root & .dark (AC-003)", () => {
    const rootBlock = extractCssBlock(globalsCss, ":root");
    const darkBlock = extractCssBlock(globalsCss, ".dark");
    const rootProps = parseCustomProperties(rootBlock);
    const darkProps = parseCustomProperties(darkBlock);
    const themeBlock = extractCssBlock(globalsCss, "@theme inline");
    const themeProps = parseCustomProperties(themeBlock);

    const requiredTokens = [
      "--background",
      "--foreground",
      "--card",
      "--card-foreground",
      "--popover",
      "--popover-foreground",
      "--primary",
      "--primary-foreground",
      "--secondary",
      "--secondary-foreground",
      "--muted",
      "--muted-foreground",
      "--accent",
      "--accent-foreground",
      "--destructive",
      "--destructive-foreground",
      "--success",
      "--success-foreground",
      "--warning",
      "--warning-foreground",
      "--info",
      "--info-foreground",
      "--border",
      "--input",
      "--ring",
    ];

    it.each(requiredTokens)("defines %s in :root and .dark", (token) => {
      expect(rootProps.has(token), `:root missing ${token}`).toBe(true);
      expect(darkProps.has(token), `.dark missing ${token}`).toBe(true);
    });

    it("maps semantic tokens in @theme inline", () => {
      expect(themeProps.has("--color-success")).toBe(true);
      expect(themeProps.has("--color-success-foreground")).toBe(true);
      expect(themeProps.has("--color-warning")).toBe(true);
      expect(themeProps.has("--color-warning-foreground")).toBe(true);
      expect(themeProps.has("--color-info")).toBe(true);
      expect(themeProps.has("--color-info-foreground")).toBe(true);
      expect(themeProps.has("--color-destructive-foreground")).toBe(true);
    });
  });

  describe("Case 3 — WCAG AA contrast & sRGB gamut verification (AC-003)", () => {
    const rootBlock = extractCssBlock(globalsCss, ":root");
    const darkBlock = extractCssBlock(globalsCss, ".dark");
    const rootProps = parseCustomProperties(rootBlock);
    const darkProps = parseCustomProperties(darkBlock);

    it("verifies all oklch tokens fall strictly within sRGB gamut", () => {
      for (const [name, val] of [...rootProps.entries(), ...darkProps.entries()]) {
        if (!val.startsWith("oklch(")) continue;
        const oklch = parseOklch(val);
        const { r, g, b } = oklchToLinearSrgb(oklch);
        expect(r, `${name} red out of gamut`).toBeGreaterThanOrEqual(-0.01);
        expect(r, `${name} red out of gamut`).toBeLessThanOrEqual(1.01);
        expect(g, `${name} green out of gamut`).toBeGreaterThanOrEqual(-0.01);
        expect(g, `${name} green out of gamut`).toBeLessThanOrEqual(1.01);
        expect(b, `${name} blue out of gamut`).toBeGreaterThanOrEqual(-0.01);
        expect(b, `${name} blue out of gamut`).toBeLessThanOrEqual(1.01);
      }
    });

    const normalTextPairs = [
      ["--foreground", "--background"],
      ["--card-foreground", "--card"],
      ["--popover-foreground", "--popover"],
      ["--primary-foreground", "--primary"],
      ["--primary", "--background"],
      ["--primary", "--card"],
      ["--secondary-foreground", "--secondary"],
      ["--muted-foreground", "--background"],
      ["--muted-foreground", "--card"],
      ["--muted-foreground", "--muted"],
      ["--accent-foreground", "--accent"],
      ["--destructive", "--background"],
      ["--destructive", "--card"],
      ["--destructive-foreground", "--destructive"],
      ["--success", "--background"],
      ["--success-foreground", "--success"],
      ["--warning", "--background"],
      ["--warning-foreground", "--warning"],
      ["--info", "--background"],
      ["--info-foreground", "--info"],
      ["--on-primary-container", "--primary-container"],
      ["--foreground", "--surface-container-lowest"],
      ["--foreground", "--surface-container-low"],
      ["--foreground", "--surface-container"],
      ["--foreground", "--surface-container-high"],
      ["--foreground", "--surface-container-highest"],
      ["--muted-foreground", "--surface-container-lowest"],
      ["--muted-foreground", "--surface-container-low"],
      ["--muted-foreground", "--surface-container"],
      ["--muted-foreground", "--surface-container-high"],
      ["--muted-foreground", "--surface-container-highest"],
    ] as const;

    const uiControlPairs = [
      ["--ring", "--background"],
      ["--ring", "--card"],
      ["--input", "--background"],
      ["--input", "--card"],
    ] as const;

    describe("normal text WCAG AA (>= 4.5:1) in :root", () => {
      it.each(normalTextPairs)("%s against %s", (fg, bg) => {
        const fgCol = parseOklch(rootProps.get(fg)!);
        const bgCol = parseOklch(rootProps.get(bg)!);
        const ratio = getContrast(fgCol, bgCol);
        expect(ratio).toBeGreaterThanOrEqual(4.5);
      });
    });

    describe("normal text WCAG AA (>= 4.5:1) in .dark", () => {
      it.each(normalTextPairs)("%s against %s", (fg, bg) => {
        const fgCol = parseOklch(darkProps.get(fg)!);
        const bgCol = parseOklch(darkProps.get(bg)!);
        const ratio = getContrast(fgCol, bgCol);
        expect(ratio).toBeGreaterThanOrEqual(4.5);
      });
    });

    describe("UI control contrast (>= 3.0:1) in :root", () => {
      it.each(uiControlPairs)("%s against %s", (fg, bg) => {
        const fgCol = parseOklch(rootProps.get(fg)!);
        const bgCol = parseOklch(rootProps.get(bg)!);
        const ratio = getContrast(fgCol, bgCol);
        expect(ratio).toBeGreaterThanOrEqual(3.0);
      });
    });

    describe("UI control contrast (>= 3.0:1) in .dark", () => {
      it.each(uiControlPairs)("%s against %s", (fg, bg) => {
        const fgCol = parseOklch(darkProps.get(fg)!);
        const bgCol = parseOklch(darkProps.get(bg)!);
        const ratio = getContrast(fgCol, bgCol);
        expect(ratio).toBeGreaterThanOrEqual(3.0);
      });
    });
  });

  describe("Case 4 — Button touch variants & preserved defaults (AC-004)", () => {
    it("retains default heights and includes touch variants", () => {
      render(
        <div>
          <Button data-testid="btn-default">Default</Button>
          <Button size="icon" aria-label="Default icon" data-testid="btn-icon" />
          <Button size="touch" data-testid="btn-touch">
            Continue
          </Button>
          <Button size="icon-touch" aria-label="Touch icon" data-testid="btn-icon-touch" />
        </div>,
      );

      const btnDefault = screen.getByTestId("btn-default");
      const btnIcon = screen.getByTestId("btn-icon");
      const btnTouch = screen.getByTestId("btn-touch");
      const btnIconTouch = screen.getByTestId("btn-icon-touch");

      expect(btnDefault.className).toContain("h-8");
      expect(btnIcon.className).toContain("size-8");
      expect(btnTouch.className).toContain("min-h-11");
      expect(btnTouch.className).toContain("h-11");
      expect(btnIconTouch.className).toContain("size-11");
      expect(btnIconTouch.className).toContain("min-h-11");
      expect(btnIconTouch.className).toContain("min-w-11");
    });

    it("renders pill and tonal variants additively", () => {
      render(
        <div>
          <Button variant="pill" data-testid="btn-pill">
            Pill
          </Button>
          <Button variant="tonal" data-testid="btn-tonal">
            Tonal
          </Button>
        </div>,
      );

      const btnPill = screen.getByTestId("btn-pill");
      const btnTonal = screen.getByTestId("btn-tonal");
      const btnPillClasses = btnPill.className.split(/\s+/);
      const mergedPillClasses = twMerge(buttonVariants({ variant: "pill" })).split(/\s+/);

      expect(btnPillClasses).toContain("rounded-full");
      expect(btnPillClasses).not.toContain("rounded-lg");
      expect(btnPill.className).not.toContain("rounded-lg");
      expect(mergedPillClasses).toContain("rounded-full");
      expect(mergedPillClasses).not.toContain("rounded-lg");
      expect(btnTonal.className).toMatch(/surface-container/);
    });
  });

  describe("Case 5 — Close-button hit expansion on SheetContent & DialogContent (AC-004)", () => {
    it("expands SheetContent close button hit target", () => {
      render(
        <Sheet open>
          <SheetContent>
            <SheetTitle>Details</SheetTitle>
          </SheetContent>
        </Sheet>,
      );

      const closeBtn = document.body.querySelector('[data-slot="sheet-close"]');
      expect(closeBtn).toBeInTheDocument();
      expect(closeBtn?.className).toContain("absolute");
      expect(closeBtn?.className).toContain("after:absolute");
      expect(closeBtn?.className).toContain("after:-inset-2");
      expect(closeBtn?.className).toContain("after:content-['']");
    });

    it("expands DialogContent close button hit target", () => {
      render(
        <Dialog open>
          <DialogContent>
            <DialogTitle>Confirm</DialogTitle>
          </DialogContent>
        </Dialog>,
      );

      const closeBtn = document.body.querySelector('[data-slot="dialog-close"]');
      expect(closeBtn).toBeInTheDocument();
      expect(closeBtn?.className).toContain("absolute");
      expect(closeBtn?.className).toContain("after:absolute");
      expect(closeBtn?.className).toContain("after:-inset-2");
      expect(closeBtn?.className).toContain("after:content-['']");
    });
  });

  describe("Case 5.5 — Badge pill and tonal variants (AC-001)", () => {
    it("renders pill and tonal Badge variants additively", () => {
      render(
        <div>
          <Badge variant="pill" data-testid="badge-pill">
            Pill
          </Badge>
          <Badge variant="tonal" data-testid="badge-tonal">
            Tonal
          </Badge>
        </div>,
      );

      const badgePill = screen.getByTestId("badge-pill");
      const badgeTonal = screen.getByTestId("badge-tonal");
      const badgePillClasses = badgePill.className.split(/\s+/);
      const mergedPillClasses = twMerge(badgeVariants({ variant: "pill" })).split(/\s+/);

      expect(badgePillClasses).toContain("rounded-full");
      expect(badgePillClasses).not.toContain("rounded-4xl");
      expect(badgePill.className).not.toContain("rounded-4xl");
      expect(mergedPillClasses).toContain("rounded-full");
      expect(mergedPillClasses).not.toContain("rounded-4xl");
      expect(badgeTonal.className).toMatch(/surface-container/);
    });
  });

  describe("Case 6 — Mobile ToastViewport clearance & ToastClose hit target (AC-004, AC-011, AC-012)", () => {
    it("provides mobile bottom-20 clearance and expanded hit target", async () => {
      render(<Toaster />);

      act(() => {
        toast.add({ title: "Copied", type: "success" });
      });

      const viewport = document.body.querySelector('[data-slot="toast-viewport"]');
      expect(viewport).toBeInTheDocument();
      expect(viewport?.className).toContain("bottom-20");
      expect(viewport?.className).toContain("md:bottom-4");
      // Must not contain un-prefixed bottom-4
      const classes = viewport?.className.split(/\s+/) ?? [];
      expect(classes).not.toContain("bottom-4");

      const closeBtn = document.body.querySelector('[data-slot="toast-close"]');
      expect(closeBtn).toBeInTheDocument();
      expect(closeBtn?.className).toContain("after:-inset-2");
    });
  });
});
