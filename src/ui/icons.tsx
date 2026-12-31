import type { SVGProps } from "react";

type P = SVGProps<SVGSVGElement>;

const line = (d: string, extra?: React.ReactNode) =>
  function LineIcon(p: P) {
    return (
      <svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" aria-hidden {...p}>
        {d && <path d={d} />}
        {extra}
      </svg>
    );
  };

/** A token going into a box. Same drawing as public/icons/icon.svg. */
export function Logo({ size = 28 }: { size?: number }) {
  return (
    <svg className="logo" width={size} height={size} viewBox="0 0 32 32" aria-hidden>
      <rect width="32" height="32" rx="8.5" className="logo-bg" />
      <circle cx="16" cy="12.6" r="5.4" className="logo-token" />
      <path d="M7.500 15.2h17v6.6a3 3 0 0 1-3 3h-11a3 3 0 0 1-3-3Z" className="logo-box" />
    </svg>
  );
}

export const Icon = {
  Lock: line("M8 11V7.5a4 4 0 0 1 8 0V11", <rect x="4.5" y="11" width="15" height="9.5" rx="2.5" />),
  /** Fingerprint, from Lucide (ISC). */
  Passkey: line("M12 10a2 2 0 0 0-2 2c0 1.02-.1 2.51-.26 4M14 13.12c0 2.38 0 6.38-1 8.88M17.29 21.02c.12-.6.43-2.3.5-3.02M2 12a10 10 0 0 1 18-6M2 16h.01M21.8 16c.2-2 .131-5.354 0-6M5 19.5C5.5 18 6 15 6 12a6 6 0 0 1 .34-2M8.65 22c.21-.66.45-1.32.57-2M9 6.8a6 6 0 0 1 9 5.2v2"),
  Key: line("m11 12 8.5-8.5M16.5 6.5l3 3M14 9l2 2", <circle cx="8" cy="15.5" r="4.2" />),
  Keys: line("M4 7h16M4 12h16M4 17h10"),
  Star: line("m12 4 2.4 5 5.4.7-4 3.8 1 5.4-4.8-2.6-4.8 2.6 1-5.4-4-3.8 5.4-.7L12 4Z"),
  Health: line("M3 12.5h4l2.2-5.5 4 10 2.1-4.5H21"),
  Archive: line("M5 8.5v9.7c0 .7.6 1.3 1.3 1.3h11.4c.7 0 1.3-.6 1.3-1.3V8.5M10 12.5h4", <rect x="3.5" y="4.5" width="17" height="4" rx="1.2" />),
  Settings: line("M4 7.5h9M18 7.5h2M4 16.5h2M11 16.5h9", <><circle cx="15.5" cy="7.5" r="2.5" /><circle cx="8.5" cy="16.5" r="2.5" /></>),
  Plus: line("M12 5v14M5 12h14"),
  Search: line("m20 20-3.8-3.8", <circle cx="11" cy="11" r="6.8" />),
  Copy: line("M5.5 15H5a1.5 1.5 0 0 1-1.5-1.5V5A1.5 1.5 0 0 1 5 3.5h8.5A1.5 1.5 0 0 1 15 5v.5", <rect x="9" y="9" width="11.5" height="11.5" rx="2.2" />),
  Eye: line("M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z", <circle cx="12" cy="12" r="2.8" />),
  EyeOff: line("M10 5.7c.6-.1 1.3-.2 2-.2 6 0 9.5 6.5 9.5 6.5a17 17 0 0 1-2.3 3M6.4 7.1A16.6 16.6 0 0 0 2.5 12S6 18.5 12 18.5c1.9 0 3.5-.6 4.9-1.5M4 4l16 16M10 10a2.8 2.8 0 0 0 4 4"),
  External: line("M14 4.5h5.5V10M19.5 4.5 11 13M17.5 14v4a1.5 1.5 0 0 1-1.5 1.5H6A1.5 1.5 0 0 1 4.5 18V8A1.5 1.5 0 0 1 6 6.5h4"),
  Trash: line("M4.5 7h15M10 11v5.5M14 11v5.5M6.5 7l.8 11.2c.1.7.7 1.3 1.4 1.3h6.6c.7 0 1.3-.6 1.4-1.3L17.5 7M9.5 7V4.5h5V7"),
  Edit: line("M4.5 19.5h3.7L19 8.7 15.3 5 4.5 15.8v3.7ZM13 7.3l3.7 3.7"),
  Back: line("m14.5 18-6-6 6-6"),
  Next: line("m9.5 6 6 6-6 6"),
  Down: line("m6 9.5 6 6 6-6"),
  Close: line("m6.5 6.5 11 11M17.5 6.5l-11 11"),
  Check: line("m5 12.5 4.5 4.5L19 7.5"),
  Download: line("M12 4.5v11M7.5 11l4.5 4.5 4.5-4.5M5 19.5h14"),
  Upload: line("M12 15.5v-11M7.5 9 12 4.5 16.5 9M5 19.5h14"),
  Sync: line("M19.5 12a7.5 7.5 0 0 1-13.3 4.7M4.5 12a7.5 7.5 0 0 1 13.3-4.7M18 3.5v4h-4M6 20.5v-4h4"),
  Offline: line("M4 4l16 16M7.7 8.3A5 5 0 0 0 7 18h9.5M10.5 6.4A5.2 5.2 0 0 1 17 11a3.6 3.6 0 0 1 3 5.5"),
  Alert: line("M12 8v5M12 16.2v.1", <circle cx="12" cy="12" r="8.8" />),
  More: line("M6 12h.01M12 12h.01M18 12h.01"),
  Expand: line("M14 4.5h5.5V10M10 19.5H4.5V14M19.5 4.5 13.5 10.5M4.5 19.5l6-6"),
};
