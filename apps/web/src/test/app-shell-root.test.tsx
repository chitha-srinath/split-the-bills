import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

describe("ST-013 responsive shell and root seam", () => {
  it("declares the four responsive destinations", () => {
    const source = fs.readFileSync(
      path.resolve(process.cwd(), "src/components/app-shell.tsx"),
      "utf8",
    );
    for (const path of ['to: "/"', 'to: "/stats"', 'to: "/friends"', 'to: "/profile"'])
      expect(source).toContain(path);
    // Adding a bill starts from Groups (home, ledger), not from the primary nav.
    expect(source).not.toContain('to: "/split"');
    expect(source).toContain('pathname.startsWith("/split")');
    expect(source).toContain("md:hidden");
    expect(source).toContain("hidden w-20");
    expect(source).toContain("hidden w-56");
  });
  it("contains scrolling inside the viewport shell", () => {
    const source = fs.readFileSync(
      path.resolve(process.cwd(), "src/components/app-shell.tsx"),
      "utf8",
    );
    expect(source).toContain("h-dvh w-full overflow-hidden");
    expect(source).toContain("min-h-0 min-w-0 flex-1");
    expect(source).toContain("min-h-0 flex-1 overflow-y-auto overscroll-contain");
  });
  it("uses the public route allowlist and query provider seam", () => {
    expect(fs.readFileSync(path.resolve(process.cwd(), "src/routes/__root.tsx"), "utf8")).toContain(
      'pathname.startsWith("/shared/")',
    );
    expect(fs.readFileSync(path.resolve(process.cwd(), "src/main.tsx"), "utf8")).toContain(
      "QueryClientProvider",
    );
  });
  it("registers only the canonical public share route", () => {
    const routeTree = fs.readFileSync(path.resolve(process.cwd(), "src/routeTree.gen.ts"), "utf8");
    expect(routeTree).toContain("/shared/$token");
    expect(routeTree).not.toContain("/share/$token");
  });
});
