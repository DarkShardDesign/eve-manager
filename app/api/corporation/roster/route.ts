import { listCorporationRoster } from "@/lib/corp-identity";
import { withLocalUser } from "@/lib/local-user";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = withLocalUser(() => {
  return Response.json({ corporations: listCorporationRoster() });
});