import { createDecipheriv, createECDH, createHmac, createPublicKey, randomBytes, verify } from "node:crypto";
import { describe, expect, it } from "vitest";
import { encryptPayload, generateVapidKeys, sendPush, vapidAuthorization } from "./push";

const hmac = (key: Buffer, data: Buffer) => createHmac("sha256", key).update(data).digest();
const expand = (prk: Buffer, info: Buffer, length: number) => hmac(prk, Buffer.concat([info, Buffer.from([1])])).subarray(0, length);

/** What a browser does with a push: the decryption of RFC 8291, written out independently. */
function browserDecrypt(body: Buffer, ua: ReturnType<typeof createECDH>, authSecret: Buffer): string {
  const salt = body.subarray(0, 16);
  const idLength = body.readUInt8(20);
  const asPublic = body.subarray(21, 21 + idLength);
  const ciphertext = body.subarray(21 + idLength);
  const shared = ua.computeSecret(asPublic);
  const ikm = expand(hmac(authSecret, shared), Buffer.concat([Buffer.from("WebPush: info\0"), ua.getPublicKey(), asPublic]), 32);
  const prk = hmac(salt, ikm);
  const decipher = createDecipheriv("aes-128-gcm", expand(prk, Buffer.from("Content-Encoding: aes128gcm\0"), 16), expand(prk, Buffer.from("Content-Encoding: nonce\0"), 12));
  decipher.setAuthTag(ciphertext.subarray(-16));
  const plain = Buffer.concat([decipher.update(ciphertext.subarray(0, -16)), decipher.final()]);
  expect(plain.at(-1)).toBe(2);
  return plain.subarray(0, -1).toString("utf8");
}

function browser() {
  const ua = createECDH("prime256v1");
  ua.generateKeys();
  const auth = randomBytes(16);
  return { ua, auth, target: { endpoint: "https://push.example.com/send/abc", p256dh: ua.getPublicKey().toString("base64url"), auth: auth.toString("base64url") } };
}

describe("encryptPayload", () => {
  it("is readable by the browser it was meant for", () => {
    const { ua, auth, target } = browser();
    const body = encryptPayload(target, "Teams are out: you're on Team B");
    expect(body.readUInt32BE(16)).toBe(4096);
    expect(browserDecrypt(body, ua, auth)).toBe("Teams are out: you're on Team B");
  });

  it("matches the worked example in RFC 8291, appendix A", () => {
    const body = encryptPayload(
      { endpoint: "https://push.example.net", p256dh: "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4", auth: "BTBZMqHH6r4Tts7J_aSIgg" },
      "When I grow up, I want to be a watermelon",
      { salt: Buffer.from("DGv6ra1nlYgDCS1FRnbzlw", "base64url"), ephemeral: Buffer.from("yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw", "base64url") },
    );
    expect(body.toString("base64url")).toBe(
      "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN",
    );
  });

  it("uses a new salt and key every time", () => {
    const { target } = browser();
    expect(encryptPayload(target, "x").subarray(0, 86).equals(encryptPayload(target, "x").subarray(0, 86))).toBe(false);
  });
});

describe("vapidAuthorization", () => {
  it("signs a JWT for the push service's origin with our key", () => {
    const keys = { ...generateVapidKeys(), subject: "mailto:league@example.com" };
    const header = vapidAuthorization("https://fcm.googleapis.com/fcm/send/xyz", keys, new Date("2026-11-29T10:00:00Z"));
    const match = /^vapid t=([^.]+)\.([^.]+)\.([^,]+), k=(.+)$/.exec(header)!;
    expect(match[4]).toBe(keys.publicKey);
    const claims = JSON.parse(Buffer.from(match[2]!, "base64url").toString());
    expect(claims).toEqual({ aud: "https://fcm.googleapis.com", exp: Date.parse("2026-11-29T22:00:00Z") / 1000, sub: "mailto:league@example.com" });
    const point = Buffer.from(keys.publicKey, "base64url");
    const key = createPublicKey({ key: { kty: "EC", crv: "P-256", x: point.subarray(1, 33).toString("base64url"), y: point.subarray(33).toString("base64url") }, format: "jwk" });
    expect(verify("sha256", Buffer.from(`${match[1]}.${match[2]}`), { key, dsaEncoding: "ieee-p1363" }, Buffer.from(match[3]!, "base64url"))).toBe(true);
  });
});

describe("sendPush", () => {
  const keys = { ...generateVapidKeys(), subject: "mailto:league@example.com" };
  const message = { title: "Turf Gong", body: "Hi", href: "/", tag: "test" };
  const answering = (status: number) => (async () => new Response(null, { status })) as unknown as typeof fetch;

  it("reports sent, gone (unsubscribed) or failed", async () => {
    const { target } = browser();
    expect(await sendPush(target, message, keys, answering(201))).toBe("sent");
    expect(await sendPush(target, message, keys, answering(410))).toBe("gone");
    expect(await sendPush(target, message, keys, answering(404))).toBe("gone");
    expect(await sendPush(target, message, keys, answering(500))).toBe("failed");
    expect(await sendPush(target, message, keys, (async () => { throw new Error("offline"); }) as unknown as typeof fetch)).toBe("failed");
  });
});
