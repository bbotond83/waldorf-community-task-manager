import type { AdminAccess } from "./admin-client.ts";
import type { EventEmitter } from "./events.ts";

/**
 * The app-side sign-in lockout (BR2.3): the three database steps behind it, with the one place that decides
 * what a failed step means. Reserve decides "locked or allowed" and counts the attempt in one step, so
 * simultaneous wrong passwords cannot all pass; release gives back exactly the reservation one request made;
 * clear forgets every attempt of an address. A failed release or clear never changes what the person is told:
 * the reservation then stays counted until the 15-minute rule expires it, and one event line says so.
 */
export type ReserveOutcome =
  | { kind: "reserved"; attemptId: string }
  | { kind: "locked" }
  /** The step could not be reached or answered something else: the caller must refuse (fail closed). */
  | { kind: "failed" };

type LockoutDeps = Readonly<{ admin: AdminAccess; events: EventEmitter }>;

export async function reserveAttempt(
  deps: LockoutDeps,
  email: string,
  emailHash: string,
): Promise<ReserveOutcome> {
  const answer = await deps.admin.callFunction("sign_in_attempt_reserve", {
    p_email_hash: emailHash,
  });
  if (answer.ok && answer.value.state === "success") {
    if (answer.value.code === "locked") return { kind: "locked" };
    const attemptId = answer.value.fields.attempt_id;
    if (answer.value.code === "reserved" && typeof attemptId === "string") {
      return { kind: "reserved", attemptId };
    }
  }
  deps.events.emit("lockout_step_failed", { address: email }, "reserve");
  return { kind: "failed" };
}

/** Gives back the reservation of one request (the sign-in service failed, which is no fault of the person). */
export async function releaseAttempt(
  deps: LockoutDeps,
  email: string,
  emailHash: string,
  attemptId: string,
): Promise<void> {
  const answer = await deps.admin.callFunction("sign_in_attempt_release", {
    p_email_hash: emailHash,
    p_attempt_id: attemptId,
  });
  if (!answer.ok || answer.value.state !== "success") {
    deps.events.emit("lockout_step_failed", { address: email }, "release");
  }
}

/** Forgets every attempt of the address: after a correct password, or a finished password reset. */
export async function clearAttempts(
  deps: LockoutDeps,
  email: string,
  emailHash: string,
): Promise<void> {
  const answer = await deps.admin.callFunction("sign_in_attempt_clear", {
    p_email_hash: emailHash,
  });
  if (!answer.ok || answer.value.state !== "success") {
    deps.events.emit("lockout_step_failed", { address: email }, "clear");
  }
}
