import { headers } from "next/headers";

/**
 * A full link to a path on this site, built from the host the visitor is using right now
 * (so it works on localhost, the home network and the hosted domain alike). Null if the
 * request has no Host header.
 */
export async function siteUrl(path: string): Promise<string | null> {
  const host = (await headers()).get("host");
  if (!host) return null;
  return `${host.startsWith("localhost") ? "http" : "https"}://${host}${path}`;
}
