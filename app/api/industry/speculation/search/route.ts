import { NextRequest } from "next/server";
import { searchBlueprintTypes } from "@/lib/industry-blueprint-search";
import { withLocalUser } from "@/lib/local-user";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = withLocalUser(async (request: NextRequest) => {
  const q = request.nextUrl.searchParams.get("q") ?? "";
  const limit = Number(request.nextUrl.searchParams.get("limit") ?? 24);
  const results = searchBlueprintTypes(q, Number.isFinite(limit) ? limit : 24);
  return Response.json({ results });
});