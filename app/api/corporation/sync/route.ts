import { NextRequest } from "next/server";
import { loadActiveCorporationId } from "@/lib/corp-identity";
import { syncCorporation } from "@/lib/esi-corp-sync";
import { corporationExists, loadCorporationSheet } from "@/lib/corporation-sheet";
import { withLocalUser } from "@/lib/local-user";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = withLocalUser(async (request: NextRequest) => {
  const body = (await request.json().catch(() => ({}))) as { corporationId?: number; characterId?: number };
  const fromBody = Number(body.corporationId);
  const corporationId =
    Number.isFinite(fromBody) && fromBody > 0 ? fromBody : loadActiveCorporationId();
  if (!corporationId || !corporationExists(corporationId)) {
    return Response.json({ error: "No corporation selected or no linked character in corp." }, { status: 400 });
  }
  const fromChar = Number(body.characterId);
  const characterId = Number.isFinite(fromChar) && fromChar > 0 ? fromChar : undefined;
  const result = await syncCorporation(corporationId, { characterId });
  const sheet = loadCorporationSheet(corporationId);
  return Response.json({ sheet, corporationId, ...result });
});