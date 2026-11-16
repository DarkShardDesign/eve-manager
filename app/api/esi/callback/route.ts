import { NextRequest, NextResponse } from "next/server";
import { exchangeAuthorizationCode } from "@/lib/esi-auth";
import type { SsoLinkIntent } from "@/lib/eve-identity";
import { syncCharacterSheet } from "@/lib/esi-sync";
import { withLocalUser } from "@/lib/local-user";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = withLocalUser(async (request: NextRequest) => {
  const origin = request.nextUrl.origin;
  const home = new URL("/", origin);

  function errRedirect(reason: string) {
    home.searchParams.set("eve", "error");
    home.searchParams.set("reason", reason);
    const res = NextResponse.redirect(home);
    res.cookies.delete("eve_oauth_state");
    res.cookies.delete("eve_oauth_link");
    return res;
  }

  const code = request.nextUrl.searchParams.get("code");
  const state = request.nextUrl.searchParams.get("state");
  const expected = request.cookies.get("eve_oauth_state")?.value;
  if (!code) return errRedirect("EVE SSO did not return an authorization code.");
  if (!state || !expected || state !== expected) return errRedirect("EVE SSO state mismatch. Try logging in again.");

  let link: SsoLinkIntent = { eveAccountId: null, newAccount: false };
  try {
    const raw = request.cookies.get("eve_oauth_link")?.value;
    if (raw) link = JSON.parse(raw) as SsoLinkIntent;
  } catch {
    /* default */
  }

  try {
    const character = await exchangeAuthorizationCode(code, request.url, link);
    await syncCharacterSheet(character.characterId);
    home.searchParams.set("eve", "ok");
    const res = NextResponse.redirect(home);
    res.cookies.delete("eve_oauth_state");
    res.cookies.delete("eve_oauth_link");
    return res;
  } catch (err) {
    return errRedirect(err instanceof Error ? err.message : String(err));
  }
});