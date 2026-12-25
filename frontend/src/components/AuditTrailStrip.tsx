import { useId, useState } from "react";
import { formatDateTime, shortName } from "../format";
import { Button } from "./Button";
import { Notice } from "./Notice";
import "./AuditTrailStrip.css";

/** One entry of `GET /patients/{id}/audit`, as `AuditEntryOut` in
 * `backend/app/audit.py` sends it. Kept field for field, so the client function that
 * fetches it can return `AuditEvent[]` without a mapping step. */
export interface AuditEvent {
  id: number;
  /** ISO timestamp. */
  created_at: string;
  actor_id: number;
  actor_name: string;
  /** An `AuditAction` value such as `fact.approved`. A string, not a union: the
   * backend adds actions without a migration, and an unknown one still renders. */
  action: string;
  target_type: string;
  target_id: number;
  /** What changed. Only `note` is shown here; the rest is clinical content kept for
   * the screens that explain a change. */
  details: Record<string, unknown> | null;
}

/** The past-tense word for each action this strip knows. "Approved" reads as "Approved
 * by P. Nair, 4:02 PM". An action missing here falls back to `fallbackVerb`. */
const VERBS: Record<string, string> = {
  "fact.approved": "Approved",
  "fact.corrected": "Corrected",
  "fact.rejected": "Rejected",
  "conflict.resolved": "Resolved",
  "conflict.dismissed": "Dismissed",
  "conflict.reopened": "Reopened",
  "summary.generated": "Summary requested",
  "patient.created": "Patient added",
  "user.created": "User added",
  "user.deactivated": "User deactivated",
  "user.assigned": "Given access",
  "user.unassigned": "Access removed",
};

/** "fact.marked_stale" becomes "Marked stale": the part after the dot, in words. */
function fallbackVerb(action: string): string {
  const words = (action.split(".").pop() ?? action).replace(/_/g, " ").trim();
  return words ? words[0].toUpperCase() + words.slice(1) : "Changed";
}

/** The line for one event, such as "Approved by P. Nair, 18 Oct 2026, 4:02 PM". */
function auditEventLabel(event: AuditEvent): string {
  const verb = VERBS[event.action] ?? fallbackVerb(event.action);
  return `${verb} by ${shortName(event.actor_name)}, ${formatDateTime(event.created_at)}`;
}

function noteOf(event: AuditEvent): string | null {
  const note = event.details?.note;
  return typeof note === "string" && note.trim() ? note : null;
}

export interface AuditTrailStripProps {
  /** Newest first, as the endpoint returns them. */
  events: AuditEvent[];
  loading?: boolean;
  /** A message when the history could not be loaded. */
  error?: string | null;
  /** Shows **Try again** beside the error. */
  onRetry?: () => void;
}

/** The history of a fact or conflict as a compact vertical timeline: a dot per event
 * on a hairline, newest first, each note under its event. Collapsed, it shows only the
 * latest event; **Show history** opens the rest. The caller passes the events of one
 * target, filtered from the patient's audit log. */
export function AuditTrailStrip({
  events,
  loading = false,
  error = null,
  onRetry,
}: AuditTrailStripProps) {
  const [open, setOpen] = useState(false);
  const listId = useId();

  if (loading) {
    return (
      <p className="audit-trail audit-trail__state" role="status">
        Loading history…
      </p>
    );
  }
  if (error) {
    return (
      <div className="audit-trail">
        <Notice tone="error">{error}</Notice>
        {onRetry && (
          <Button size="small" onClick={onRetry}>
            Try again
          </Button>
        )}
      </div>
    );
  }
  if (events.length === 0) {
    return <p className="audit-trail audit-trail__state">No history yet.</p>;
  }

  const shown = open ? events : events.slice(0, 1);
  return (
    <div className="audit-trail">
      <ol id={listId} className="audit-trail__list" aria-label="History">
        {shown.map((event) => (
          <li key={event.id} className="audit-trail__event">
            <span className="audit-trail__label">{auditEventLabel(event)}</span>
            {noteOf(event) && (
              <span className="audit-trail__note">
                With note: {noteOf(event)}
              </span>
            )}
          </li>
        ))}
      </ol>
      {events.length > 1 && (
        <button
          type="button"
          className="audit-trail__toggle"
          aria-expanded={open}
          aria-controls={listId}
          onClick={() => setOpen(!open)}
        >
          {open
            ? "Hide history"
            : `Show history (${events.length - 1} earlier)`}
        </button>
      )}
    </div>
  );
}
