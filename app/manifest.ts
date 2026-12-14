import type { MetadataRoute } from "next";
import { BRAND } from "@/lib/brand";

// Lets a browser (Edge, Chrome, Safari on iPhone/iPad, Android) install the site as an app: its own window and icon,
// no address bar. Served at /manifest.webmanifest (open to everyone, see proxy.ts).
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: BRAND.name,
    short_name: BRAND.short,
    description: BRAND.tagline,
    id: "/",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#14263a",
    theme_color: "#14263a",
    icons: [
      { src: "/pwa-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/pwa-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
    ],
  };
}
