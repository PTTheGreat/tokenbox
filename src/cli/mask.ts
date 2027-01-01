import { Transform } from "node:stream";

/**
 * Takes keys out of what a program prints, so that they don't end up in an agent's conversation or in a log by
 * accident. It doesn't stop a program that means to give one away.
 */
export function mask(vars: Record<string, string>): Transform {
  // As bytes, so that whatever else is printed comes out the way it went in.
  const secrets = Object.entries(vars)
    .filter(([, value]) => value.length >= 8)
    .map(([name, value]) => [Buffer.from(value).toString("latin1"), `[${name}]`] as const)
    .sort((a, b) => b[0].length - a[0].length);
  /** How much of the end could be the start of a key whose rest is still to come. */
  const open = (s: string) => {
    for (let n = Math.min(s.length, (secrets[0]?.[0].length ?? 1) - 1); n > 0; n--) if (secrets.some(([k]) => k.length > n && k.startsWith(s.slice(-n)))) return n;
    return 0;
  };
  let rest = "";
  return new Transform({
    transform(chunk: Buffer, _encoding, next) {
      let s = rest + chunk.toString("latin1");
      for (const [key, name] of secrets) s = s.replaceAll(key, name);
      const n = open(s);
      rest = n ? s.slice(-n) : "";
      next(null, Buffer.from(n ? s.slice(0, -n) : s, "latin1"));
    },
    flush(next) {
      next(null, Buffer.from(rest, "latin1"));
    },
  });
}
