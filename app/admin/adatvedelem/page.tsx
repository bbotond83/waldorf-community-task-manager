import { AdminAccessState } from "../_components/AdminAccessState.tsx";
import { AdminMutationForm } from "../_components/AdminMutationForm.tsx";
import { retryErasureAction, runLifecycleAction } from "../advanced-actions.ts";
import { resolveAdminFacade } from "../_lib/facade.ts";
import { resolveAdminSession } from "../_lib/session.ts";
import type { ApplicationResult, PendingErasureListModel } from "../../../src/application/index.ts";
import { formatMoment } from "../../../src/application/delivery-labels.ts";
import { statusDisplay } from "../../../src/application/status-labels.ts";
import { ERASURE_TEXTS } from "../../../src/data/copy.ts";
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
                <AdminMutationForm
                  action={runLifecycleAction}
                  submitLabel={
                    candidate.eligibility === "eligible-delete"
                      ? "Törlés végrehajtása"
                      : "Anonimizálás végrehajtása"
                  }
                  testId={`admin-lifecycle-run-${candidate.id}`}
                >
                  <label>
                    <input type="checkbox" name="confirmed" value="yes" /> Megerősítem a
                    visszafordíthatatlan következményt
                  </label>
                  <input type="hidden" name="familyId" value={candidate.id} />
                  <input type="hidden" name="expectedVersion" value={candidate.version} />
                  <input
                    type="hidden"
                    name="idempotencyKey"
                    value={`lifecycle-${candidate.id}-v${candidate.version}`}
                  />
                </AdminMutationForm>
              )}
            </li>
          ))}
        </ul>
      ) : result.state === "empty" ? (
        <p>Nincs életciklus-jelölt.</p>
      ) : (
        <p role="alert">Hiba történt.</p>
      )}
      <PendingErasures result={erasures} />
    </section>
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
