import { AdminAccessState } from "../_components/AdminAccessState.tsx";
import { AdminMutationForm } from "../_components/AdminMutationForm.tsx";
import { MutationResultRegion } from "../_components/MutationResultRegion.tsx";
import { retryErasureAction, runLifecycleAction } from "../advanced-actions.ts";
import { resolveAdminFacade } from "../_lib/facade.ts";
import { lifecycleRequestKey } from "../_lib/removal-state.ts";
import { resolveAdminSession } from "../_lib/session.ts";
import { LIFECYCLE_EXPECTED_OUTCOMES } from "../../../src/application/contracts.ts";
import type {
  ApplicationResult,
  LifecycleCandidateModel,
  LifecycleExpectedOutcome,
  PendingErasureListModel,
} from "../../../src/application/index.ts";
import { formatMoment } from "../../../src/application/delivery-labels.ts";
import { statusDisplay } from "../../../src/application/status-labels.ts";
import { ERASURE_TEXTS, LIFECYCLE_TEXTS } from "../../../src/data/copy.ts";
import { StatusBadge } from "../../../src/runtime/StatusBadge.tsx";

export default async function PrivacyLifecyclePage({
  searchParams,
}: Readonly<{ searchParams: Promise<{ eligibility?: string }> }>) {
  const [session, facade, query] = await Promise.all([
    resolveAdminSession(),
    resolveAdminFacade(),
    searchParams,
  ]);
  if (session.state !== "success" || !facade) return <AdminAccessState kind="denied" />;
  const [result, erasures] = await Promise.all([
    facade.lifecycle.list(session.data.applicationSession, session.data.scope, {
      eligibility: query.eligibility,
    }),
    facade.lifecycle.erasures(session.data.applicationSession, session.data.scope),
  ]);
  if (result.state === "denied" || result.state === "invalidated")
    return <AdminAccessState kind="denied" />;
  return (
    <section className="admin-page" data-testid="admin-lifecycle-page">
      <header>
        <p className="eyebrow">Adminisztráció · adatvédelem</p>
        <h1 tabIndex={-1} autoFocus>
          Adat-életciklus
        </h1>
        <p>A jogosultság és a megőrzési feltételek minden futtatáskor újraellenőrződnek.</p>
      </header>
      {/* QA-36-06: the run's result stays here after the family leaves the list (or the list empties). */}
      <MutationResultRegion testId="admin-lifecycle-result">
        {result.state === "success" ? (
          <ul className="advanced-collection" data-testid="admin-lifecycle-list">
            {result.data.candidates.map((candidate) => (
              <li
                className="advanced-panel"
                key={candidate.id}
                data-testid={`admin-lifecycle-${candidate.id}`}
              >
                <h2>{candidate.label}</h2>
                <p>
                  Állapot: <StatusBadge as="strong" {...statusDisplay(candidate.eligibility)} />
                </p>
                {candidate.blockerSummary && (
                  <p className="blocked-panel">Blokkoló: {candidate.blockerSummary}</p>
                )}
                {candidate.eligibility !== "blocked" && (
                  <LifecycleRunForm
                    candidate={candidate}
                    outcome={LIFECYCLE_EXPECTED_OUTCOMES[candidate.eligibility]}
                  />
                )}
              </li>
            ))}
          </ul>
        ) : result.state === "empty" ? (
          <p>Nincs életciklus-jelölt.</p>
        ) : (
          <p role="alert">Hiba történt.</p>
        )}
      </MutationResultRegion>
      <PendingErasures result={erasures} />
    </section>
  );
}

/**
 * The run form of one family (data safety U3, BR5.3, BR8.2): the button and the confirmation name the outcome the run
 * will really have, the screen's outcome travels with the request so a different one is refused, and the request key is
 * built from the family, its version and that outcome, so a repeated send is a repeat.
 */
function LifecycleRunForm({
  candidate,
  outcome,
}: Readonly<{
  candidate: LifecycleCandidateModel;
  outcome: LifecycleExpectedOutcome;
}>) {
  return (
    <AdminMutationForm
      action={runLifecycleAction}
      submitLabel={LIFECYCLE_TEXTS.button[outcome]}
      testId={`admin-lifecycle-run-${candidate.id}`}
      resultOutside
    >
      <label>
        <input
          type="checkbox"
          name="confirmed"
          value="yes"
          data-testid={`admin-lifecycle-confirm-${candidate.id}`}
        />{" "}
        {LIFECYCLE_TEXTS.confirmation[outcome]}
      </label>
      <input type="hidden" name="familyId" value={candidate.id} />
      {/* The name the screen shows, for the result line only (QA-36-06, FR6.4); the run itself does not use it. */}
      <input type="hidden" name="familyName" value={candidate.label} />
      <input type="hidden" name="expectedVersion" value={candidate.version} />
      <input type="hidden" name="expectedOutcome" value={outcome} />
      <input
        type="hidden"
        name="idempotencyKey"
        value={lifecycleRequestKey(candidate.id, candidate.version, outcome)}
      />
    </AdminMutationForm>
  );
}

/**
 * The sign-in addresses of removed members that are not erased yet (data safety U2, BR5.7), each with a retry. Reason,
 * date, tries and the last failure only; no address, name or family. The retry key names the erasure and its tries, so
 * a second click on the same row is a repeat and a click after another failure is a new try.
 */
function PendingErasures({
  result,
}: Readonly<{ result: ApplicationResult<PendingErasureListModel> }>) {
  return (
    <section className="admin-erasures" data-testid="admin-erasures">
      <h2>{ERASURE_TEXTS.listTitle}</h2>
      <p>{ERASURE_TEXTS.listIntro}</p>
      {result.state === "success" ? (
        <ul className="advanced-collection" data-testid="admin-erasure-list">
          {result.data.items.map((item) => (
            <li
              className="advanced-panel"
              key={item.erasureId}
              data-testid={`admin-erasure-${item.erasureId}`}
            >
              <dl className="admin-erasure-facts">
                <div>
                  <dt>{ERASURE_TEXTS.reason}</dt>
                  <dd>{ERASURE_TEXTS.reasons[item.reason]}</dd>
                </div>
                <div>
                  <dt>{ERASURE_TEXTS.createdAt}</dt>
                  <dd>{formatMoment(item.createdAt)}</dd>
                </div>
                <div>
                  <dt>{ERASURE_TEXTS.attempts}</dt>
                  <dd>{item.attempts}</dd>
                </div>
                <div>
                  <dt>{ERASURE_TEXTS.lastFailure}</dt>
                  <dd>
                    {item.lastFailure
                      ? `${ERASURE_TEXTS.failures[item.lastFailure]}${item.lastStatus ? ` (${item.lastStatus})` : ""}`
                      : ERASURE_TEXTS.noFailure}
                  </dd>
                </div>
              </dl>
              <AdminMutationForm
                action={retryErasureAction}
                submitLabel={ERASURE_TEXTS.retry}
                testId={`admin-erasure-retry-${item.erasureId}`}
              >
                <input type="hidden" name="erasureId" value={item.erasureId} />
                <input
                  type="hidden"
                  name="idempotencyKey"
                  value={`erasure-${item.erasureId}-${item.attempts}`}
                />
              </AdminMutationForm>
            </li>
          ))}
        </ul>
      ) : result.state === "empty" ? (
        <p data-testid="admin-erasure-empty">{ERASURE_TEXTS.empty}</p>
      ) : (
        <p role="alert">Hiba történt.</p>
      )}
    </section>
  );
}
