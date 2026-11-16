import { NextRequest } from "next/server";
import { loadActiveCorporationId } from "@/lib/corp-identity";
import { corporationExists, loadCorporationSheet } from "@/lib/corporation-sheet";
import { withLocalUser } from "@/lib/local-user";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = withLocalUser((request: NextRequest) => {
  const fromQuery = Number(request.nextUrl.searchParams.get("corporationId"));
  const corporationId =
    Number.isFinite(fromQuery) && fromQuery > 0 ? fromQuery : loadActiveCorporationId();
  if (!corporationId || !corporationExists(corporationId)) {
    return Response.json({ sheet: null, corporationId: null });
  }
  const sheet = loadCorporationSheet(corporationId);
  return Response.json({ sheet, corporationId });
});