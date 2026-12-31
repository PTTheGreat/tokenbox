import { ASLEEP, GLYPH, GLYPH_BOX, SITTING, WORDMARK, type Shape } from "./brand";

const path = (s: Shape, i: number) => (
  <path key={i} className={s.part && `sq-${s.part}`} d={s.d} fill={s.fill ?? "none"} stroke={s.stroke === "under" ? "var(--under)" : s.stroke} strokeWidth={s.width} strokeLinecap="round" transform={s.transform} />
);

/** Awake with a key, awake with empty paws, or asleep. Decoration only, so it's hidden from screen readers. */
export function Squirrel({ pose = "key", width, className = "" }: { pose?: "key" | "sit" | "asleep"; width: number; className?: string }) {
  const { box, shapes } = pose === "asleep" ? ASLEEP : SITTING;
  const [, , w, h] = box.split(" ").map(Number);
  return (
    <svg className={`squirrel ${className}`} width={width} height={(width * h) / w} viewBox={box} aria-hidden>
      {shapes.map((s, i) => (pose === "sit" && s.part === "key" ? null : path(s, i)))}
    </svg>
  );
}

export function Logo({ size = 28 }: { size?: number }) {
  return (
    <svg className="logo" width={size * 1.05} height={size} viewBox={GLYPH_BOX} aria-hidden>
      <path d={GLYPH} fillRule="evenodd" />
    </svg>
  );
}

export function Wordmark({ size = 28 }: { size?: number }) {
  return (
    <span className="wordmark" role="img" aria-label="KeySquirrel">
      <Logo size={size} />
      <svg width={(WORDMARK.width * size * 0.76) / WORDMARK.height} height={size * 0.76} viewBox={`0 0 ${WORDMARK.width} ${WORDMARK.height}`} aria-hidden>
        <path d={WORDMARK.d} fill="currentColor" />
      </svg>
    </span>
  );
}
