import { NextRequest } from "next/server";
import { ensureCorpHangarDivisionsForCorp } from "@/lib/corp-hangar-divisions";
import { getValidAccessToken } from "@/lib/esi-auth";
import { loadActiveCharacter, loadCharacter } from "@/lib/eve-identity";
import { ensureIndustryBlueprintLocations } from "@/lib/blueprint-locations";
import { blueprintProductTypeId, ensureBlueprintProducts } from "@/lib/blueprint-products";
import { ensureTypeMeta } from "@/lib/type-meta";
import { getDb } from "@/lib/store";
import { currentUserId } from "@/lib/user-context";
import { loadIndustryBlueprints } from "@/lib/industry-blueprints";
import { withLocalUser } from "@/lib/local-user";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = withLocalUser(async (request: NextRequest) => {
  const fromQuery = Number(request.nextUrl.searchParams.get("characterId"));
  const characterId =
    Number.isFinite(fromQuery) && fromQuery > 0 ? fromQuery : loadActiveCharacter()?.characterId ?? null;
  if (!characterId || !loadCharacter(characterId)) {
    return Response.json(
      { error: "Link a character and select it in the header switcher." },
      { status: 400 },
    );
  }
  const character = loadCharacter(characterId)!;
  const db = getDb();
  const userId = currentUserId();
  const typeIds = [
    ...(db
      .prepare("SELECT DISTINCT type_id AS id FROM esi_char_blueprints WHERE user_id = ? AND character_id = ?")
      .all(userId, characterId) as { id: number }[]),
    ...(character.corporationId
      ? (db
          .prepare("SELECT DISTINCT type_id AS id FROM esi_corp_blueprints WHERE user_id = ? AND corporation_id = ?")
          .all(userId, character.corporationId) as { id: number }[])
      : []),
  ].map((r) => r.id);
  await ensureBlueprintProducts(typeIds);
  const productIds = typeIds.map((id) => blueprintProductTypeId(id)).filter((id): id is number => id != null && id > 0);
  await ensureTypeMeta([...typeIds, ...productIds]);
  let placeToken: string | undefined;
  try {
    placeToken = await getValidAccessToken(characterId);
  } catch {
    /* best-effort structure names */
  }
  if (character.corporationId) {
    await ensureCorpHangarDivisionsForCorp(character.corporationId, characterId);
  }
  await ensureIndustryBlueprintLocations(characterId, character.corporationId, { token: placeToken });
  return Response.json(loadIndustryBlueprints(characterId));
});