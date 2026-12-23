// Видає серверу сайту тимчасовий ключ до бази (див. migrations/0003_server_door.sql).
//
// Хто просить, доводить токен OIDC, який Vercel підписує для кожної своєї
// функції: https://vercel.com/docs/oidc. Приймаємо лише наш проєкт; які
// середовища пускати, вирішує база (rt.config, server_envs). Секретні ключі
// Supabase звідси не виходять.
import { createRemoteJWKSet, decodeJwt, jwtVerify } from "npm:jose@5.9.6";

const TEAM = "ivanko-dels-projects";
const TEAM_ID = "team_uWCK3JoQIt8j9oqC0M26UE5S";
const PROJECT_ID = "prj_UwIOtGJbGKcjx76cRp703MvR6J7y";
const TTL = 3600;

// Видавець залежить від налаштування проєкту: командний або спільний.
const KEYS = new Map(
  [`https://oidc.vercel.com/${TEAM}`, "https://oidc.vercel.com"].map((iss) => [iss, createRemoteJWKSet(new URL(`${iss}/.well-known/jwks`))]),
);

const hex = (b: ArrayBuffer | Uint8Array) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });

function dbKey(): string {
  try {
    const all = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}");
    const k = all.default || Object.values(all)[0];
    if (k) return String(k);
  } catch { /* старий формат ключів */ }
  return Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
}

/** Середовище Vercel («production», «preview»…) або помилка. */
async function whoAsks(token: string): Promise<string> {
  const iss = String(decodeJwt(token).iss);
  const keys = KEYS.get(iss);
  if (!keys) throw new Error("issuer");
  const { payload } = await jwtVerify(token, keys, { issuer: iss, audience: `https://vercel.com/${TEAM}`, algorithms: ["RS256"], requiredClaims: ["exp"] });
  if (payload.project_id !== PROJECT_ID || payload.owner_id !== TEAM_ID) throw new Error("project");
  return String(payload.environment);
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json(405, { error: "method" });
  let env: string;
  try {
    env = await whoAsks((req.headers.get("x-vercel-oidc") || "").slice(0, 8000));
  } catch (e) {
    console.warn("server-door: відмова:", (e as Error).message);
    return json(401, { error: "unauthorized" });
  }
  const key = hex(crypto.getRandomValues(new Uint8Array(32)));
  const hash = hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key)));
  const k = dbKey();
  const res = await fetch(`${Deno.env.get("SUPABASE_URL")}/rest/v1/rpc/rt_door_open`, {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: k, ...(k.startsWith("eyJ") ? { Authorization: `Bearer ${k}` } : {}) },
    body: JSON.stringify({ p_hash: hash, p_env: env, p_ttl: TTL }),
  });
  if (!res.ok) {
    console.error("server-door: rt_door_open", res.status, (await res.text()).slice(0, 300));
    return json(502, { error: "database" });
  }
  const opened = await res.json();
  if (!opened) return json(403, { error: "environment" });
  return json(200, { key, root: opened.root, ttl: TTL });
});
