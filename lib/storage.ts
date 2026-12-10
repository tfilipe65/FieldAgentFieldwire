import "server-only";
import fs from "fs";
import path from "path";
import crypto from "crypto";
import { Readable } from "stream";
import type { ContainerClient } from "@azure/storage-blob";
import { filesDir } from "./data-dir";
import { fail } from "./fail";
import type { TFn } from "./i18n/core";

/**
 * Where uploaded files (plans, photos, documents) are kept. The database only holds each file's stored name
 * (a UUID plus the extension); this module turns that name into bytes.
 *
 *   STORAGE_BACKEND=local        (default) the files/ folder in the data folder: the Windows desktop app and development
 *   STORAGE_BACKEND=azure-blob   a PRIVATE Azure Blob container; the server streams files to signed-in users
 *
 * Azure settings (environment only, never in code):
 *   AZURE_STORAGE_CONNECTION_STRING   connection string, or a SAS/key limited to the container
 *   AZURE_STORAGE_CONTAINER           container name (default "siteagent-files"); it must already exist
 *
 * There is no fallback: with azure-blob chosen, a missing setting or an unreachable Azure is an error, and nothing is
 * ever written to the server's disk instead.
 */

export class StorageError extends Error {}

const num = (v: string | undefined, dflt: number, lo: number, hi: number) => {
  const n = Number(v);
  return Number.isFinite(n) && n >= lo ? Math.min(n, hi) : dflt;
};
/** Per-file upload limit in MB (SITEAGENT_MAX_UPLOAD_MB, default 25; one request, all files together, stays under the 50 MB server-action limit). */
export const maxUploadMb = () => Math.floor(num(process.env.SITEAGENT_MAX_UPLOAD_MB, 25, 1, 50));
export const maxUploadBytes = () => maxUploadMb() * 1024 * 1024;
/** Per-file limit for plan sheets in MB (SITEAGENT_MAX_PLAN_MB, default 40). */
export const maxPlanMb = () => Math.floor(num(process.env.SITEAGENT_MAX_PLAN_MB, 40, 1, 50));

type Backend = "local" | "azure-blob";
export function storageBackend(): Backend {
  const b = (process.env.STORAGE_BACKEND || "local").trim().toLowerCase();
  if (b === "local" || b === "azure-blob") return b;
  throw new StorageError(`STORAGE_BACKEND must be "local" or "azure-blob" (got "${b}")`);
}

let containerPromise: Promise<ContainerClient> | null = null;
function container(): Promise<ContainerClient> {
  containerPromise ??= (async () => {
    const conn = process.env.AZURE_STORAGE_CONNECTION_STRING;
    if (!conn) throw new StorageError("AZURE_STORAGE_CONNECTION_STRING is not set");
    const { BlobServiceClient } = await import("@azure/storage-blob");
    // fail within a few seconds when Azure cannot be reached (the default retries for ~15 s)
    const retryOptions = { maxTries: 3, retryDelayInMs: 500, maxRetryDelayInMs: 3000, tryTimeoutInMs: 120000 };
    return BlobServiceClient.fromConnectionString(conn, { retryOptions }).getContainerClient(process.env.AZURE_STORAGE_CONTAINER || "siteagent-files");
  })();
  // a failed set-up must not be remembered: the next call tries again
  containerPromise.catch(() => { containerPromise = null; });
  return containerPromise;
}

const isNotFound = (e: unknown) => {
  const x = e as { statusCode?: number; code?: string } | null;
  return x?.statusCode === 404 || x?.code === "BlobNotFound" || x?.code === "ENOENT";
};

/** Saves one file under `stored`. Throws StorageError when it could not be saved. */
export async function putFile(stored: string, data: Buffer, mime: string, originalName: string): Promise<void> {
  try {
    if (storageBackend() === "local") {
      fs.mkdirSync(filesDir(), { recursive: true });
      fs.writeFileSync(path.join(filesDir(), stored), data);
      return;
    }
    const blob = (await container()).getBlockBlobClient(stored);
    await blob.uploadData(data, {
      blobHTTPHeaders: { blobContentType: mime || "application/octet-stream" },
      metadata: { originalname: encodeURIComponent(originalName).slice(0, 500) },
    });
  } catch (e) {
    if (e instanceof StorageError) throw e;
    throw new StorageError(`Saving ${stored} failed: ${(e as Error).message}`);
  }
}

/** The file as a web stream (for a Response), or null when it does not exist. Throws StorageError when storage is unreachable. */
export async function getFileStream(stored: string): Promise<{ body: ReadableStream<Uint8Array>; size: number | null } | null> {
  try {
    if (storageBackend() === "local") {
      const p = path.join(filesDir(), stored);
      if (!fs.existsSync(p)) return null;
      return { body: Readable.toWeb(fs.createReadStream(p)) as ReadableStream<Uint8Array>, size: fs.statSync(p).size };
    }
    const res = await (await container()).getBlobClient(stored).download();
    if (!res.readableStreamBody) return null;
    return { body: Readable.toWeb(res.readableStreamBody as Readable) as ReadableStream<Uint8Array>, size: res.contentLength ?? null };
  } catch (e) {
    if (isNotFound(e)) return null;
    if (e instanceof StorageError) throw e;
    throw new StorageError(`Reading ${stored} failed: ${(e as Error).message}`);
  }
}

/** The whole file in memory (project backups and the migration check), or null when it does not exist. */
export async function getFileBuffer(stored: string): Promise<Buffer | null> {
  try {
    if (storageBackend() === "local") {
      const p = path.join(filesDir(), stored);
      return fs.existsSync(p) ? fs.readFileSync(p) : null;
    }
    return await (await container()).getBlobClient(stored).downloadToBuffer();
  } catch (e) {
    if (isNotFound(e)) return null;
    if (e instanceof StorageError) throw e;
    throw new StorageError(`Reading ${stored} failed: ${(e as Error).message}`);
  }
}

/** Removes a file. Never throws: a file that could not be removed is logged and left behind (the database row is already gone). */
export async function removeFile(stored: string): Promise<void> {
  try {
    if (storageBackend() === "local") {
      try { fs.unlinkSync(path.join(filesDir(), stored)); } catch {}
      return;
    }
    await (await container()).getBlobClient(stored).deleteIfExists();
  } catch (e) {
    console.error(`Could not remove stored file ${stored}: ${(e as Error).message}`);
  }
}

export async function removeFiles(stored: string[]): Promise<void> {
  for (const s of stored) await removeFile(s);
}

/**
 * Stores an uploaded browser File under a new unique name and returns that name. On failure it sends the person back to
 * `back` with a clear message (and writes nothing anywhere else).
 */
export async function storeUpload(f: File, back: string, t: TFn): Promise<string> {
  const ext = path.extname(f.name).toLowerCase().replace(/[^.a-z0-9]/g, "").slice(0, 10);
  const stored = crypto.randomUUID() + ext;
  try {
    await putFile(stored, Buffer.from(await f.arrayBuffer()), f.type, f.name);
  } catch (e) {
    console.error((e as Error).message);
    fail(back, t("{name} could not be saved to file storage. Nothing was uploaded: try again, or tell the administrator.", { name: f.name }));
  }
  return stored;
}
