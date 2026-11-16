const { cpSync, existsSync, mkdirSync, readdirSync, rmSync, statSync } = require("node:fs");
const { join } = require("node:path");

const root = join(__dirname, "..");
const src = join(root, ".next", "standalone");
const dest = join(root, "build", "electron-standalone");
const JUNK = new Set(["data", "dist", "build", "cache"]);

if (!existsSync(join(src, "server.js"))) {
  throw new Error("Run `npm run build` first. Missing .next/standalone/server.js");
}

mkdirSync(join(src, ".next"), { recursive: true });
cpSync(join(root, "public"), join(src, "public"), { recursive: true });
cpSync(join(root, ".next", "static"), join(src, ".next", "static"), { recursive: true });

const envLocal = join(root, ".env.local");
if (existsSync(envLocal)) {
  cpSync(envLocal, join(src, ".env.local"));
}

copyNextServerRuntimes(src);
stripPackJunk(src);
rmSync(dest, { recursive: true, force: true });
mkdirSync(join(root, "build"), { recursive: true });
cpSync(src, dest, { recursive: true });
stripPackJunk(dest);
copyNextServerRuntimes(dest);

if (!existsSync(join(dest, "node_modules", "next"))) {
  throw new Error("Standalone Next.js runtime missing.");
}

function copyNextServerRuntimes(standaloneRoot) {
  const from = join(root, "node_modules", "next", "dist", "compiled", "next-server");
  const to = join(standaloneRoot, "node_modules", "next", "dist", "compiled", "next-server");
  if (!existsSync(from)) throw new Error(`Missing ${from}`);
  mkdirSync(to, { recursive: true });
  for (const name of readdirSync(from)) {
    if (!name.endsWith(".runtime.prod.js")) continue;
    cpSync(join(from, name), join(to, name));
  }
}

function stripPackJunk(dir) {
  for (const name of JUNK) {
    rmSync(join(dir, name), { recursive: true, force: true });
  }
  removeSqlite(dir);
}

function removeSqlite(dir) {
  if (!existsSync(dir)) return;
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    let st;
    try {
      st = statSync(p);
    } catch {
      continue;
    }
    if (st.isDirectory()) {
      if (name === "node_modules" || name === ".next") continue;
      removeSqlite(p);
      continue;
    }
    if (/\.sqlite/i.test(name)) rmSync(p, { force: true });
  }
}