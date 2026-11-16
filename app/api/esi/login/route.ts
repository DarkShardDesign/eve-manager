import { randomBytes } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { eveSsoConfigured } from "@/lib/config";
import { authorizeUrl } from "@/lib/esi-auth";
import { withLocalUser } from "@/lib/local-user";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = withLocalUser((request: NextRequest) => {
  const origin = request.nextUrl.origin;
  const home = new URL("/", origin);
  if (!eveSsoConfigured()) {
    home.searchParams.set("eve", "error");
    home.searchParams.set("reason", "Set EVE_CLIENT_ID and EVE_CLIENT_SECRET in .env.local.");
    return NextResponse.redirect(home);
  }
  const state = randomBytes(16).toString("hex");
  const accountId = Number(request.nextUrl.searchParams.get("accountId"));
  const link = {
    eveAccountId: Number.isFinite(accountId) && accountId > 0 ? accountId : null,
    newAccount: request.nextUrl.searchParams.get("newAccount") === "1",
  };
  try {
    const url = authorizeUrl(state, request.url);
    const res = NextResponse.redirect(url);
    const cookie = {
      httpOnly: true,
      sameSite: "lax" as const,
      path: "/",
      maxAge: 600,
      secure: request.nextUrl.protocol === "https:",
    };
    res.cookies.set("eve_oauth_state", state, cookie);
    res.cookies.set("eve_oauth_link", JSON.stringify(link), cookie);
    return res;
  } catch (err) {
    home.searchParams.set("eve", "error");
    home.searchParams.set("reason", err instanceof Error ? err.message : String(err));
    return NextResponse.redirect(home);
  }
});