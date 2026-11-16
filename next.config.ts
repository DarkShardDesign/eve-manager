import type { NextConfig } from "next";

const extraOrigins = (process.env.ALLOWED_DEV_ORIGINS ?? "")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);

const nextConfig: NextConfig = {
  output: "standalone",
  allowedDevOrigins: ["127.0.0.1", ...extraOrigins],
  outputFileTracingExcludes: {
    "*": ["./data/**/*", "./dist/**/*", "./build/**/*"],
  },
  outputFileTracingIncludes: {
    "*": ["./node_modules/next/dist/compiled/next-server/*.runtime.prod.js"],
  },
};

export default nextConfig;