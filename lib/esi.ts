import { ESI_BASE, ESI_DATASOURCE, defaultUserAgent } from "./config";

function compatibilityDate(): string {
  return new Date(Date.now() - 11 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

function headers(): HeadersInit {
  const ua = defaultUserAgent();
  return {
    Accept: "application/json",
    "User-Agent": ua,
    "X-User-Agent": ua,
    "X-Compatibility-Date": compatibilityDate(),
  };
}

async function sleep(ms: number) {
  await new Promise((r) => setTimeout(r, ms));
}

async function esiFetch(path: string, query: Record<string, string | number> = {}, attempt = 0): Promise<Response> {
  const url = new URL(path, ESI_BASE);
  url.searchParams.set("datasource", ESI_DATASOURCE);
  for (const [k, v] of Object.entries(query)) url.searchParams.set(k, String(v));
  const res = await fetch(url, { headers: headers(), cache: "no-store" });
  if ((res.status === 420 || res.status === 429 || res.status >= 500) && attempt < 5) {
    const wait = Number(res.headers.get("retry-after") ?? 2 + attempt * 2);
    await sleep(wait * 1000);
    return esiFetch(path, query, attempt + 1);
  }
  return res;
}

async function esiAuthFetch(
  path: string,
  token: string,
  query: Record<string, string | number> = {},
  attempt = 0,
): Promise<Response> {
  const url = new URL(path, ESI_BASE);
  url.searchParams.set("datasource", ESI_DATASOURCE);
  for (const [k, v] of Object.entries(query)) url.searchParams.set(k, String(v));
  const res = await fetch(url, {
    headers: { ...headers(), Authorization: `Bearer ${token}` },
    cache: "no-store",
  });
  if ((res.status === 420 || res.status === 429 || res.status >= 500) && attempt < 5) {
    const wait = Number(res.headers.get("retry-after") ?? 2 + attempt * 2);
    await sleep(wait * 1000);
    return esiAuthFetch(path, token, query, attempt + 1);
  }
  return res;
}

export { esiFetch };

async function esiAuthJson<T>(
  path: string,
  token: string,
  query: Record<string, string | number> = {},
): Promise<T> {
  const res = await esiAuthFetch(path, token, query);
  if (!res.ok) {
    const body = await res.text();
    const err = new Error(`ESI ${path}: ${res.status} ${body.slice(0, 200)}`);
    (err as Error & { status: number }).status = res.status;
    throw err;
  }
  return (await res.json()) as T;
}

export type EsiSkillSheet = {
  skills: { skill_id: number; skillpoints_in_skill: number; trained_skill_level: number; active_skill_level: number }[];
  total_sp: number;
  unallocated_sp?: number;
};

export type EsiQueueItem = {
  queue_position: number;
  skill_id: number;
  finished_level: number;
  start_date?: string;
  finish_date?: string;
};

export async function fetchCharacterSkills(characterId: number, token: string): Promise<EsiSkillSheet> {
  return esiAuthJson(`/characters/${characterId}/skills/`, token);
}

export async function fetchSkillQueue(characterId: number, token: string): Promise<EsiQueueItem[]> {
  return esiAuthJson(`/characters/${characterId}/skillqueue/`, token);
}

export async function fetchCharacterWallet(characterId: number, token: string): Promise<number> {
  return esiAuthJson(`/characters/${characterId}/wallet/`, token);
}

export type EsiRoles = {
  roles?: string[];
  roles_at_hq?: string[];
  roles_at_base?: string[];
  roles_at_other?: string[];
};

export async function fetchCharacterRoles(characterId: number, token: string): Promise<EsiRoles> {
  return esiAuthJson(`/characters/${characterId}/roles/`, token);
}

export type EsiCharacterTitle = {
  corporation_id: number;
  title: string;
};

export async function fetchCharacterTitles(characterId: number, token: string): Promise<EsiCharacterTitle[]> {
  return esiAuthJson(`/characters/${characterId}/titles/`, token);
}

export type EsiUniverseName = {
  id: number;
  name: string;
  category: string;
};

/** ESI POST /universe/names/ only accepts int32 ids (stations, systems, types, etc.). */
export const ESI_INT32_MAX = 2_147_483_647;

export function idFitsEsiInt32(id: number): boolean {
  return Number.isSafeInteger(id) && id > 0 && id <= ESI_INT32_MAX;
}

export async function fetchUniverseNames(ids: number[]): Promise<EsiUniverseName[]> {
  const unique = [...new Set(ids.filter(idFitsEsiInt32))];
  const out: EsiUniverseName[] = [];
  for (let i = 0; i < unique.length; i += 1000) {
    const chunk = unique.slice(i, i + 1000);
    const res = await fetch(new URL("/universe/names/", ESI_BASE), {
      method: "POST",
      headers: { ...headers(), "Content-Type": "application/json" },
      body: JSON.stringify(chunk),
      cache: "no-store",
    });
    if (res.status === 404) continue;
    if (!res.ok) {
      const body = await res.text();
      throw new Error(`ESI universe names: ${res.status} ${body.slice(0, 200)}`);
    }
    out.push(...((await res.json()) as EsiUniverseName[]));
  }
  return out;
}

function parseEsiJson<T>(text: string, rewrite?: (text: string) => string): T {
  return JSON.parse(rewrite ? rewrite(text) : text) as T;
}

export function quoteLargeEsiIds(text: string): string {
  return text.replace(/("(?:item_id|location_id|structure_id|character_id)"\s*:\s*)(\d{16,})/g, '$1"$2"');
}

export async function mapPool<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let i = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (true) {
      const idx = i++;
      if (idx >= items.length) return;
      out[idx] = await fn(items[idx]);
    }
  });
  await Promise.all(workers);
  return out;
}

export async function fetchAuthenticatedPages<T>(
  path: string,
  token: string,
  rewriteJson?: (text: string) => string,
): Promise<T[]> {
  const first = await esiAuthFetch(path, token, { page: 1 });
  if (!first.ok) {
    const body = await first.text();
    const err = new Error(`ESI ${path} page 1: ${first.status} ${body.slice(0, 200)}`);
    (err as Error & { status: number }).status = first.status;
    throw err;
  }
  const pages = Math.max(1, Number(first.headers.get("x-pages") ?? 1));
  const rows: T[] = parseEsiJson(await first.text(), rewriteJson);
  for (let page = 2; page <= pages; page++) {
    const res = await esiAuthFetch(path, token, { page });
    if (!res.ok) {
      const body = await res.text();
      throw new Error(`ESI ${path} page ${page}: ${res.status} ${body.slice(0, 200)}`);
    }
    rows.push(...parseEsiJson<T[]>(await res.text(), rewriteJson));
  }
  return rows;
}

export type EsiAsset = {
  item_id: string | number;
  type_id: number;
  quantity: number;
  location_id: string | number;
  location_type?: string;
  location_flag?: string;
  is_singleton?: boolean;
  is_blueprint_copy?: boolean;
};

export type EsiPlanet = {
  planet_id: number;
  planet_type: string;
  solar_system_id?: number;
  upgrade_level?: number;
  last_update?: string;
  num_pins?: number;
};

export type EsiPlanetPin = {
  pin_id: number;
  type_id: number;
  contents?: { type_id: number; amount: number }[];
  expiry_time?: string;
  schematic_id?: number | null;
  extractor_details?: { cycle_time?: number; product_type_id?: number } | null;
  factory_details?: { schematic_id?: number } | null;
};

export type EsiPlanetColony = { pins?: EsiPlanetPin[] };

export type EsiIndustryJob = {
  job_id: number;
  activity_id: number;
  blueprint_id?: number;
  blueprint_type_id?: number;
  product_type_id?: number;
  facility_id?: number;
  station_id?: number;
  installer_id?: number;
  runs: number;
  status: string;
  start_date?: string;
  end_date?: string;
  cost?: number;
  licensed_runs?: number;
};

export type EsiStructure = {
  name: string;
  owner_id: number;
  solar_system_id: number;
  type_id?: number;
};

export async function fetchCharacterAssets(characterId: number, token: string): Promise<EsiAsset[]> {
  return fetchAuthenticatedPages<EsiAsset>(`/characters/${characterId}/assets/`, token, quoteLargeEsiIds);
}

export async function fetchUniverseStructure(structureId: string, token: string): Promise<EsiStructure> {
  const res = await esiAuthFetch(`/universe/structures/${structureId}/`, token);
  if (!res.ok) {
    const body = await res.text();
    const err = new Error(`ESI structure ${structureId}: ${res.status} ${body.slice(0, 200)}`);
    (err as Error & { status: number }).status = res.status;
    throw err;
  }
  return parseEsiJson<EsiStructure>(await res.text(), quoteLargeEsiIds);
}

export async function fetchCharacterPlanets(characterId: number, token: string): Promise<EsiPlanet[]> {
  return esiAuthJson(`/characters/${characterId}/planets/`, token);
}

export async function fetchCharacterPlanetColony(
  characterId: number,
  planetId: number,
  token: string,
): Promise<EsiPlanetColony> {
  return esiAuthJson(`/characters/${characterId}/planets/${planetId}/`, token);
}

export async function fetchCharacterIndustryJobs(characterId: number, token: string): Promise<EsiIndustryJob[]> {
  return esiAuthJson(`/characters/${characterId}/industry/jobs/`, token);
}

export async function searchCharacterStations(
  characterId: number,
  token: string,
  search: string,
): Promise<number[]> {
  const body = await esiAuthJson<{ station?: number[] }>(`/characters/${characterId}/search/`, token, {
    search,
    categories: "station",
    strict: "false",
  });
  return (body.station ?? []).filter((id) => idFitsEsiInt32(id));
}

export async function fetchCorporationIndustryJobs(corporationId: number, token: string): Promise<EsiIndustryJob[]> {
  return fetchAuthenticatedPages<EsiIndustryJob>(`/corporations/${corporationId}/industry/jobs/`, token);
}

export type EsiBlueprint = {
  item_id: number | string;
  type_id: number;
  location_id: number | string;
  location_flag: string;
  quantity: number;
  runs: number;
  material_efficiency: number;
  time_efficiency: number;
};

export async function fetchCorporationBlueprints(corporationId: number, token: string): Promise<EsiBlueprint[]> {
  return fetchAuthenticatedPages<EsiBlueprint>(`/corporations/${corporationId}/blueprints/`, token, quoteLargeEsiIds);
}

export async function fetchCharacterBlueprints(characterId: number, token: string): Promise<EsiBlueprint[]> {
  return fetchAuthenticatedPages<EsiBlueprint>(`/characters/${characterId}/blueprints/`, token, quoteLargeEsiIds);
}

export async function fetchCorporationAssets(corporationId: number, token: string): Promise<EsiAsset[]> {
  return fetchAuthenticatedPages<EsiAsset>(`/corporations/${corporationId}/assets/`, token, quoteLargeEsiIds);
}

export type EsiCorpWallet = { division: number; balance: number };

export async function fetchCorporationWallets(corporationId: number, token: string): Promise<EsiCorpWallet[]> {
  return esiAuthJson(`/corporations/${corporationId}/wallets/`, token);
}

export type EsiCorpDivisionEntry = {
  division?: number;
  name?: string;
};

export type EsiCorpDivisions = {
  hangar?: EsiCorpDivisionEntry[];
  wallet?: EsiCorpDivisionEntry[];
};

/** Named corp wallet/hangar divisions from GET /corporations/{id}/divisions/ */
export function corpDivisionNameByNumber(
  entries: EsiCorpDivisionEntry[] | undefined,
): Map<number, string> {
  const map = new Map<number, string>();
  if (!Array.isArray(entries)) return map;
  for (const entry of entries) {
    const division = Number(entry.division);
    const name = typeof entry.name === "string" ? entry.name.trim() : "";
    if (Number.isFinite(division) && division >= 1 && name) map.set(division, name);
  }
  return map;
}

export async function fetchCorporationDivisions(corporationId: number, token: string): Promise<EsiCorpDivisions> {
  return esiAuthJson(`/corporations/${corporationId}/divisions/`, token);
}

export type EsiCorpMember = {
  character_id: number;
  join_date?: string;
  roles?: string[];
};

export async function fetchCorporationMembers(corporationId: number, token: string): Promise<EsiCorpMember[]> {
  return fetchAuthenticatedPages<EsiCorpMember>(`/corporations/${corporationId}/members/`, token, quoteLargeEsiIds);
}

export type EsiMemberTracking = {
  character_id: number;
  logon_date?: string;
  logoff_date?: string;
  location_id?: number;
  ship_type_id?: number;
};

export async function fetchCorporationMemberTracking(
  corporationId: number,
  token: string,
): Promise<EsiMemberTracking[]> {
  return esiAuthJson(`/corporations/${corporationId}/membertracking/`, token);
}

export type EsiCorpStructure = {
  structure_id: number | string;
  type_id: number;
  system_id: number;
  fuel_expires?: string;
  state?: string;
};

export async function fetchCorporationStructures(corporationId: number, token: string): Promise<EsiCorpStructure[]> {
  return fetchAuthenticatedPages<EsiCorpStructure>(`/corporations/${corporationId}/structures/`, token, quoteLargeEsiIds);
}

export type EsiCorpContact = {
  contact_id: number;
  standing: number;
  contact_type: string;
};

export async function fetchCorporationContacts(corporationId: number, token: string): Promise<EsiCorpContact[]> {
  return fetchAuthenticatedPages<EsiCorpContact>(`/corporations/${corporationId}/contacts/`, token);
}

export type EsiCorpPublic = {
  name: string;
  ticker: string;
  member_count: number;
  alliance_id?: number;
  ceo_id?: number;
};

export async function fetchCorporationPublic(corporationId: number): Promise<EsiCorpPublic> {
  const res = await esiFetch(`/corporations/${corporationId}/`);
  if (!res.ok) throw new Error(`ESI corporation ${corporationId}: ${res.status}`);
  return (await res.json()) as EsiCorpPublic;
}

export type EsiWar = {
  war_id: number;
  declared_by_id?: number;
  started?: string;
  finished?: string;
  open_for_allies?: boolean;
  aggressors?: { corporation_id?: number; alliance_id?: number }[];
  defenders?: { corporation_id?: number; alliance_id?: number }[];
};

async function fetchPublicPages<T>(
  path: string,
  query: Record<string, string | number> = {},
): Promise<T[]> {
  const first = await esiFetch(path, { ...query, page: 1 });
  if (first.status === 404) return [];
  if (!first.ok) throw new Error(`ESI ${path}: ${first.status}`);
  const pages = Math.max(1, Number(first.headers.get("x-pages") ?? 1));
  const rows = (await first.json()) as T[];
  for (let page = 2; page <= pages; page++) {
    const res = await esiFetch(path, { ...query, page });
    if (!res.ok) break;
    rows.push(...((await res.json()) as T[]));
  }
  return rows;
}

export type EsiMarketOrder = {
  duration: number;
  is_buy_order: boolean;
  issued: string;
  location_id: number;
  min_volume: number;
  order_id: number;
  price: number;
  range: string;
  system_id: number;
  type_id: number;
  volume_remain: number;
  volume_total: number;
};

export async function fetchMarketOrdersForType(regionId: number, typeId: number): Promise<EsiMarketOrder[]> {
  return fetchPublicPages<EsiMarketOrder>(`/markets/${regionId}/orders/`, {
    order_type: "all",
    type_id: typeId,
  });
}

export async function fetchMarketOrdersForRegion(regionId: number): Promise<EsiMarketOrder[]> {
  const rows = await fetchPublicPages<EsiMarketOrder>(`/markets/${regionId}/orders/`, {
    order_type: "all",
  });
  const byId = new Map<number, EsiMarketOrder>();
  for (const order of rows) {
    if (!Number.isFinite(order.order_id)) continue;
    byId.set(order.order_id, order);
  }
  return [...byId.values()];
}

export async function fetchSystemSecurity(systemId: number): Promise<number | null> {
  const res = await esiFetch(`/universe/systems/${systemId}/`);
  if (!res.ok) return null;
  const body = (await res.json()) as { security_status?: number };
  const sec = Number(body.security_status);
  return Number.isFinite(sec) ? sec : null;
}

export async function fetchCorporationWarsPublic(corporationId: number): Promise<EsiWar[]> {
  return fetchPublicPages<EsiWar>(`/corporations/${corporationId}/wars/`);
}