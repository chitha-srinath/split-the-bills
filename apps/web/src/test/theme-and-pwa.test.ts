/// <reference types="node" />

import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import vm from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buffer: Buffer): number {
  let c = 0xffffffff;
  for (const byte of buffer) {
    c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function assertValidPng(filePath: string, expectedWidth: number, expectedHeight: number): void {
  expect(existsSync(filePath)).toBe(true);

  const buffer = readFileSync(filePath);
  expect(buffer.length).toBeGreaterThan(100);
  expect(buffer.subarray(0, 8).equals(PNG_SIGNATURE)).toBe(true);

  const chunks: Array<{ type: string; length: number; crcOk: boolean }> = [];
  let offset = 8;

  while (offset + 12 <= buffer.length) {
    const length = buffer.readUInt32BE(offset);
    const type = buffer.subarray(offset + 4, offset + 8).toString("ascii");
    const dataEnd = offset + 8 + length;
    expect(dataEnd + 4).toBeLessThanOrEqual(buffer.length);

    const expectedCrc = buffer.readUInt32BE(dataEnd);
    const actualCrc = crc32(buffer.subarray(offset + 4, dataEnd));
    chunks.push({ type, length, crcOk: expectedCrc === actualCrc });
    offset = dataEnd + 4;
  }

  expect(offset).toBe(buffer.length);
  expect(chunks.length).toBeGreaterThanOrEqual(3);
  expect(chunks[0]?.type).toBe("IHDR");
  expect(chunks[0]?.length).toBe(13);
  expect(buffer.readUInt32BE(16)).toBe(expectedWidth);
  expect(buffer.readUInt32BE(20)).toBe(expectedHeight);
  expect(chunks.some((chunk) => chunk.type === "IDAT" && chunk.length > 0)).toBe(true);
  expect(chunks.at(-1)).toEqual({ type: "IEND", length: 0, crcOk: true });
  expect(chunks.every((chunk) => chunk.crcOk)).toBe(true);
}

function runPreHydrationScript(
  htmlPath: string,
  options: {
    storage?: Record<string, string>;
    throwOnGetItem?: boolean;
    prefersDark?: boolean;
    initialClasses?: string[];
  },
): { classes: Set<string>; colorScheme: string | undefined } {
  const html = readFileSync(htmlPath, "utf-8");
  const scriptMatch = html.match(/<script>([\s\S]*?)<\/script>/);
  expect(scriptMatch).toBeTruthy();

  const classes = new Set<string>(options.initialClasses ?? []);
  const style: { colorScheme?: string } = {};
  const storageMap = new Map(Object.entries(options.storage ?? {}));

  const mockLocalStorage = {
    getItem(key: string): string | null {
      if (options.throwOnGetItem) {
        throw new Error("Storage unavailable");
      }
      return storageMap.has(key) ? (storageMap.get(key) ?? null) : null;
    },
  };

  const mockDocument = {
    documentElement: {
      classList: {
        remove: (...tokens: string[]) => {
          for (const token of tokens) {
            classes.delete(token);
          }
        },
        add: (...tokens: string[]) => {
          for (const token of tokens) {
            classes.add(token);
          }
        },
      },
      style,
    },
  };

  const mockWindow = {
    localStorage: mockLocalStorage,
    matchMedia: (query: string) => ({
      matches: query === "(prefers-color-scheme: dark)" && Boolean(options.prefersDark),
    }),
  };

  const context = vm.createContext({
    localStorage: mockLocalStorage,
    document: mockDocument,
    window: mockWindow,
  });

  vm.runInContext(scriptMatch![1], context);
  return { classes, colorScheme: style.colorScheme };
}

describe("ST-003: Theme Migration, Pre-Hydration HTML & PWA Manifest/Icons", () => {
  const webRoot = resolve(import.meta.dirname, "../..");
  const indexHtmlPath = resolve(webRoot, "index.html");
  const manifestPath = resolve(webRoot, "public/manifest.webmanifest");
  const icon192Path = resolve(webRoot, "public/icons/icon-192.png");
  const icon512Path = resolve(webRoot, "public/icons/icon-512.png");

  beforeEach(() => {
    localStorage.clear();
    vi.spyOn(Storage.prototype, "setItem");
  });

  afterEach(() => {
    vi.resetModules();
    vi.restoreAllMocks();
    localStorage.clear();
  });

  describe("1. New persistence key", () => {
    it("should use splitly-theme as the persistence key, not bill-splitter-theme", async () => {
      const { useThemeStore } = await import("@/stores/theme-store");
      const store = useThemeStore.getState();

      store.setTheme("dark");

      expect(localStorage.setItem).toHaveBeenCalledWith(
        "splitly-theme",
        expect.stringContaining('"theme":"dark"'),
      );

      const setItemCalls = vi.mocked(localStorage.setItem).mock.calls;
      const usesOldKey = setItemCalls.some((call) => call[0] === "bill-splitter-theme");
      expect(usesOldKey).toBe(false);
    });
  });

  describe("2. Legacy migration", () => {
    it("should migrate dark theme from bill-splitter-theme to splitly-theme", async () => {
      localStorage.setItem(
        "bill-splitter-theme",
        JSON.stringify({
          state: { theme: "dark" },
          version: 0,
        }),
      );

      const { useThemeStore } = await import("@/stores/theme-store");
      const store = useThemeStore.getState();

      expect(store.theme).toBe("dark");

      const newKeyData = localStorage.getItem("splitly-theme");
      expect(newKeyData).not.toBeNull();
      const parsed = JSON.parse(newKeyData!) as { state: { theme: string } };
      expect(parsed.state.theme).toBe("dark");
    });

    it("should migrate light theme from bill-splitter-theme to splitly-theme", async () => {
      localStorage.setItem(
        "bill-splitter-theme",
        JSON.stringify({
          state: { theme: "light" },
          version: 0,
        }),
      );

      const { useThemeStore } = await import("@/stores/theme-store");
      const store = useThemeStore.getState();

      expect(store.theme).toBe("light");

      const newKeyData = localStorage.getItem("splitly-theme");
      expect(newKeyData).not.toBeNull();
      const parsed = JSON.parse(newKeyData!) as { state: { theme: string } };
      expect(parsed.state.theme).toBe("light");
    });

    it("should migrate system theme from bill-splitter-theme to splitly-theme", async () => {
      localStorage.setItem(
        "bill-splitter-theme",
        JSON.stringify({
          state: { theme: "system" },
          version: 0,
        }),
      );

      const { useThemeStore } = await import("@/stores/theme-store");
      const store = useThemeStore.getState();

      expect(store.theme).toBe("system");

      const newKeyData = localStorage.getItem("splitly-theme");
      expect(newKeyData).not.toBeNull();
      const parsed = JSON.parse(newKeyData!) as { state: { theme: string } };
      expect(parsed.state.theme).toBe("system");
    });

    it("should prefer existing splitly-theme over bill-splitter-theme", async () => {
      localStorage.setItem(
        "bill-splitter-theme",
        JSON.stringify({
          state: { theme: "light" },
          version: 0,
        }),
      );
      localStorage.setItem(
        "splitly-theme",
        JSON.stringify({
          state: { theme: "dark" },
          version: 0,
        }),
      );

      const { useThemeStore } = await import("@/stores/theme-store");
      const store = useThemeStore.getState();

      expect(store.theme).toBe("dark");
    });
  });

  describe("3. Defensive migration", () => {
    it("should handle malformed JSON in bill-splitter-theme without throwing and default to system", async () => {
      localStorage.setItem("bill-splitter-theme", "{ invalid json :::");

      const mod = await import("@/stores/theme-store");
      expect(mod.useThemeStore.getState().theme).toBe("system");
    });

    it("should handle malformed JSON in splitly-theme without throwing and default to system", async () => {
      localStorage.setItem("splitly-theme", "{ invalid json :::");

      const mod = await import("@/stores/theme-store");
      expect(mod.useThemeStore.getState().theme).toBe("system");
    });

    it("should default to system when state.theme is missing in legacy key", async () => {
      localStorage.setItem(
        "bill-splitter-theme",
        JSON.stringify({
          state: {},
          version: 0,
        }),
      );

      const { useThemeStore } = await import("@/stores/theme-store");
      expect(useThemeStore.getState().theme).toBe("system");
    });

    it("should default to system when theme value is unsupported in legacy key", async () => {
      localStorage.setItem(
        "bill-splitter-theme",
        JSON.stringify({
          state: { theme: "rainbow" },
          version: 0,
        }),
      );

      const { useThemeStore } = await import("@/stores/theme-store");
      expect(useThemeStore.getState().theme).toBe("system");
    });

    it("should default to system when theme value is unsupported in splitly-theme", async () => {
      localStorage.setItem(
        "splitly-theme",
        JSON.stringify({
          state: { theme: "rainbow" },
          version: 0,
        }),
      );

      const { useThemeStore } = await import("@/stores/theme-store");
      expect(useThemeStore.getState().theme).toBe("system");
    });

    it("should handle unavailable localStorage gracefully and keep theme at system", async () => {
      vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
        throw new Error("Storage unavailable");
      });

      const mod = await import("@/stores/theme-store");
      expect(mod.useThemeStore.getState().theme).toBe("system");
    });
  });

  describe("4. Splinzu document metadata", () => {
    it("should have title Splinzu", () => {
      const html = readFileSync(indexHtmlPath, "utf-8");
      expect(html).toMatch(/<title>Splinzu<\/title>/);
    });

    it("should have mobile viewport meta tag", () => {
      const html = readFileSync(indexHtmlPath, "utf-8");
      expect(html).toMatch(
        /<meta\s+name="viewport"\s+content="width=device-width,\s*initial-scale=1\.0"\s*\/?>/,
      );
    });

    it("should have theme-color meta tag with #5B35F0", () => {
      const html = readFileSync(indexHtmlPath, "utf-8");
      expect(html).toMatch(/<meta\s+name="theme-color"\s+content="#5B35F0"\s*\/?>/);
    });

    it("should have manifest link", () => {
      const html = readFileSync(indexHtmlPath, "utf-8");
      expect(html).toMatch(/<link\s+rel="manifest"\s+href="\/manifest\.webmanifest"\s*\/?>/);
    });

    it("should have local 192x192 icon link", () => {
      const html = readFileSync(indexHtmlPath, "utf-8");
      expect(html).toMatch(/<link\s+rel="icon"\s+[^>]*href="\/icons\/icon-192\.png"[^>]*>/);
    });

    it("should have local 512x512 icon link", () => {
      const html = readFileSync(indexHtmlPath, "utf-8");
      expect(html).toMatch(/<link\s+rel="icon"\s+[^>]*href="\/icons\/icon-512\.png"[^>]*>/);
    });
  });

  describe("5. Pre-hydration ordering and behavior", () => {
    it("should have inline bootstrap script before /src/main.tsx", () => {
      const html = readFileSync(indexHtmlPath, "utf-8");

      const inlineScriptMatch = html.match(/<script>[\s\S]*?splitly-theme[\s\S]*?<\/script>/);
      const mainScriptMatch = html.match(/<script[^>]+src="\/src\/main\.tsx"/);

      expect(inlineScriptMatch).toBeTruthy();
      expect(mainScriptMatch).toBeTruthy();

      expect(inlineScriptMatch!.index!).toBeLessThan(mainScriptMatch!.index!);
    });

    it("should apply .dark and dark colorScheme when splitly-theme is dark", () => {
      const result = runPreHydrationScript(indexHtmlPath, {
        storage: { "splitly-theme": JSON.stringify({ state: { theme: "dark" }, version: 0 }) },
        prefersDark: false,
        initialClasses: ["light"],
      });

      expect(result.classes.has("dark")).toBe(true);
      expect(result.classes.has("light")).toBe(false);
      expect(result.colorScheme).toBe("dark");
    });

    it("should apply .light and light colorScheme when splitly-theme is light", () => {
      const result = runPreHydrationScript(indexHtmlPath, {
        storage: { "splitly-theme": JSON.stringify({ state: { theme: "light" }, version: 0 }) },
        prefersDark: true,
        initialClasses: ["dark"],
      });

      expect(result.classes.has("light")).toBe(true);
      expect(result.classes.has("dark")).toBe(false);
      expect(result.colorScheme).toBe("light");
    });

    it("should follow matchMedia when splitly-theme is system", () => {
      const darkResult = runPreHydrationScript(indexHtmlPath, {
        storage: { "splitly-theme": JSON.stringify({ state: { theme: "system" }, version: 0 }) },
        prefersDark: true,
      });
      expect(darkResult.classes.has("dark")).toBe(true);
      expect(darkResult.classes.has("light")).toBe(false);
      expect(darkResult.colorScheme).toBe("dark");

      const lightResult = runPreHydrationScript(indexHtmlPath, {
        storage: { "splitly-theme": JSON.stringify({ state: { theme: "system" }, version: 0 }) },
        prefersDark: false,
      });
      expect(lightResult.classes.has("light")).toBe(true);
      expect(lightResult.classes.has("dark")).toBe(false);
      expect(lightResult.colorScheme).toBe("light");
    });

    it("should fall back to bill-splitter-theme when splitly-theme is absent and prefer splitly-theme when both exist", () => {
      const legacyDark = runPreHydrationScript(indexHtmlPath, {
        storage: {
          "bill-splitter-theme": JSON.stringify({ state: { theme: "dark" }, version: 0 }),
        },
        prefersDark: false,
      });
      expect(legacyDark.classes.has("dark")).toBe(true);
      expect(legacyDark.colorScheme).toBe("dark");

      const precedenceLight = runPreHydrationScript(indexHtmlPath, {
        storage: {
          "splitly-theme": JSON.stringify({ state: { theme: "light" }, version: 0 }),
          "bill-splitter-theme": JSON.stringify({ state: { theme: "dark" }, version: 0 }),
        },
        prefersDark: true,
      });
      expect(precedenceLight.classes.has("light")).toBe(true);
      expect(precedenceLight.classes.has("dark")).toBe(false);
      expect(precedenceLight.colorScheme).toBe("light");
    });

    it("should safely fall back to system preference when JSON is malformed without throwing", () => {
      const malformedNew = runPreHydrationScript(indexHtmlPath, {
        storage: { "splitly-theme": "{ invalid json :::" },
        prefersDark: true,
      });
      expect(malformedNew.classes.has("dark")).toBe(true);
      expect(malformedNew.colorScheme).toBe("dark");

      const malformedLegacy = runPreHydrationScript(indexHtmlPath, {
        storage: { "bill-splitter-theme": "{ invalid json :::" },
        prefersDark: false,
      });
      expect(malformedLegacy.classes.has("light")).toBe(true);
      expect(malformedLegacy.colorScheme).toBe("light");
    });

    it("should safely fall back to system preference when localStorage throws without throwing", () => {
      const darkSystem = runPreHydrationScript(indexHtmlPath, {
        throwOnGetItem: true,
        prefersDark: true,
      });
      expect(darkSystem.classes.has("dark")).toBe(true);
      expect(darkSystem.colorScheme).toBe("dark");

      const lightSystem = runPreHydrationScript(indexHtmlPath, {
        throwOnGetItem: true,
        prefersDark: false,
      });
      expect(lightSystem.classes.has("light")).toBe(true);
      expect(lightSystem.colorScheme).toBe("light");
    });
  });

  describe("6. Offline asset policy", () => {
    it("should allow the Stitch Material Symbols stylesheet only", () => {
      const html = readFileSync(indexHtmlPath, "utf-8");
      const cdnLinks = html.match(/<link[^>]+https?:\/\//gi) ?? [];
      expect(cdnLinks).toHaveLength(3);
      expect(html).toContain("Material+Symbols+Outlined");
      // The font holds only the icons named in the link; one missing there shows as plain text.
      const shell = readFileSync(resolve(webRoot, "src/components/app-shell.tsx"), "utf-8");
      const used = [...shell.matchAll(/icon: "(\w+)"/g)].map((match) => match[1]).sort();
      expect(used).toHaveLength(4);
      expect(html).toContain(`icon_names=${used.join(",")}&`);
    });

    it("should have zero HTTP(S) CDN scripts", () => {
      const html = readFileSync(indexHtmlPath, "utf-8");
      const cdnScriptMatch = html.match(/<script[^>]+https?:\/\//gi);
      expect(cdnScriptMatch).toBeNull();
    });

    it("should not reference /vite.svg", () => {
      const html = readFileSync(indexHtmlPath, "utf-8");
      expect(html).not.toContain("/vite.svg");
    });
  });

  describe("7. Manifest contract", () => {
    it("should have manifest.webmanifest file", () => {
      expect(existsSync(manifestPath)).toBe(true);
    });

    it("should have name: Splinzu", () => {
      expect(existsSync(manifestPath)).toBe(true);
      const manifest = JSON.parse(readFileSync(manifestPath, "utf-8")) as { name: string };
      expect(manifest.name).toBe("Splinzu");
    });

    it("should have short_name: Splinzu", () => {
      expect(existsSync(manifestPath)).toBe(true);
      const manifest = JSON.parse(readFileSync(manifestPath, "utf-8")) as { short_name: string };
      expect(manifest.short_name).toBe("Splinzu");
    });

    it("should have start_url: /", () => {
      expect(existsSync(manifestPath)).toBe(true);
      const manifest = JSON.parse(readFileSync(manifestPath, "utf-8")) as { start_url: string };
      expect(manifest.start_url).toBe("/");
    });

    it("should have display: standalone", () => {
      expect(existsSync(manifestPath)).toBe(true);
      const manifest = JSON.parse(readFileSync(manifestPath, "utf-8")) as { display: string };
      expect(manifest.display).toBe("standalone");
    });

    it("should have background_color: #FAF9FF", () => {
      expect(existsSync(manifestPath)).toBe(true);
      const manifest = JSON.parse(readFileSync(manifestPath, "utf-8")) as {
        background_color: string;
      };
      expect(manifest.background_color).toBe("#FAF9FF");
    });

    it("should have theme_color: #5B35F0", () => {
      expect(existsSync(manifestPath)).toBe(true);
      const manifest = JSON.parse(readFileSync(manifestPath, "utf-8")) as { theme_color: string };
      expect(manifest.theme_color).toBe("#5B35F0");
    });

    it("should have 192x192 icon entry with correct properties", () => {
      expect(existsSync(manifestPath)).toBe(true);
      const manifest = JSON.parse(readFileSync(manifestPath, "utf-8")) as {
        icons?: Array<{ src: string; sizes: string; type: string }>;
      };

      const icon192 = manifest.icons?.find((icon) => icon.sizes === "192x192");
      expect(icon192).toBeDefined();
      expect(icon192?.src).toBe("/icons/icon-192.png");
      expect(icon192?.type).toBe("image/png");
    });

    it("should have 512x512 icon entry with correct properties", () => {
      expect(existsSync(manifestPath)).toBe(true);
      const manifest = JSON.parse(readFileSync(manifestPath, "utf-8")) as {
        icons?: Array<{ src: string; sizes: string; type: string }>;
      };

      const icon512 = manifest.icons?.find((icon) => icon.sizes === "512x512");
      expect(icon512).toBeDefined();
      expect(icon512?.src).toBe("/icons/icon-512.png");
      expect(icon512?.type).toBe("image/png");
    });
  });

  describe("8. PNG validity", () => {
    it("should have valid 192x192 PNG with signature, IHDR, IDAT, IEND, and valid CRCs", () => {
      assertValidPng(icon192Path, 192, 192);
    });

    it("should have valid 512x512 PNG with signature, IHDR, IDAT, IEND, and valid CRCs", () => {
      assertValidPng(icon512Path, 512, 512);
    });
  });

  describe("9. Build copy", () => {
    const distManifestPath = resolve(webRoot, "dist/manifest.webmanifest");
    const distIcon192Path = resolve(webRoot, "dist/icons/icon-192.png");
    const distIcon512Path = resolve(webRoot, "dist/icons/icon-512.png");

    it("should copy manifest.webmanifest to dist/ matching public/ byte-for-byte", () => {
      expect(existsSync(distManifestPath)).toBe(true);
      expect(existsSync(manifestPath)).toBe(true);
      expect(readFileSync(distManifestPath).equals(readFileSync(manifestPath))).toBe(true);
    });

    it("should copy icons to dist/icons/ matching public/icons/ byte-for-byte", () => {
      expect(existsSync(distIcon192Path)).toBe(true);
      expect(existsSync(distIcon512Path)).toBe(true);
      expect(existsSync(icon192Path)).toBe(true);
      expect(existsSync(icon512Path)).toBe(true);
      expect(readFileSync(distIcon192Path).equals(readFileSync(icon192Path))).toBe(true);
      expect(readFileSync(distIcon512Path).equals(readFileSync(icon512Path))).toBe(true);
    });
  });
});
