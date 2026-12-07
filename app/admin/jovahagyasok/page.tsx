import { AdminFilterBar } from "../_components/AdminFilterBar.tsx";
import { listReturnQuery } from "../_components/AdminBackLink.tsx";
import { resolveListStatus } from "../../../src/application/status-labels.ts";
import { AdminPagination } from "../_components/AdminPagination.tsx";
import { AsyncStatePanel } from "../_components/AsyncStatePanel.tsx";
import { ResponsiveCollection } from "../_components/ResponsiveCollection.tsx";
import { resolveAdminFacade } from "../_lib/facade.ts";
import { resolveAdminSession } from "../_lib/session.ts";
import { terminalFailure } from "../../../src/application/results.ts";
import { isUrgentApproval, sortUrgentFirst } from "../../../src/application/approval-urgency.ts";
import { UrgentBadge } from "../_components/UrgentBadge.tsx";

export default async function ApprovalsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const query = await searchParams;
  const q = typeof query.q === "string" ? query.q : "";
  const { state, unknown } = resolveListStatus(
    "approvals",
    typeof query.state === "string" ? query.state : "",
  );
  const session = await resolveAdminSession();
  const facade = await resolveAdminFacade();
  // Urgency is measured when the page is shown (QA-36-04): an undecided request is urgent while 48 hours or less are left.
  const now = new Date();
  const result =
    session.state === "success" && facade
      ? await facade.listApprovals(session.data.applicationSession, session.data.scope, {
          q,
          state,
        })
      : terminalFailure();
  return (
    <section className="admin-page admin-approvals-page" data-testid="admin-approvals-page">
      <header>
        <p className="eyebrow">Adminisztráció</p>
        <h1 tabIndex={-1}>Jóváhagyások</h1>
        <p data-testid="admin-approvals-intro">
          A jogosult működési kör kérelmei. Az indoklást a kérelem részletei között látod.
        </p>
      </header>
      <AdminFilterBar
        action="/admin/jovahagyasok"
        list="approvals"
        query={q}
        state={state}
        unknownState={unknown}
      />
      <AsyncStatePanel
        result={result}
        testId="admin-approvals-state"
        emptyMessage="Nincs a szűrésnek megfelelő kérelem."
      >
        {(data) => (
          <>
            <ResponsiveCollection
              items={sortUrgentFirst(data.items, now)}
              basePath="/admin/jovahagyasok"
              testId="admin-approvals-list"
              returnQuery={listReturnQuery({ q, state })}
              marker={(item) =>
                isUrgentApproval(item, now) ? (
                  <UrgentBadge testId={`admin-approvals-urgent-${item.id}`} />
                ) : null
              }
            />
            <AdminPagination />
          </>
        )}
      </AsyncStatePanel>
    </section>
  );
}
