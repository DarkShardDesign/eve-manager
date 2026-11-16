import { NextRequest } from "next/server";
import { loadActiveCharacter, loadCharacter } from "@/lib/eve-identity";
import { loadCharacterSheet } from "@/lib/character-sheet";
import { syncCharacterSheet } from "@/lib/esi-sync";
import { withLocalUser } from "@/lib/local-user";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = withLocalUser(async (request: NextRequest) => {
  const body = (await request.json().catch(() => ({}))) as { characterId?: number };
  const fromBody = Number(body.characterId);
  const characterId =
    Number.isFinite(fromBody) && fromBody > 0 ? fromBody : loadActiveCharacter()?.characterId;
  if (!characterId || !loadCharacter(characterId)) {
    return Response.json({ error: "Link a character with EVE SSO first." }, { status: 400 });
  }
  const result = await syncCharacterSheet(characterId);
  const sheet = loadCharacterSheet(characterId);
  return Response.json({ sheet, characterId, ...result });
});