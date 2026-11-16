import { NextRequest } from "next/server";
import { revokeAndClearAuth } from "@/lib/esi-auth";
import { esiRosterStatus } from "@/lib/eve-identity";
import { withLocalUser } from "@/lib/local-user";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = withLocalUser(async (request: NextRequest) => {
  const body = (await request.json().catch(() => ({}))) as { characterId?: number };
  const characterId = body.characterId ? Number(body.characterId) : undefined;
  await revokeAndClearAuth(characterId);
  return Response.json({ ok: true, auth: esiRosterStatus(request.url) });
});