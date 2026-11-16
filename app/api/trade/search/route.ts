import { NextRequest } from "next/server";
import { searchTradeTypes } from "@/lib/trade-market";
import { withLocalUser } from "@/lib/local-user";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = withLocalUser(async (request: NextRequest) => {
  const q = request.nextUrl.searchParams.get("q") ?? "";
  const limit = Number(request.nextUrl.searchParams.get("limit") ?? 20);
  const results = searchTradeTypes(q, Number.isFinite(limit) ? Math.min(50, Math.max(1, limit)) : 20);
  return Response.json({ results });
});