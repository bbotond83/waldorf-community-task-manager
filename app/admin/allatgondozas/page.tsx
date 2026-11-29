import { AnimalSettingsScreen } from "../../_animal/AnimalScreens.tsx";
import { AdminAccessState } from "../_components/AdminAccessState.tsx";
import { resolveAdminSession } from "../_lib/session.ts";

export default async function AdminAnimalCarePage({
  searchParams,
}: Readonly<{ searchParams: Promise<{ tanev?: string }> }>) {
  const [session, { tanev }] = await Promise.all([resolveAdminSession(), searchParams]);
  if (session.state !== "success") return <AdminAccessState kind="denied" embedded />;
  return (
    <AnimalSettingsScreen
      session={session.data.applicationSession}
      scope={session.data.scope}
      schoolYearId={tanev || undefined}
    />
  );
}
