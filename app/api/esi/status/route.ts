import { esiAuthStatus } from "@/lib/esi-auth";
import { enrichRosterAccounts } from "@/lib/training-preview";
import { withLocalUser } from "@/lib/local-user";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = withLocalUser((request) => {
  const auth = esiAuthStatus(request.url);
  return Response.json({ ...auth, accounts: enrichRosterAccounts(auth.accounts) });
});