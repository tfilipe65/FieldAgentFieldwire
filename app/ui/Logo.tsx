// The FieldAgentFieldwire mark: a plan pin with an F cut out of it, on a blueprint grid (branding/logo-icon.svg).
export function Logo({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 256 256" aria-hidden style={{ flex: "none", display: "block" }}>
      <defs>
        <linearGradient id="logo-bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#2b8cf0" /><stop offset="1" stopColor="#14509e" /></linearGradient>
        <clipPath id="logo-sq"><rect width="256" height="256" rx="58" /></clipPath>
      </defs>
      <rect width="256" height="256" rx="58" fill="url(#logo-bg)" />
      <g clipPath="url(#logo-sq)" stroke="#fff" strokeOpacity=".12" strokeWidth="2"><path d="M0 64H256M0 128H256M0 192H256M64 0V256M128 0V256M192 0V256" /></g>
      <ellipse cx="128" cy="218" rx="46" ry="9" fill="#0b2f5e" fillOpacity=".45" />
      <ellipse cx="128" cy="216" rx="30" ry="6" fill="none" stroke="#fff" strokeOpacity=".7" strokeWidth="3" />
      <path d="M128 34C88 34 58 63 58 101c0 49 70 111 70 111s70-62 70-111c0-38-30-67-70-67z" fill="#fff" />
      <path d="M107 76h45v14h-31v6h24v13h-24v19h-14z" fill="#1c63bd" />
    </svg>
  );
}
