import { NextRequest } from "next/server";
import { loadActiveCharacter, loadCharacter } from "@/lib/eve-identity";
import { loadIndustrySuggestionsSaved } from "@/lib/industry-suggestions-store";
import { parseIskAmount } from "@/lib/format";
import { withLocalUser } from "@/lib/local-user";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = withLocalUser(async (request: NextRequest) => {
  const fromQuery = Number(request.nextUrl.searchParams.get("characterId"));
  const characterId =
    Number.isFinite(fromQuery) && fromQuery > 0
      ? fromQuery
      : loadActiveCharacter()?.characterId ?? null;
  if (!characterId || !loadCharacter(characterId)) {
    return Response.json({ error: "Link a character and select it in the header switcher." }, { status: 400 });
  }

  const buyHub = Number(request.nextUrl.searchParams.get("buyHubStationId"));
  const sellHub = Number(request.nextUrl.searchParams.get("sellHubStationId"));
  const installHub = Number(request.nextUrl.searchParams.get("installStationId"));
  const includeBpc = request.nextUrl.searchParams.get("includeBpc") !== "0";
  const minSoldVolume30d = Number(
    request.nextUrl.searchParams.get("minSoldVolume30d") ??
      request.nextUrl.searchParams.get("minSellVolume") ??
      "1",
  );
  const limit = Number(request.nextUrl.searchParams.get("limit") ?? "60");
  const maxSpendRaw = request.nextUrl.searchParams.get("maxSpendIsk");
  const maxSpend =
    maxSpendRaw != null && maxSpendRaw !== ""
      ? parseIskAmount(maxSpendRaw) ?? (Number(maxSpendRaw) > 0 ? Number(maxSpendRaw) : null)
      : null;

  const saved = await loadIndustrySuggestionsSaved(characterId, {
    buyHubStationId: Number.isFinite(buyHub) && buyHub > 0 ? buyHub : null,
    sellHubStationId: Number.isFinite(sellHub) && sellHub > 0 ? sellHub : null,
    installStationId: Number.isFinite(installHub) && installHub > 0 ? installHub : null,
    includeBpc,
    minSoldVolume30d: Number.isFinite(minSoldVolume30d) ? minSoldVolume30d : 1,
    limit: Number.isFinite(limit) ? limit : 60,
    maxSpendIsk: maxSpend,
  });

  return Response.json(saved, { headers: { "Cache-Control": "no-store" } });
});