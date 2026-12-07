"use client";

import { createContext, useState, type ReactNode } from "react";

/** Hands a success message to the nearest result region (see `AdminMutationForm`'s `resultOutside`). */
export const MutationResultContext = createContext<((message: string) => void) | null>(null);

/**
 * A page-level status line for forms that can disappear once they succeed (QA-36-06): a data protection run removes the
 * family from the list, and its form with it, so the form's own message would vanish. The forms inside report their
 * success here instead; the line stays until the page is left or reloaded, and the next success replaces it. The live
 * region is always present, so the new text is announced.
 */
export function MutationResultRegion({
  testId,
  children,
}: Readonly<{ testId: string; children: ReactNode }>) {
  const [message, setMessage] = useState("");
  return (
    <MutationResultContext value={setMessage}>
      <div role="status" aria-live="polite" data-testid={testId}>
        {message && (
          <p
            className="admin-action-state admin-action-state-success"
            data-testid={`${testId}-message`}
          >
            <strong>{message}</strong>
          </p>
        )}
      </div>
      {children}
    </MutationResultContext>
  );
}
