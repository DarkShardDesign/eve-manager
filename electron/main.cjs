const { app, BrowserWindow, dialog, shell } = require("electron");
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");

const PORT = Number(process.env.PORT) || 3000;
const HOST = "127.0.0.1";

/** @type {import('node:child_process').ChildProcess | null} */
let child = null;
/** @type {fs.WriteStream | null} */
let logStream = null;

function packaged() {
  return app.isPackaged;
}

function dataDir() {
  return path.join(app.getPath("userData"), "data");
}

function logFile() {
  return path.join(app.getPath("userData"), "electron.log");
}

function log(message) {
  const line = `[${new Date().toISOString()}] ${message}\n`;
  try {
    if (!logStream) {
      fs.mkdirSync(app.getPath("userData"), { recursive: true });
      logStream = fs.createWriteStream(logFile(), { flags: "a" });
    }
    logStream.write(line);
  } catch {
    /* ignore */
  }
}

function waitForServer(timeoutMs = 60_000) {
  const started = Date.now();
  return new Promise((resolve, reject) => {
    const tryOnce = () => {
      const req = http.get(`http://${HOST}:${PORT}/`, (res) => {
        res.resume();
        resolve(undefined);
      });
      req.on("error", () => {
        if (child && child.exitCode != null) {
          reject(new Error(`Eve Manager server exited (code ${child.exitCode}). See ${logFile()}`));
          return;
        }
        if (Date.now() - started > timeoutMs) {
          reject(new Error(`Eve Manager did not start in time. See ${logFile()}`));
          return;
        }
        setTimeout(tryOnce, 400);
      });
    };
    tryOnce();
  });
}

function portBusy() {
  return new Promise((resolve) => {
    const req = http.get(`http://${HOST}:${PORT}/`, (res) => {
      res.resume();
      resolve(true);
    });
    req.on("error", () => resolve(false));
  });
}

async function startServer() {
  const env = {
    ...process.env,
    PORT: String(PORT),
    HOSTNAME: HOST,
    DATA_DIR: packaged() ? dataDir() : process.env.DATA_DIR || path.join(__dirname, "..", "data"),
    EVE_MANAGER_MODE: "local",
    NODE_ENV: packaged() ? "production" : process.env.NODE_ENV,
  };
  fs.mkdirSync(env.DATA_DIR, { recursive: true });

  if (!packaged()) {
    if (await portBusy()) return;
    const npm = process.platform === "win32" ? "npm.cmd" : "npm";
    child = spawn(npm, ["run", "dev"], {
      cwd: path.join(__dirname, ".."),
      env,
      stdio: "inherit",
      shell: true,
    });
    return;
  }

  if (await portBusy()) {
    throw new Error(
      `Port ${PORT} is already in use. Close the other Eve Manager or Next.js process and try again.`,
    );
  }

  const standalone = path.join(process.resourcesPath, "standalone");
  const serverJs = path.join(standalone, "server.js");
  const nextDir = path.join(standalone, "node_modules", "next");
  if (!fs.existsSync(serverJs)) {
    throw new Error(`Packaged server missing at ${serverJs}`);
  }
  if (!fs.existsSync(nextDir)) {
    throw new Error(`Packaged Next.js runtime missing at ${nextDir}`);
  }
  log(`starting ${serverJs}`);
  child = spawn(process.execPath, [serverJs], {
    cwd: standalone,
    env: { ...env, ELECTRON_RUN_AS_NODE: "1" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  child.stdout?.on("data", (chunk) => log(`[server] ${String(chunk).trimEnd()}`));
  child.stderr?.on("data", (chunk) => log(`[server:err] ${String(chunk).trimEnd()}`));
  child.on("exit", (code, signal) => log(`server exit code=${code} signal=${signal}`));
}

async function createWindow() {
  await startServer();
  await waitForServer();
  const win = new BrowserWindow({
    width: 1280,
    height: 860,
    backgroundColor: "#0c121c",
    show: true,
    webPreferences: { contextIsolation: true, sandbox: true },
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    void shell.openExternal(url);
    return { action: "deny" };
  });
  await win.loadURL(`http://${HOST}:${PORT}`);
}

function fail(err) {
  const message = err instanceof Error ? err.message : String(err);
  log(message);
  dialog.showErrorBox("Eve Manager failed to start", `${message}\n\nLog: ${logFile()}`);
  if (child && !child.killed) child.kill();
  app.quit();
}

const locked = app.requestSingleInstanceLock();
if (!locked) {
  app.quit();
} else {
  app.whenReady().then(() => createWindow().catch(fail));
  app.on("second-instance", () => {
    const win = BrowserWindow.getAllWindows()[0];
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
  });
}

app.on("window-all-closed", () => {
  if (child && !child.killed) child.kill();
  app.quit();
});