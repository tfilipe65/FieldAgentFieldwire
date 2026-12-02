import path from "path";
import type { NextConfig } from "next";
import pkg from "./package.json";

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
  experimental: { serverActions: { bodySizeLimit: "50mb" } },
  // A stray package-lock.json higher up the folder tree would otherwise be taken as the workspace root.
  turbopack: { root: path.join(__dirname) },
};

export default nextConfig;
