import { join } from "node:path";

export const ESI_BASE = "https://esi.evetech.net";
export const ESI_DATASOURCE = "tranquility";
export const ESI_SSO_AUTHORIZE = "https://login.eveonline.com/v2/oauth/authorize";
export const ESI_SSO_TOKEN = "https://login.eveonline.com/v2/oauth/token";
export const ESI_SSO_REVOKE = "https://login.eveonline.com/v2/oauth/revoke";
export const APP_VERSION = "0.1.0";

/** Scopes for characters and corporations — broad set for future features. */
export const ESI_SCOPES = [
  "esi-skills.read_skills.v1",
  "esi-skills.read_skillqueue.v1",
  "esi-wallet.read_character_wallet.v1",
  "esi-wallet.read_corporation_wallets.v1",
  "esi-assets.read_assets.v1",
  "esi-assets.read_corporation_assets.v1",
  "esi-planets.manage_planets.v1",
  "esi-industry.read_character_jobs.v1",
  "esi-industry.read_corporation_jobs.v1",
  "esi-markets.read_character_orders.v1",
  "esi-markets.read_corporation_orders.v1",
  "esi-characters.read_blueprints.v1",
  "esi-corporations.read_blueprints.v1",
  "esi-characters.read_corporation_roles.v1",
  "esi-characters.read_titles.v1",
  "esi-corporations.read_divisions.v1",
  "esi-corporations.read_contacts.v1",
  "esi-corporations.read_titles.v1",
  "esi-corporations.read_corporation_membership.v1",
  "esi-corporations.read_structures.v1",
  "esi-corporations.track_members.v1",
  "esi-characters.read_notifications.v1",
  "esi-characters.read_fatigue.v1",
  "esi-characters.read_standings.v1",
  "esi-location.read_online.v1",
  "esi-location.read_location.v1",
  "esi-location.read_ship_type.v1",
  "esi-clones.read_clones.v1",
  "esi-clones.read_implants.v1",
  "esi-fittings.read_fittings.v1",
  "esi-universe.read_structures.v1",
  "esi-ui.open_window.v1",
  "esi-ui.write_waypoint.v1",
] as const;

export function defaultUserAgent(): string {
  const fromEnv = process.env.ESI_USER_AGENT?.trim();
  if (fromEnv) return fromEnv;
  return `EveManager/${APP_VERSION} (local; +https://developers.eveonline.com)`;
}

export function eveManagerMode(): "local" | "hosted" {
  const v = process.env.EVE_MANAGER_MODE?.trim().toLowerCase();
  if (v === "local" || v === "electron") return "local";
  if (v === "hosted") return "hosted";
  return "local";
}

export function dataDir(): string {
  const fromEnv = process.env.DATA_DIR?.trim();
  if (fromEnv) return fromEnv;
  return join(process.cwd(), ["da", "ta"].join(""));
}

export function eveSsoClientId(): string {
  return process.env.EVE_CLIENT_ID?.trim() ?? "";
}

export function eveSsoClientSecret(): string {
  return process.env.EVE_CLIENT_SECRET?.trim() ?? "";
}

export function eveSsoConfigured(): boolean {
  return Boolean(eveSsoClientId() && eveSsoClientSecret());
}

export function eveSsoCallbackUrl(requestUrl?: string): string {
  const fromEnv = process.env.EVE_CALLBACK_URL?.trim();
  if (fromEnv) return fromEnv.replace(/\/$/, "");
  if (requestUrl) {
    try {
      const u = new URL(requestUrl);
      return `${u.protocol}//${u.host}/api/esi/callback`;
    } catch {
      /* fall through */
    }
  }
  return "http://127.0.0.1:3000/api/esi/callback";
}