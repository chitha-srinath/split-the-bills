import type { GroupSummary } from "@bill-splitter/core";
import { render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-router", () => ({
  Link: ({ children, className }: { children: ReactNode; className?: string }) => (
    <a href="#group" className={className}>
      {children}
    </a>
  ),
}));

import { GroupCard } from "../components/group-card";

const base = {
  id: "g1",
  name: "Goa Trip",
  billCount: 5,
  totalSpendDisplay: 100,
  netBalanceDisplay: -12.4,
  currencies: ["USD"],
  members: ["Ananya", "Rahul", "Alex"],
  transfers: [],
} as unknown as GroupSummary;
const format = (n: number) => `$${n.toFixed(2)}`;

describe("GroupCard (Stitch All Groups)", () => {
  it("shared groups lead with the owner and read the balance from your side", () => {
    render(<GroupCard group={{ ...base, role: "member", ownerName: "Ananya" }} format={format} />);
    expect(screen.getByText("Owned by Ananya")).toBeInTheDocument();
    expect(screen.getByText("$12.40").parentElement).toHaveTextContent("You owe $12.40");
  });

  it("shows the owner's and members' photos, and initials for members without one", () => {
    const { container } = render(
      <GroupCard
        group={{
          ...base,
          role: "member",
          ownerName: "Ananya",
          ownerPhoto: "https://photos.test/ananya",
          memberPhotos: ["https://photos.test/ananya", null, "https://photos.test/alex"],
        }}
        format={format}
      />,
    );
    expect([...container.querySelectorAll("img")].map((img) => img.src)).toEqual([
      "https://photos.test/ananya",
      "https://photos.test/ananya",
      "https://photos.test/alex",
    ]);
    expect(screen.getByText("R")).toBeInTheDocument();
  });

  it("your groups show the item count beside how long a debt has been due", () => {
    render(
      <GroupCard
        group={{ ...base, lastActivityAt: new Date().toISOString() }}
        format={format}
        showAge
      />,
    );
    expect(screen.getByText(/5 items ·/)).toBeInTheDocument();
    expect(screen.getByText(/Due/)).toBeInTheDocument();
    // Just added: "now", never "now ago".
    expect(screen.getByText("now")).toHaveTextContent(/^now$/);
  });

  it("a settled group says Settled on All Groups and its item count on Home", () => {
    const settled = { ...base, netBalanceDisplay: 0 };
    const { unmount } = render(<GroupCard group={settled} format={format} showAge />);
    expect(screen.getByText("Settled")).toHaveTextContent("5 items · Settled");
    unmount();
    render(<GroupCard group={settled} format={format} />);
    expect(screen.getByText("5 items")).toBeInTheDocument();
  });
});
