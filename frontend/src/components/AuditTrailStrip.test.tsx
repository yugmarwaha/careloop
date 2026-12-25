import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { AuditTrailStrip, type AuditEvent } from "./AuditTrailStrip";

function event(
  id: number,
  action: string,
  extra: Partial<AuditEvent> = {},
): AuditEvent {
  return {
    id,
    created_at: "2026-10-18T16:02:00",
    actor_id: 7,
    actor_name: "Priya Nair",
    action,
    target_type: action.split(".")[0],
    target_id: 3,
    details: null,
    ...extra,
  };
}

describe("AuditTrailStrip labels", () => {
  it.each([
    ["fact.approved", "Approved by P. Nair, 18 Oct 2026, 4:02 PM"],
    ["fact.corrected", "Corrected by P. Nair, 18 Oct 2026, 4:02 PM"],
    ["fact.rejected", "Rejected by P. Nair, 18 Oct 2026, 4:02 PM"],
    ["conflict.resolved", "Resolved by P. Nair, 18 Oct 2026, 4:02 PM"],
    ["conflict.dismissed", "Dismissed by P. Nair, 18 Oct 2026, 4:02 PM"],
    ["conflict.reopened", "Reopened by P. Nair, 18 Oct 2026, 4:02 PM"],
  ])("writes %s in plain words", (action, expected) => {
    render(<AuditTrailStrip events={[event(1, action)]} />);
    expect(screen.getByRole("listitem")).toHaveTextContent(expected);
  });

  it("falls back to the words of an unknown action", () => {
    render(<AuditTrailStrip events={[event(1, "fact.marked_stale")]} />);
    expect(screen.getByRole("listitem")).toHaveTextContent(
      /^Marked stale by P\. Nair/,
    );
  });
});

describe("AuditTrailStrip", () => {
  it("shows a loading message", () => {
    render(<AuditTrailStrip events={[]} loading />);
    expect(screen.getByRole("status")).toHaveTextContent("Loading history");
  });

  it("says when there is no history", () => {
    render(<AuditTrailStrip events={[]} />);
    expect(screen.getByText("No history yet.")).toBeInTheDocument();
  });

  it("shows an error with Try again", () => {
    const onRetry = vi.fn();
    render(
      <AuditTrailStrip
        events={[]}
        error="Could not load the history."
        onRetry={onRetry}
      />,
    );
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Could not load the history.",
    );
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(onRetry).toHaveBeenCalledOnce();
  });

  it("shows one event and no toggle when there is only one", () => {
    render(<AuditTrailStrip events={[event(1, "fact.approved")]} />);
    expect(screen.getAllByRole("listitem")).toHaveLength(1);
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("collapses to the latest event and opens the rest with a disclosure", () => {
    const events = [
      event(3, "conflict.reopened"),
      event(2, "conflict.dismissed", {
        details: { note: "Same drug, brand name." },
      }),
      event(1, "conflict.resolved"),
    ];
    render(<AuditTrailStrip events={events} />);
    expect(screen.getAllByRole("listitem")).toHaveLength(1);
    expect(screen.getByRole("listitem")).toHaveTextContent(
      "Reopened by P. Nair",
    );

    const toggle = screen.getByRole("button", {
      name: "Show history (2 earlier)",
    });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(toggle).toHaveAttribute(
      "aria-controls",
      screen.getByRole("list").id,
    );

    fireEvent.click(toggle);
    expect(screen.getAllByRole("listitem")).toHaveLength(3);
    expect(
      screen.getByText("With note: Same drug, brand name."),
    ).toBeInTheDocument();
    const hide = screen.getByRole("button", { name: "Hide history" });
    expect(hide).toHaveAttribute("aria-expanded", "true");

    fireEvent.click(hide);
    expect(screen.getAllByRole("listitem")).toHaveLength(1);
  });

  it("ignores a blank or non-text note", () => {
    render(
      <AuditTrailStrip
        events={[event(1, "fact.approved", { details: { note: "  " } })]}
      />,
    );
    expect(screen.queryByText(/With note/)).not.toBeInTheDocument();
  });
});
