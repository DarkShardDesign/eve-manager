import { NextRequest } from "next/server";
import { esiRosterStatus, setActiveCharacter } from "@/lib/eve-identity";
import { withLocalUser } from "@/lib/local-user";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = withLocalUser(async (request: NextRequest) => {
  const body = (await request.json()) as { characterId?: number };
  const characterId = Number(body.characterId);
  if (!Number.isFinite(characterId) || characterId < 1) {
    return Response.json({ error: "Invalid character id." }, { status: 400 });
  }
  try {
    setActiveCharacter(characterId);
    return Response.json(esiRosterStatus(request.url));
  } catch (err) {
    return Response.json({ error: err instanceof Error ? err.message : String(err) }, { status: 400 });
  }
});