import crypto from "node:crypto";
export type Identity = { id: string; name: string };
export function verifyInitData(initData: string, token: string): Identity | null {
  const p = new URLSearchParams(initData);
  const hash = p.get("hash") || "";
  p.delete("hash");
  const age = Date.now() / 1000 - Number(p.get("auth_date") || 0);
  if (!token || age > 86400 || age < -60) return null;
  const data = [...p].sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => `${k}=${v}`).join("\n");
  const key = crypto.createHmac("sha256", "WebAppData").update(token).digest();
  const calc = crypto.createHmac("sha256", key).update(data).digest();
  const got = Buffer.from(hash, "hex");
  if (got.length !== calc.length || !crypto.timingSafeEqual(got, calc)) return null;
  try {
    const u = JSON.parse(p.get("user") || "");
    return u.id ? { id: String(u.id), name: String(u.first_name || "Player").slice(0, 24) } : null;
  } catch { return null; }
}

export function authenticate(options: { initData?: string; demoId?: string } | undefined): Identity | null {
  const user = verifyInitData(String(options?.initData || ""), process.env.TELEGRAM_BOT_TOKEN || "");
  if (user) return user;
  const demo = process.env.ALLOW_DEMO_MODE === "true" && process.env.NODE_ENV !== "production";
  return demo && options?.demoId ? { id: "demo-" + String(options.demoId).slice(0, 20), name: "Demo" } : null;
}
