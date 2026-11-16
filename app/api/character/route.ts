import { NextRequest } from "next/server";
import { loadActiveCharacter, loadCharacter } from "@/lib/eve-identity";
import { loadCharacterSheet } from "@/lib/character-sheet";
import { withLocalUser } from "@/lib/local-user";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = withLocalUser((request: NextRequest) => {
  const fromQuery = Number(request.nextUrl.searchParams.get("characterId"));
  const characterId = Number.isFinite(fromQuery) && fromQuery > 0 ? fromQuery : loadActiveCharacter()?.characterId;
  if (!characterId || !loadCharacter(characterId)) return Response.json({ sheet: null, characterId: null });
  const sheet = loadCharacterSheet(characterId);
  return Response.json({ sheet, characterId });
});