import { JOIN_CODE_ALPHABET, JOIN_CODE_LENGTH } from "./protocol";

const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Authorization, Content-Type, If-Match, X-Raider-Code",
  "Access-Control-Expose-Headers": "ETag, X-Save-Version, X-Save-Updated-At",
  "Access-Control-Max-Age": "86400",
};

export function json(body: unknown, status = 200, headers: HeadersInit = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", ...headers },
  });
}

export function errorResponse(status: number, code: string, message: string): Response {
  return json({ error: code, message }, status);
}

/** Copy a response and add CORS headers, so a Vite dev server on another port can call the API. */
export function withCors(response: Response): Response {
  if (response.webSocket) return response; // 101 upgrades can't be rebuilt and don't need CORS
  const out = new Response(response.body, response);
  for (const [k, v] of Object.entries(CORS_HEADERS)) out.headers.set(k, v);
  return out;
}

export function corsPreflight(): Response {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

function randomIndex(max: number): number {
  // Rejection sampling keeps every letter equally likely.
  const limit = 256 - (256 % max);
  const buf = new Uint8Array(1);
  for (;;) {
    crypto.getRandomValues(buf);
    const b = buf[0]!;
    if (b < limit) return b % max;
  }
}

export function randomJoinCode(): string {
  let code = "";
  for (let i = 0; i < JOIN_CODE_LENGTH; i++) code += JOIN_CODE_ALPHABET[randomIndex(JOIN_CODE_ALPHABET.length)];
  return code;
}

export function normalizeJoinCode(raw: string): string | null {
  const code = raw.toUpperCase();
  if (code.length !== JOIN_CODE_LENGTH) return null;
  for (const ch of code) if (!JOIN_CODE_ALPHABET.includes(ch)) return null;
  return code;
}

function base64url(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** 256-bit random secret, URL-safe. */
export function randomHostKey(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return base64url(bytes);
}

export function randomPeerId(): string {
  const alphabet = "abcdefghijkmnpqrstuvwxyz23456789";
  let id = "p";
  for (let i = 0; i < 7; i++) id += alphabet[randomIndex(alphabet.length)];
  return id;
}

/** The room stores only a hash of the host key, never the key itself. */
export async function hashHostKey(key: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key));
  return base64url(new Uint8Array(digest));
}

/** Compare two equal-format strings without an early exit. */
export function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
