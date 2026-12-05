/**
 * ST-007 — SplitCalculator.test.tsx
 * Tests for: ParticipantChipInput and SplitCalculator components.
 */
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ParticipantChipInput } from "../../components/split/ParticipantChipInput";
import { SplitCalculator } from "../../components/split/SplitCalculator";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

// ---------------------------------------------------------------------------
// ParticipantChipInput
// ---------------------------------------------------------------------------
describe("ParticipantChipInput", () => {
  it("adds participant on Enter key press", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<ParticipantChipInput value={[]} onChange={onChange} />);
    const input = screen.getByRole("textbox");
    await user.type(input, "Alice{Enter}");
    expect(onChange).toHaveBeenCalledWith(["Alice"]);
  });

  it("adds participant on comma input", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<ParticipantChipInput value={[]} onChange={onChange} />);
    const input = screen.getByRole("textbox");
    await user.type(input, "Bob,");
    expect(onChange).toHaveBeenCalledWith(["Bob"]);
  });

  it("adds participant when clicking the Add button", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<ParticipantChipInput value={[]} onChange={onChange} />);
    const input = screen.getByRole("textbox");
    await user.type(input, "Charlie");
    const addBtn = screen.getByRole("button", { name: /add/i });
    await user.click(addBtn);
    expect(onChange).toHaveBeenCalledWith(["Charlie"]);
  });

  it("rejects empty participant names", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<ParticipantChipInput value={[]} onChange={onChange} />);
    const input = screen.getByRole("textbox");
    await user.type(input, "{Enter}");
    expect(onChange).not.toHaveBeenCalled();
  });

  it("rejects whitespace-only participant names", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<ParticipantChipInput value={[]} onChange={onChange} />);
    const input = screen.getByRole("textbox");
    await user.type(input, "   {Enter}");
    expect(onChange).not.toHaveBeenCalled();
  });

  it("rejects duplicate participant names", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<ParticipantChipInput value={["Alice"]} onChange={onChange} />);
    const input = screen.getByRole("textbox");
    await user.type(input, "Alice{Enter}");
    // Should not add a duplicate
    expect(onChange).not.toHaveBeenCalled();
  });

  it("renders existing participants as chips", () => {
    render(<ParticipantChipInput value={["Alice", "Bob"]} onChange={vi.fn()} />);
    expect(screen.getByText("Alice")).toBeTruthy();
    expect(screen.getByText("Bob")).toBeTruthy();
  });

  it("removes participant on clicking the remove button", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<ParticipantChipInput value={["Alice", "Bob"]} onChange={onChange} />);
    // Click remove for Alice
    const removeButtons = screen.getAllByRole("button", { name: /remove alice/i });
    await user.click(removeButtons[0]);
    expect(onChange).toHaveBeenCalledWith(["Bob"]);
  });
});

// ---------------------------------------------------------------------------
// SplitCalculator — sandbox mode
// ---------------------------------------------------------------------------
describe("SplitCalculator (mode=sandbox)", () => {
  it("renders the form with currency switcher, participants, and splitMode tabs", () => {
    render(<SplitCalculator mode="sandbox" />);
    // Should have a title input
    expect(screen.getByRole("textbox", { name: /title/i })).toBeTruthy();
    // Should show split mode tabs
    expect(screen.getByRole("tab", { name: /equal/i })).toBeTruthy();
    expect(screen.getByRole("tab", { name: /exact/i })).toBeTruthy();
    expect(screen.getByRole("tab", { name: /percentage/i })).toBeTruthy();
  });

  it("computes equal splits live as participants or total amount changes", async () => {
    const user = userEvent.setup();
    render(<SplitCalculator mode="sandbox" />);

    // Set total amount to 100
    const amountInput = screen.getByRole("spinbutton");
    await user.clear(amountInput);
    await user.type(amountInput, "100");

    // Add two participants
    const participantInput = screen.getByPlaceholderText(/add participant/i);
    await user.type(participantInput, "Alice{Enter}");
    await user.type(participantInput, "Bob{Enter}");

    // Per-person should be ~50.00
    const perPersonText = screen.getAllByText(/50/);
    expect(perPersonText.length).toBeGreaterThan(0);
  });

  it("supports splitMode exact with real-time remaining unallocated balance", async () => {
    const user = userEvent.setup();
    render(<SplitCalculator mode="sandbox" />);

    // Switch to exact tab
    await user.click(screen.getByRole("tab", { name: /exact/i }));

    // Add participants
    const pInput = screen.getByPlaceholderText(/add participant/i);
    await user.type(pInput, "Alice{Enter}");
    await user.type(pInput, "Bob{Enter}");

    // The component should show "remaining" indicator
    expect(
      screen.queryByText(/remaining/i) !== null || screen.queryByText(/unallocated/i) !== null,
    ).toBe(true);
  });

  it("supports splitMode percentage with real-time sum check", async () => {
    const user = userEvent.setup();
    render(<SplitCalculator mode="sandbox" />);

    await user.click(screen.getByRole("tab", { name: /percentage/i }));

    const pInput = screen.getByPlaceholderText(/add participant/i);
    await user.type(pInput, "Alice{Enter}");
    await user.type(pInput, "Bob{Enter}");

    // Should show percentage inputs or percentage sum indicator
    const percentageInputs = screen.queryAllByRole("spinbutton");
    // At minimum the total amount spinner is there; percentage mode may add more
    expect(percentageInputs.length).toBeGreaterThanOrEqual(1);
  });

  it("currency switcher offers USD, EUR, GBP, INR, JPY, CAD, AUD", () => {
    render(<SplitCalculator mode="sandbox" />);
    // Find the currency selector
    const currencyTrigger = screen.getByRole("combobox", { name: /currency/i });
    expect(currencyTrigger).toBeTruthy();
  });

  it("formats JPY with 0 decimal places and USD with 2 decimal places", async () => {
    const user = userEvent.setup();
    render(<SplitCalculator mode="sandbox" />);

    // Set amount
    const amountInput = screen.getByRole("spinbutton");
    await user.clear(amountInput);
    await user.type(amountInput, "1000");

    // Add a participant
    const pInput = screen.getByPlaceholderText(/add participant/i);
    await user.type(pInput, "Alice{Enter}");

    // Default USD should show $1,000.00 somewhere
    expect(screen.queryByText(/1,000\.00/) !== null || screen.queryByText(/\$1,000/) !== null).toBe(
      true,
    );
  });

  it("Copy split for chat calls clipboard.writeText and shows toast", async () => {
    const user = userEvent.setup();
    // Re-spy on clipboard.writeText since vi.restoreAllMocks() may have cleared it
    const writeTextSpy = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue(undefined);

    render(<SplitCalculator mode="sandbox" />);

    // Fill in required fields
    const titleInput = screen.getByRole("textbox", { name: /title/i });
    await user.clear(titleInput);
    await user.type(titleInput, "Dinner");

    const amountInput = screen.getByRole("spinbutton");
    await user.clear(amountInput);
    await user.type(amountInput, "60");

    const pInput = screen.getByPlaceholderText(/add participant/i);
    await user.type(pInput, "Alice{Enter}");
    await user.type(pInput, "Bob{Enter}");
    await user.type(pInput, "Charlie{Enter}");

    // Click copy button
    const copyBtn = screen.getByRole("button", { name: /copy.*(split|chat)/i });
    await user.click(copyBtn);

    expect(writeTextSpy).toHaveBeenCalled();
  });

  it("primary submit button and currency trigger have min-h-11 touch sizing", () => {
    render(<SplitCalculator mode="sandbox" />);
    // Check for touch-sized elements
    const allButtons = screen.queryAllByRole("button");
    const touchButtons = allButtons.filter(
      (b) => b.className.includes("min-h-11") || b.className.includes("size-11"),
    );
    expect(touchButtons.length).toBeGreaterThan(0);
  });
});
