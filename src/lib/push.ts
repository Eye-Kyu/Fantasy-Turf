/**
 * Web Push without a dependency: VAPID (RFC 8292) to say who is sending, and the
 * aes128gcm payload encryption (RFC 8291) so only the person's browser can read it.
 * Node's own crypto does the work. Server only.
 */
import { createCipheriv, createECDH, createHmac, createPrivateKey, randomBytes, sign } from "node:crypto";

/** The application server's keys: base64url, the public key as an uncompressed P-256 point (65 bytes). */
export interface VapidKeys {
  publicKey: string;
  privateKey: string;
  /** Who to contact about this sender: "mailto:..." or an https URL. */
  subject: string;
}

/** A browser's push subscription, as PushSubscription.toJSON() gives it. */
export interface PushTarget {
  endpoint: string;
  p256dh: string;
  auth: string;
}

const b64url = (buffer: Buffer) => buffer.toString("base64url");
const fromB64url = (text: string) => Buffer.from(text, "base64url");

/** A new pair of VAPID keys (run once, keep the private one secret). */
export function generateVapidKeys(): { publicKey: string; privateKey: string } {
  const ecdh = createECDH("prime256v1");
  ecdh.generateKeys();
  return { publicKey: b64url(ecdh.getPublicKey()), privateKey: b64url(ecdh.getPrivateKey()) };
}

/** The VAPID keys from the environment, or null when push is not set up. */
export function vapidFromEnv(env: NodeJS.ProcessEnv = process.env): VapidKeys | null {
  const { VAPID_PUBLIC_KEY: publicKey, VAPID_PRIVATE_KEY: privateKey, VAPID_SUBJECT: subject } = env;
  if (!publicKey || !privateKey || !subject) return null;
  return { publicKey, privateKey, subject };
}

/** The `Authorization` header that proves the push comes from us, for one push service. */
export function vapidAuthorization(endpoint: string, keys: VapidKeys, now = new Date()): string {
  const point = fromB64url(keys.publicKey);
  const jwk = { kty: "EC", crv: "P-256", d: keys.privateKey, x: b64url(point.subarray(1, 33)), y: b64url(point.subarray(33, 65)) };
  const header = b64url(Buffer.from(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  // Push services accept at most 24 hours; 12 leaves room for clock drift.
  const claims = { aud: new URL(endpoint).origin, exp: Math.floor(now.getTime() / 1000) + 12 * 3600, sub: keys.subject };
  const body = `${header}.${b64url(Buffer.from(JSON.stringify(claims)))}`;
  const signature = sign("sha256", Buffer.from(body), { key: createPrivateKey({ key: jwk, format: "jwk" }), dsaEncoding: "ieee-p1363" });
  return `vapid t=${body}.${b64url(signature)}, k=${keys.publicKey}`;
}

const hmac = (key: Buffer, data: Buffer) => createHmac("sha256", key).update(data).digest();

/** The HKDF-expand step for one block: what RFC 8291 calls HMAC(PRK, info || 0x01). */
const expand = (prk: Buffer, info: Buffer, length: number) => hmac(prk, Buffer.concat([info, Buffer.from([1])])).subarray(0, length);

/** Record size written into the header; one record is enough for a short notification. */
const RECORD_SIZE = 4096;

/**
 * Encrypts a payload for one subscription (aes128gcm, one record). `salt` and the
 * sender's `ephemeral` key are random unless given (tests pass them to be repeatable).
 */
export function encryptPayload(target: PushTarget, payload: string, options: { salt?: Buffer; ephemeral?: Buffer } = {}): Buffer {
  const uaPublic = fromB64url(target.p256dh);
  const authSecret = fromB64url(target.auth);
  const ecdh = createECDH("prime256v1");
  if (options.ephemeral) ecdh.setPrivateKey(options.ephemeral);
  else ecdh.generateKeys();
  const asPublic = ecdh.getPublicKey();
  const shared = ecdh.computeSecret(uaPublic);

  const keyInfo = Buffer.concat([Buffer.from("WebPush: info\0"), uaPublic, asPublic]);
  const ikm = expand(hmac(authSecret, shared), keyInfo, 32);
  const salt = options.salt ?? randomBytes(16);
  const prk = hmac(salt, ikm);
  const cek = expand(prk, Buffer.from("Content-Encoding: aes128gcm\0"), 16);
  const nonce = expand(prk, Buffer.from("Content-Encoding: nonce\0"), 12);

  const cipher = createCipheriv("aes-128-gcm", cek, nonce);
  // 0x02 marks the last (and only) record; no padding.
  const body = Buffer.concat([cipher.update(Buffer.concat([Buffer.from(payload, "utf8"), Buffer.from([2])])), cipher.final(), cipher.getAuthTag()]);
  const header = Buffer.alloc(21);
  salt.copy(header, 0);
  header.writeUInt32BE(RECORD_SIZE, 16);
  header.writeUInt8(asPublic.length, 20);
  return Buffer.concat([header, asPublic, body]);
}

/** What one push says: the line shown, where a tap goes, and a tag so a newer one replaces an older of the same kind. */
export interface PushMessage {
  title: string;
  body: string;
  href: string;
  tag: string;
}

/**
 * Sends one push. Resolves to "sent", or "gone" when the subscription no longer exists
 * (the browser unsubscribed: forget it), or "failed" for anything else (try again later).
 */
export async function sendPush(target: PushTarget, message: PushMessage, keys: VapidKeys, fetcher: typeof fetch = fetch): Promise<"sent" | "gone" | "failed"> {
  const response = await fetcher(target.endpoint, {
    method: "POST",
    headers: {
      Authorization: vapidAuthorization(target.endpoint, keys),
      "Content-Encoding": "aes128gcm",
      "Content-Type": "application/octet-stream",
      TTL: String(24 * 3600),
      Urgency: "normal",
    },
    body: new Uint8Array(encryptPayload(target, JSON.stringify(message))),
  }).catch(() => null);
  if (!response) return "failed";
  if (response.status === 404 || response.status === 410) return "gone";
  return response.ok ? "sent" : "failed";
}
