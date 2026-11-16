import { NextRequest } from "next/server";
import { loadActiveCharacter, loadCharacter } from "@/lib/eve-identity";
import { searchInstallStations } from "@/lib/install-station-search";
import { withLocalUser } from "@/lib/local-user";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = withLocalUser(async (request: NextRequest) => {
  const q = request.nextUrl.searchParams.get("q")?.trim() ?? "";
  if (q.length < 2) return Response.json({ results: [] });

  const fromQuery = Number(request.nextUrl.searchParams.get("characterId"));
  const characterId =
    Number.isFinite(fromQuery) && fromQuery > 0 && loadCharacter(fromQuery)
      ? fromQuery
      : loadActiveCharacter()?.characterId ?? null;

  const results = await searchInstallStations(q, characterId, 24);
  return Response.json({ results }, { headers: { "Cache-Control": "no-store" } });
});