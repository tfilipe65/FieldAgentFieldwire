"use client";
import { useEffect } from "react";

/** Registers the service worker that makes the site installable as an app. Only on https (the server); the Windows desktop app and development are plain http and skip it. */
export function RegisterSW() {
  useEffect(() => {
    if (location.protocol === "https:" && "serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
  }, []);
  return null;
}
