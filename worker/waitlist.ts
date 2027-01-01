import type { Env } from "./index";
import { assert } from "./http";

const SIZES = ["2-5", "6-20", "21-100", "100+"];
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@.]{2,}$/;

/** Someone asks to hear when the team plan opens. Asking again just updates the answer. */
export async function join(env: Env, body: { email?: unknown; size?: unknown; today?: unknown; lang?: unknown }): Promise<object> {
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  assert(email.length <= 254 && EMAIL.test(email), 400, "bad-email");
  assert(typeof body.size === "string" && SIZES.includes(body.size));
  const today = typeof body.today === "string" ? body.today.trim().slice(0, 500) : "";
  const lang = body.lang === "en" ? "en" : "zh";
  await env.DB.prepare(
    `INSERT INTO waitlist (email, team_size, today, lang, created_at) VALUES (?1, ?2, ?3, ?4, ?5)
     ON CONFLICT(email) DO UPDATE SET team_size = excluded.team_size, today = excluded.today, lang = excluded.lang`,
  )
    .bind(email, body.size, today, lang, Date.now())
    .run();
  return { ok: true };
}
