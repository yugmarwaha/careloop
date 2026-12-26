import { cleanup, fireEvent, render, screen } from "@testing-library/react";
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
  it("writes each action in plain words", () => {
    for (const [action, expected] of [
      ["fact.approved", "Approved by P. Nair, 18 Oct 2026, 4:02 PM"],
      ["fact.corrected", "Corrected by P. Nair, 18 Oct 2026, 4:02 PM"],
      ["fact.rejected", "Rejected by P. Nair, 18 Oct 2026, 4:02 PM"],
      ["conflict.resolved", "Resolved by P. Nair, 18 Oct 2026, 4:02 PM"],
      ["conflict.dismissed", "Dismissed by P. Nair, 18 Oct 2026, 4:02 PM"],
      ["conflict.reopened", "Reopened by P. Nair, 18 Oct 2026, 4:02 PM"],
    ] as const) {
      render(<AuditTrailStrip events={[event(1, action)]} />);
      expect(screen.getByRole("listitem")).toHaveTextContent(expected);
      cleanup()
    }
  })
});

describe("AuditTrailStrip", () => {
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
});
