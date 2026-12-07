import { URGENT_CANCELLATION_LABEL } from "../../../src/application/approval-urgency.ts";

/**
 * The urgent mark of a cancellation request whose duty starts within 48 hours (QA-36-04). It reuses the status pill's
 * look and warning icon but is its own element, so a card or detail keeps exactly one state badge. The icon is
 * decoration only; the word is what assistive technology reads.
 */
export function UrgentBadge({ testId }: Readonly<{ testId: string }>) {
  return (
    <span className="admin-urgent-badge" data-testid={testId}>
      <svg
        className="status-badge-icon status-badge-icon-negative"
        data-status-icon="warning"
        viewBox="0 0 16 16"
        aria-hidden="true"
        focusable="false"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M8 2.6L14 13H2zM8 6.6v3M8 11.3v.01" />
      </svg>
      {URGENT_CANCELLATION_LABEL}
    </span>
  );
}
