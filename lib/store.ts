import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { dataDir } from "./config";
import { LOCAL_USER_ID } from "./user-context";

let db: DatabaseSync | null = null;

export function getDb(): DatabaseSync {
  if (db) return db;
  const dir = dataDir();
  mkdirSync(dir, { recursive: true });
  const conn = new DatabaseSync(join(dir, "eve_manager.sqlite"));
  conn.exec("PRAGMA journal_mode = WAL");
  conn.exec("PRAGMA busy_timeout = 5000");
  conn.exec("PRAGMA foreign_keys = ON");
  migrate(conn);
  db = conn;
  return db;
}

function migrate(database: DatabaseSync) {
  database.exec(`
    CREATE TABLE IF NOT EXISTS type_names (
      type_id INTEGER PRIMARY KEY,
      name TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS eve_accounts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_eve_accounts_user ON eve_accounts(user_id);
    CREATE TABLE IF NOT EXISTS eve_corporations (
      corporation_id INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      ticker TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS eve_characters (
      user_id INTEGER NOT NULL,
      character_id INTEGER NOT NULL,
      eve_account_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      corporation_id INTEGER,
      refresh_token TEXT NOT NULL,
      access_token TEXT,
      access_expires_at TEXT,
      owner_hash TEXT,
      scopes TEXT NOT NULL,
      last_sync_at TEXT,
      wallet_isk REAL,
      total_sp INTEGER,
      unallocated_sp INTEGER,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (user_id, character_id)
    );
    CREATE TABLE IF NOT EXISTS eve_state (
      user_id INTEGER PRIMARY KEY,
      active_character_id INTEGER
    );
    CREATE TABLE IF NOT EXISTS esi_skills (
      user_id INTEGER NOT NULL,
      character_id INTEGER NOT NULL,
      skill_type_id INTEGER NOT NULL,
      trained_skill_level INTEGER NOT NULL,
      skillpoints_in_skill INTEGER NOT NULL,
      active_skill_level INTEGER NOT NULL,
      PRIMARY KEY (user_id, character_id, skill_type_id)
    );
    CREATE TABLE IF NOT EXISTS esi_skill_queue (
      user_id INTEGER NOT NULL,
      character_id INTEGER NOT NULL,
      queue_position INTEGER NOT NULL,
      skill_type_id INTEGER NOT NULL,
      finished_level INTEGER NOT NULL,
      start_date TEXT,
      finish_date TEXT,
      PRIMARY KEY (user_id, character_id, queue_position)
    );
    CREATE TABLE IF NOT EXISTS type_meta (
      type_id INTEGER PRIMARY KEY,
      name TEXT NOT NULL DEFAULT '',
      group_id INTEGER NOT NULL DEFAULT 0,
      group_name TEXT NOT NULL DEFAULT 'Other',
      category_id INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS esi_assets (
      user_id INTEGER NOT NULL,
      item_id TEXT NOT NULL,
      owner_kind TEXT NOT NULL,
      owner_id INTEGER NOT NULL,
      type_id INTEGER NOT NULL,
      quantity INTEGER NOT NULL,
      location_id TEXT NOT NULL,
      location_type TEXT NOT NULL DEFAULT '',
      location_flag TEXT NOT NULL DEFAULT '',
      is_singleton INTEGER NOT NULL DEFAULT 0,
      is_blueprint_copy INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (user_id, item_id)
    );
    CREATE INDEX IF NOT EXISTS idx_esi_assets_owner ON esi_assets(user_id, owner_kind, owner_id);
    CREATE TABLE IF NOT EXISTS esi_place_names (
      place_id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      kind TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS esi_pi_colonies (
      user_id INTEGER NOT NULL,
      character_id INTEGER NOT NULL,
      planet_id INTEGER NOT NULL,
      planet_name TEXT NOT NULL DEFAULT '',
      planet_type TEXT NOT NULL DEFAULT '',
      solar_system_id INTEGER,
      system_name TEXT NOT NULL DEFAULT '',
      upgrade_level INTEGER NOT NULL DEFAULT 0,
      last_update TEXT,
      num_pins INTEGER NOT NULL DEFAULT 0,
      extractor_count INTEGER NOT NULL DEFAULT 0,
      extractor_expires_at TEXT,
      factory_count INTEGER NOT NULL DEFAULT 0,
      layout_synced_at TEXT,
      PRIMARY KEY (user_id, character_id, planet_id)
    );
    CREATE TABLE IF NOT EXISTS esi_pi_pins (
      user_id INTEGER NOT NULL,
      character_id INTEGER NOT NULL,
      planet_id INTEGER NOT NULL,
      pin_id TEXT NOT NULL,
      type_id INTEGER NOT NULL,
      PRIMARY KEY (user_id, character_id, planet_id, pin_id)
    );
    CREATE TABLE IF NOT EXISTS esi_pi_pin_items (
      user_id INTEGER NOT NULL,
      character_id INTEGER NOT NULL,
      planet_id INTEGER NOT NULL,
      pin_id TEXT NOT NULL,
      type_id INTEGER NOT NULL,
      quantity INTEGER NOT NULL,
      PRIMARY KEY (user_id, character_id, planet_id, pin_id, type_id)
    );
    CREATE TABLE IF NOT EXISTS esi_industry_jobs (
      user_id INTEGER NOT NULL,
      job_id INTEGER NOT NULL,
      owner_kind TEXT NOT NULL,
      owner_id INTEGER NOT NULL,
      installer_id INTEGER,
      blueprint_type_id INTEGER,
      product_type_id INTEGER,
      activity_id INTEGER NOT NULL DEFAULT 1,
      facility_id INTEGER,
      station_id INTEGER,
      runs INTEGER NOT NULL DEFAULT 1,
      status TEXT NOT NULL DEFAULT '',
      start_date TEXT,
      end_date TEXT,
      cost REAL,
      PRIMARY KEY (user_id, job_id)
    );
    CREATE INDEX IF NOT EXISTS idx_esi_industry_jobs_owner ON esi_industry_jobs(user_id, owner_kind, owner_id);
    CREATE TABLE IF NOT EXISTS eve_corp_state (
      user_id INTEGER PRIMARY KEY,
      active_corporation_id INTEGER
    );
    CREATE TABLE IF NOT EXISTS esi_corp_wallets (
      user_id INTEGER NOT NULL,
      corporation_id INTEGER NOT NULL,
      division INTEGER NOT NULL,
      balance REAL NOT NULL,
      PRIMARY KEY (user_id, corporation_id, division)
    );
    CREATE TABLE IF NOT EXISTS esi_corp_blueprints (
      user_id INTEGER NOT NULL,
      corporation_id INTEGER NOT NULL,
      item_id TEXT NOT NULL,
      type_id INTEGER NOT NULL,
      location_id TEXT NOT NULL,
      location_flag TEXT NOT NULL DEFAULT '',
      quantity INTEGER NOT NULL,
      runs INTEGER NOT NULL,
      material_efficiency INTEGER NOT NULL DEFAULT 0,
      time_efficiency INTEGER NOT NULL DEFAULT 0,
      is_copy INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (user_id, item_id)
    );
    CREATE TABLE IF NOT EXISTS esi_char_blueprints (
      user_id INTEGER NOT NULL,
      character_id INTEGER NOT NULL,
      item_id TEXT NOT NULL,
      type_id INTEGER NOT NULL,
      location_id TEXT NOT NULL,
      location_flag TEXT NOT NULL DEFAULT '',
      quantity INTEGER NOT NULL,
      runs INTEGER NOT NULL,
      material_efficiency INTEGER NOT NULL DEFAULT 0,
      time_efficiency INTEGER NOT NULL DEFAULT 0,
      is_copy INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (user_id, item_id)
    );
    CREATE INDEX IF NOT EXISTS idx_esi_char_blueprints_char ON esi_char_blueprints(user_id, character_id);
    CREATE TABLE IF NOT EXISTS esi_corp_members (
      user_id INTEGER NOT NULL,
      corporation_id INTEGER NOT NULL,
      character_id INTEGER NOT NULL,
      character_name TEXT NOT NULL DEFAULT '',
      join_date TEXT,
      logon_date TEXT,
      logoff_date TEXT,
      location_id TEXT,
      ship_type_id INTEGER,
      ship_name TEXT NOT NULL DEFAULT '',
      PRIMARY KEY (user_id, corporation_id, character_id)
    );
    CREATE TABLE IF NOT EXISTS esi_corp_structures (
      user_id INTEGER NOT NULL,
      corporation_id INTEGER NOT NULL,
      structure_id TEXT NOT NULL,
      type_id INTEGER,
      system_id INTEGER,
      name TEXT NOT NULL DEFAULT '',
      fuel_expires TEXT,
      state TEXT NOT NULL DEFAULT '',
      PRIMARY KEY (user_id, corporation_id, structure_id)
    );
    CREATE TABLE IF NOT EXISTS esi_corp_contacts (
      user_id INTEGER NOT NULL,
      corporation_id INTEGER NOT NULL,
      contact_id INTEGER NOT NULL,
      contact_name TEXT NOT NULL DEFAULT '',
      contact_type TEXT NOT NULL DEFAULT '',
      standing REAL NOT NULL,
      PRIMARY KEY (user_id, corporation_id, contact_id)
    );
    CREATE TABLE IF NOT EXISTS esi_corp_wars (
      user_id INTEGER NOT NULL,
      corporation_id INTEGER NOT NULL,
      war_id INTEGER NOT NULL,
      declared_by INTEGER,
      started TEXT,
      ended TEXT,
      open_against_self INTEGER NOT NULL DEFAULT 0,
      aggressors_json TEXT NOT NULL DEFAULT '[]',
      defenders_json TEXT NOT NULL DEFAULT '[]',
      PRIMARY KEY (user_id, corporation_id, war_id)
    );
  `);
  ensureColumn(database, "eve_corporations", "member_count", "INTEGER");
  ensureColumn(database, "eve_corporations", "alliance_id", "INTEGER");
  ensureColumn(database, "eve_corporations", "alliance_name", "TEXT NOT NULL DEFAULT ''");
  ensureColumn(database, "eve_corporations", "last_sync_at", "TEXT");
  ensureColumn(database, "eve_characters", "corp_roles_json", "TEXT");
  ensureColumn(database, "eve_characters", "corp_title", "TEXT");
  ensureColumn(database, "eve_accounts", "sort_order", "INTEGER");
  database.exec(`
    CREATE TABLE IF NOT EXISTS trade_settings (
      user_id INTEGER PRIMARY KEY,
      settings_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS esi_regions (
      region_id INTEGER PRIMARY KEY,
      name TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS esi_systems (
      system_id INTEGER PRIMARY KEY,
      security REAL NOT NULL
    );
    CREATE TABLE IF NOT EXISTS trade_market_orders (
      user_id INTEGER NOT NULL,
      order_id INTEGER NOT NULL,
      region_id INTEGER NOT NULL,
      type_id INTEGER NOT NULL,
      system_id INTEGER NOT NULL,
      location_id INTEGER NOT NULL,
      is_buy_order INTEGER NOT NULL,
      price REAL NOT NULL,
      volume_remain INTEGER NOT NULL,
      issued TEXT NOT NULL,
      PRIMARY KEY (user_id, order_id)
    );
    CREATE INDEX IF NOT EXISTS idx_trade_orders_user_type ON trade_market_orders(user_id, type_id);
    CREATE INDEX IF NOT EXISTS idx_trade_orders_user_region ON trade_market_orders(user_id, region_id);
    CREATE TABLE IF NOT EXISTS trade_market_sync (
      user_id INTEGER PRIMARY KEY,
      last_sync_at TEXT NOT NULL,
      region_ids_json TEXT NOT NULL,
      orders_count INTEGER NOT NULL,
      hub_only INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS trade_market_history (
      region_id INTEGER NOT NULL,
      type_id INTEGER NOT NULL,
      day TEXT NOT NULL,
      volume INTEGER NOT NULL,
      order_count INTEGER NOT NULL,
      average REAL NOT NULL DEFAULT 0,
      PRIMARY KEY (region_id, type_id, day)
    );
    CREATE INDEX IF NOT EXISTS idx_trade_history_type ON trade_market_history(type_id, region_id);
    CREATE TABLE IF NOT EXISTS trade_market_history_fetched (
      region_id INTEGER NOT NULL,
      type_id INTEGER NOT NULL,
      fetched_at TEXT NOT NULL,
      PRIMARY KEY (region_id, type_id)
    );
    CREATE TABLE IF NOT EXISTS industry_suggestions_saved (
      user_id INTEGER NOT NULL,
      character_id INTEGER NOT NULL,
      buy_hub_station_id INTEGER,
      sell_hub_station_id INTEGER,
      include_bpc INTEGER NOT NULL,
      min_sold_volume_30d INTEGER NOT NULL,
      limit_rows INTEGER NOT NULL,
      trade_sync_at TEXT,
      ranked_at TEXT NOT NULL,
      scanned INTEGER NOT NULL,
      skipped INTEGER NOT NULL,
      suggestions_json TEXT NOT NULL,
      PRIMARY KEY (user_id, character_id)
    );
    CREATE TABLE IF NOT EXISTS industry_market_prep_anchor (
      user_id INTEGER NOT NULL,
      buy_hub_station_id INTEGER,
      sell_hub_station_id INTEGER,
      trade_sync_at TEXT,
      ranked_at TEXT NOT NULL,
      PRIMARY KEY (user_id, buy_hub_station_id, sell_hub_station_id)
    );
    CREATE TABLE IF NOT EXISTS industry_market_snapshot (
      user_id INTEGER NOT NULL,
      buy_hub_station_id INTEGER,
      sell_hub_station_id INTEGER,
      trade_sync_at TEXT NOT NULL,
      built_at TEXT NOT NULL,
      buy_quotes_json TEXT NOT NULL,
      sell_quotes_json TEXT NOT NULL,
      liquidity_json TEXT NOT NULL,
      blueprint_ids_json TEXT NOT NULL,
      PRIMARY KEY (user_id, buy_hub_station_id, sell_hub_station_id)
    );
    CREATE TABLE IF NOT EXISTS industry_blueprint_everef (
      blueprint_type_id INTEGER PRIMARY KEY,
      json TEXT NOT NULL,
      fetched_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS trade_route_jumps (
      from_system_id INTEGER NOT NULL,
      to_system_id INTEGER NOT NULL,
      route_key TEXT NOT NULL,
      jumps INTEGER NOT NULL,
      PRIMARY KEY (from_system_id, to_system_id, route_key)
    );
    CREATE TABLE IF NOT EXISTS esi_blueprint_products (
      blueprint_type_id INTEGER PRIMARY KEY,
      product_type_id INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS market_adjusted_prices (
      type_id INTEGER PRIMARY KEY,
      adjusted_price REAL NOT NULL
    );
    CREATE TABLE IF NOT EXISTS market_adjusted_prices_meta (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      fetched_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS esi_industry_system_indices (
      system_id INTEGER PRIMARY KEY,
      manufacturing_index REAL NOT NULL,
      fetched_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS esi_station_systems (
      station_id INTEGER PRIMARY KEY,
      system_id INTEGER NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS esi_corp_hangar_divisions (
      user_id INTEGER NOT NULL,
      corporation_id INTEGER NOT NULL,
      division INTEGER NOT NULL,
      name TEXT NOT NULL,
      PRIMARY KEY (user_id, corporation_id, division)
    );
  `);
  ensureColumn(database, "type_meta", "volume_m3", "REAL NOT NULL DEFAULT 0");
  ensureColumn(database, "type_meta", "capacity_m3", "REAL NOT NULL DEFAULT 0");
  ensureColumn(database, "esi_corp_wallets", "division_label", "TEXT NOT NULL DEFAULT ''");
  database
    .prepare("INSERT OR IGNORE INTO eve_state (user_id, active_character_id) VALUES (?, NULL)")
    .run(LOCAL_USER_ID);
  database
    .prepare("INSERT OR IGNORE INTO eve_corp_state (user_id, active_corporation_id) VALUES (?, NULL)")
    .run(LOCAL_USER_ID);
}

function ensureColumn(database: DatabaseSync, table: string, column: string, definition: string) {
  const info = database.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
  if (!info.some((c) => c.name === column)) {
    database.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

export function upsertTypeNames(rows: { typeId: number; name: string }[]): void {
  if (!rows.length) return;
  const ins = getDb().prepare(
    "INSERT INTO type_names (type_id, name) VALUES (?, ?) ON CONFLICT(type_id) DO UPDATE SET name = excluded.name",
  );
  for (const row of rows) ins.run(row.typeId, row.name);
}

export function typeName(typeId: number): string {
  const row = getDb().prepare("SELECT name FROM type_names WHERE type_id = ?").get(typeId) as
    | { name: string }
    | undefined;
  if (row?.name) return row.name;
  const meta = getDb().prepare("SELECT name FROM type_meta WHERE type_id = ?").get(typeId) as
    | { name: string }
    | undefined;
  if (meta?.name) return meta.name;
  return `Type ${typeId}`;
}