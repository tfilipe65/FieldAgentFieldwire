// Everything that carries the product name lives here, so renaming the app later is a one-file change
// (plus the installer name in src-tauri/tauri.conf.json). `short` is shown where space is tight.
// `dataFolder` and `cookie` keep their first names on purpose: changing them would hide existing data and sign everyone out.
export const BRAND = {
  name: "SiteAgent",
  short: "SiteAgent",
  tagline: "Plans, tasks and forms for the field",
  cookie: "faf_session",
  dataFolder: "net.algarvebuilders.siteagent",
};
