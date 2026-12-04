// The SiteAgent mark: an orange hard hat with a tick and a line, on charcoal (branding/logo-icon.png, also served as /logo.png).
export function Logo({ size = 28 }: { size?: number }) {
  // eslint-disable-next-line @next/next/no-img-element
  return <img src="/logo.png" width={size} height={size} alt="" aria-hidden style={{ flex: "none", display: "block" }} />;
}
