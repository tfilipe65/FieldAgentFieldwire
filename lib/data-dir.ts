import "server-only";
import os from "os";
import path from "path";
import { BRAND } from "./brand";

/**
 * Where this PC keeps the database and uploaded files: %LOCALAPPDATA%\<app folder> (override with SITEAGENT_DATA_DIR).
 * Kept outside the project folder on purpose: the database files change constantly and the dev server would
 * otherwise see that as source changes and reload the page in a loop. Development uses its own "-dev" folder.
 */
export function dataDir() {
  if (process.env.SITEAGENT_DATA_DIR) return process.env.SITEAGENT_DATA_DIR;
  const root = process.env.LOCALAPPDATA || path.join(os.homedir(), ".local", "share");
  return path.join(root, BRAND.dataFolder + (process.env.NODE_ENV === "production" ? "" : "-dev"));
}
export const dbDir = () => path.join(dataDir(), "db");
export const filesDir = () => path.join(dataDir(), "files");
export const resourcesDir = () => process.env.SITEAGENT_RESOURCES_DIR || process.cwd();
