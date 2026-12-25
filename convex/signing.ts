/** HMAC-SHA256 over "<timestamp>.<METHOD>.<path>.<body>", using Web Crypto. */
export async function sign(secret: string, timestamp: string, method: string, path: string, body: string) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = await crypto.subtle.sign("HMAC", key, enc.encode(`${timestamp}.${method}.${path}.${body}`));
  return Array.from(new Uint8Array(mac), (b) => b.toString(16).padStart(2, "0")).join("");
}

export const MAX_SKEW_SECONDS = 300;

export async function verify(
  secret: string, timestamp: string, method: string, path: string, body: string, signature: string,
  nowSeconds = Math.floor(Date.now() / 1000),
) {
  const ts = Number(timestamp);
  if (!Number.isFinite(ts) || Math.abs(nowSeconds - ts) > MAX_SKEW_SECONDS) return false;
  const expected = await sign(secret, timestamp, method, path, body);
  if (expected.length !== signature.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ signature.charCodeAt(i);
  return diff === 0;
}
