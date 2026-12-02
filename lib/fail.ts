import "server-only";
import { redirect } from "next/navigation";

/** Send the user back to `path` with a readable error message. */
export function fail(path: string, message: string): never {
  redirect(`${path}${path.includes("?") ? "&" : "?"}error=${encodeURIComponent(message)}`);
}
