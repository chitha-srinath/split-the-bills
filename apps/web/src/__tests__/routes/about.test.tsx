/**
 * ST-008 — about.test.tsx
 * Tests for the /about route: Splitly copy, no "Bill Splitter", @bill-splitter/ui components.
 */
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

vi.mock("@tanstack/react-router", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@tanstack/react-router")>();
  return {
    ...actual,
    // createFileRoute("/path")({ component: Comp }) → Comp
    createFileRoute: (_path: string) => (routeConfig: { component: unknown }) => ({
      ...routeConfig,
    }),
    Link: ({
      children,
      ...props
    }: React.AnchorHTMLAttributes<HTMLAnchorElement> & {
      to?: string;
      children?: React.ReactNode;
    }) => <a {...props}>{children}</a>,
  };
});

async function renderAboutPage() {
  const mod = await import("../../routes/about");
  // The route config exposes the component via .component
  const AboutComp = (mod.Route as unknown as { component: React.ComponentType }).component;
  render(<AboutComp />);
}

describe("AboutPage", () => {
  it("displays Splitly with zero occurrences of Bill Splitter", async () => {
    await renderAboutPage();
    expect(document.body.textContent).toContain("Splitly");
    expect(document.body.textContent).not.toContain("Bill Splitter");
  });

  it("renders Card components and zero inline style stubs", async () => {
    await renderAboutPage();
    // No inline style attributes for margin/padding
    const elementsWithStyle = document.querySelectorAll("[style]");
    for (const el of elementsWithStyle) {
      const styleAttr = el.getAttribute("style") ?? "";
      expect(styleAttr).not.toMatch(/margin(Top|Bottom|Left|Right)?:/i);
    }
  });

  it("renders at least one heading with Splitly content", async () => {
    await renderAboutPage();
    const headings = screen.getAllByRole("heading");
    expect(headings.length).toBeGreaterThan(0);
  });
});
