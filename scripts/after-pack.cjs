const { cpSync, existsSync, rmSync } = require("node:fs");
const { join } = require("node:path");

exports.default = async function afterPack(context) {
  const src = join(context.packager.projectDir, "build", "electron-standalone");
  if (!existsSync(join(src, "server.js"))) {
    throw new Error(`Missing ${src}/server.js. Run prepare-standalone first.`);
  }
  const resources =
    context.electronPlatformName === "darwin"
      ? join(context.appOutDir, `${context.packager.appInfo.productFilename}.app`, "Contents", "Resources")
      : join(context.appOutDir, "resources");
  const dest = join(resources, "standalone");
  rmSync(dest, { recursive: true, force: true });
  cpSync(src, dest, { recursive: true });
};