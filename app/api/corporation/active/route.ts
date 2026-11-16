import { NextRequest } from "next/server";
import { listCorporationRoster, setActiveCorporation } from "@/lib/corp-identity";
import { withLocalUser } from "@/lib/local-user";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = withLocalUser(async (request: NextRequest) => {
  const body = (await request.json()) as { corporationId?: number };
  const corporationId = Number(body.corporationId);
  if (!Number.isFinite(corporationId) || corporationId < 1) {
    return Response.json({ error: "Invalid corporation id." }, { status: 400 });
  }
  setActiveCorporation(corporationId);
  return Response.json({ corporations: listCorporationRoster(), corporationId });
});