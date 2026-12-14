import { readFileSync } from "fs";
import path from "path";
import type { NextConfig } from "next";

// Read, not imported: Node refuses a bare JSON import in a config file it loads itself (the server build does).
const root = process.cwd();
const pkg = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8")) as { version: string };

const nextConfig: NextConfig = {
  env: { NEXT_PUBLIC_APP_VERSION: pkg.version },
  // The embedded database loads its WebAssembly files from node_modules at run time.
  serverExternalPackages: ["@electric-sql/pglite"],
  // The desktop installer ships a self-contained server (BUILD_STANDALONE=1, set by scripts/prepare-desktop.mjs).
  output: process.env.BUILD_STANDALONE === "1" ? "standalone" : undefined,
  // Keep the installer's own build output, the Rust target folder and the docs out of the server bundle.
  outputFileTracingExcludes: {
    "/*": ["./desktop-bundle/**", "./src-tauri/**", "./docs/**", "./db/**", "./.claude/**", "./scripts/**"],
  },
  // proxy.ts makes Next buffer each request body, by default only the first 10 MB: a bigger upload then fails with
  // "Unexpected end of form". Both limits must cover the largest upload (SITEAGENT_MAX_UPLOAD_MB / MAX_PLAN_MB, up to 50).
  experimental: { serverActions: { bodySizeLimit: "50mb" }, proxyClientMaxBodySize: "50mb" },
  // A stray package-lock.json higher up the folder tree would otherwise be taken as the workspace root.
  turbopack: { root },
};

export default nextConfig;
