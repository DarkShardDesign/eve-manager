import {
  ESI_SCOPES,
  ESI_SSO_AUTHORIZE,
  ESI_SSO_REVOKE,
  ESI_SSO_TOKEN,
  defaultUserAgent,
  eveSsoCallbackUrl,
  eveSsoClientId,
  eveSsoClientSecret,
  eveSsoConfigured,
} from "./config";
import { esiFetch } from "./esi";
import {
  esiRosterStatus,
  loadActiveCharacter,
  loadCharacter,
  persistLinkedCharacter,
  unlinkCharacter,
  type SsoLinkIntent,
  type StoredCharacter,
} from "./eve-identity";
import type { EsiAuthStatus } from "./types";

type TokenResponse = {
  access_token: string;
  expires_in: number;
  refresh_token: string;
  token_type: string;
};

type JwtPayload = {
  sub?: string;
  name?: string;
  owner?: string;
  scp?: string | string[];
  exp?: number;
};

export function esiAuthStatus(requestUrl?: string): EsiAuthStatus {
  return esiRosterStatus(requestUrl);
}

export function authorizeUrl(state: string, requestUrl?: string): string {
  if (!eveSsoConfigured()) throw new Error("Set EVE_CLIENT_ID and EVE_CLIENT_SECRET in .env.local.");
  const url = new URL(ESI_SSO_AUTHORIZE);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("redirect_uri", eveSsoCallbackUrl(requestUrl));
  url.searchParams.set("client_id", eveSsoClientId());
  url.searchParams.set("scope", ESI_SCOPES.join(" "));
  url.searchParams.set("state", state);
  return url.toString();
}

export async function exchangeAuthorizationCode(
  code: string,
  requestUrl?: string,
  link: SsoLinkIntent = { eveAccountId: null, newAccount: false },
): Promise<StoredCharacter> {
  const token = await tokenRequest({ grant_type: "authorization_code", code });
  return persistTokens(token, link, true, requestUrl);
}

export async function getValidAccessToken(characterId?: number): Promise<string> {
  const row = characterId ? loadCharacter(characterId) : loadActiveCharacter();
  if (!row) throw new Error("Log in with EVE first.");
  const exp = row.accessExpiresAt ? Date.parse(row.accessExpiresAt) : 0;
  if (row.accessToken && Number.isFinite(exp) && exp - 60_000 > Date.now()) return row.accessToken;
  const token = await tokenRequest({
    grant_type: "refresh_token",
    refresh_token: row.refreshToken,
  });
  const saved = await persistTokens(token, { eveAccountId: row.eveAccountId, newAccount: false }, false);
  return saved.accessToken!;
}

export async function revokeAndClearAuth(characterId?: number): Promise<void> {
  const row = characterId ? loadCharacter(characterId) : loadActiveCharacter();
  if (!row) return;
  const { refreshToken } = unlinkCharacter(row.characterId);
  if (refreshToken) {
    try {
      await revokeRequest(refreshToken);
    } catch {
      /* still drop local tokens */
    }
  }
}

async function persistTokens(
  token: TokenResponse,
  link: SsoLinkIntent,
  activate: boolean,
  requestUrl?: string,
): Promise<StoredCharacter> {
  const jwt = decodeJwt(token.access_token);
  const characterId = Number(String(jwt.sub ?? "").split(":").pop());
  if (!Number.isFinite(characterId) || characterId < 1) throw new Error("SSO token was missing a character id.");
  const characterName = String(jwt.name ?? `Character ${characterId}`);
  const ownerHash = typeof jwt.owner === "string" ? jwt.owner : null;
  const scopes = Array.isArray(jwt.scp) ? jwt.scp.join(" ") : typeof jwt.scp === "string" ? jwt.scp : ESI_SCOPES.join(" ");
  const expires = new Date(Date.now() + Math.max(60, token.expires_in - 30) * 1000).toISOString();
  const affiliation = await fetchAffiliation(characterId);
  void requestUrl;
  return persistLinkedCharacter({
    characterId,
    name: characterName,
    corporationId: affiliation.corporationId,
    corporationName: affiliation.corporationName,
    corporationTicker: affiliation.corporationTicker,
    refreshToken: token.refresh_token,
    accessToken: token.access_token,
    accessExpiresAt: expires,
    ownerHash,
    scopes,
    link,
    activate,
  });
}

export async function fetchAffiliation(characterId: number): Promise<{
  corporationId: number | null;
  corporationName: string | null;
  corporationTicker: string | null;
}> {
  const charRes = await esiFetch(`/characters/${characterId}/`);
  if (!charRes.ok) return { corporationId: null, corporationName: null, corporationTicker: null };
  const char = (await charRes.json()) as { corporation_id?: number };
  const corporationId = Number(char.corporation_id);
  if (!Number.isFinite(corporationId) || corporationId < 1) {
    return { corporationId: null, corporationName: null, corporationTicker: null };
  }
  const corpRes = await esiFetch(`/corporations/${corporationId}/`);
  const corp = corpRes.ok ? ((await corpRes.json()) as { name?: string; ticker?: string }) : null;
  return {
    corporationId,
    corporationName: corp?.name ?? null,
    corporationTicker: corp?.ticker ?? null,
  };
}

async function tokenRequest(body: Record<string, string>): Promise<TokenResponse> {
  if (!eveSsoConfigured()) throw new Error("Set EVE_CLIENT_ID and EVE_CLIENT_SECRET in .env.local.");
  const basic = Buffer.from(`${eveSsoClientId()}:${eveSsoClientSecret()}`).toString("base64");
  const res = await fetch(ESI_SSO_TOKEN, {
    method: "POST",
    headers: {
      Authorization: `Basic ${basic}`,
      "Content-Type": "application/x-www-form-urlencoded",
      Accept: "application/json",
      "User-Agent": defaultUserAgent(),
    },
    body: new URLSearchParams(
      body.grant_type === "authorization_code"
        ? { ...body, redirect_uri: eveSsoCallbackUrl() }
        : body,
    ),
    cache: "no-store",
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`EVE SSO token: ${res.status} ${text.slice(0, 240)}`);
  }
  const json = (await res.json()) as TokenResponse;
  if (!json.access_token || !json.refresh_token) throw new Error("EVE SSO did not return access and refresh tokens.");
  return json;
}

async function revokeRequest(refreshToken: string): Promise<void> {
  if (!eveSsoConfigured()) return;
  const basic = Buffer.from(`${eveSsoClientId()}:${eveSsoClientSecret()}`).toString("base64");
  await fetch(ESI_SSO_REVOKE, {
    method: "POST",
    headers: {
      Authorization: `Basic ${basic}`,
      "Content-Type": "application/x-www-form-urlencoded",
      "User-Agent": defaultUserAgent(),
    },
    body: new URLSearchParams({ token: refreshToken, token_type_hint: "refresh_token" }),
    cache: "no-store",
  });
}

function decodeJwt(token: string): JwtPayload {
  const part = token.split(".")[1];
  if (!part) throw new Error("Access token was not a JWT.");
  const padded = part.replace(/-/g, "+").replace(/_/g, "/") + "==".slice((part.length * 3) % 4);
  return JSON.parse(Buffer.from(padded, "base64").toString("utf8")) as JwtPayload;
}