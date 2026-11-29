"use client";

import { BellOff, BellRing } from "lucide-react";
import { useEffect, useOptimistic, useState } from "react";
import { PUSH_GROUP_KEYS, PUSH_GROUPS, type PushGroup } from "@/lib/notification-kinds";
import { StayField } from "../instant";

type State = "loading" | "unsupported" | "denied" | "off" | "on" | "working";

/** The VAPID public key as the bytes PushManager.subscribe wants. */
function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const raw = atob(base64url.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(base64url.length / 4) * 4, "="));
  const bytes = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

/**
 * Phone notifications for this device: turn them on (the browser asks permission, then the
 * subscription is saved) or off, and choose which groups buzz. Needs the app installed to
 * the home screen on iPhones; elsewhere a browser tab is enough.
 */
export function PushSettings({ publicKey, muted, save, remove, mute }: {
  publicKey: string | null;
  muted: PushGroup[];
  save: (subscription: unknown) => Promise<boolean>;
  remove: (endpoint: unknown) => Promise<void>;
  mute: (formData: FormData) => Promise<void>;
}) {
  const [state, setState] = useState<State>("loading");
  const [shownMuted, toggle] = useOptimistic(new Set(muted), (set, group: PushGroup) => {
    const next = new Set(set);
    if (next.has(group)) next.delete(group);
    else next.add(group);
    return next;
  });

  useEffect(() => {
    if (!publicKey || !("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
      setState("unsupported");
      return;
    }
    if (Notification.permission === "denied") {
      setState("denied");
      return;
    }
    navigator.serviceWorker.ready
      .then((registration) => registration.pushManager.getSubscription())
      .then((existing) => {
        setState(existing ? "on" : "off");
        // Keep the server's copy current (keys can change, or another account used this device).
        if (existing) void save(existing.toJSON());
      })
      .catch(() => setState("unsupported"));
  }, [publicKey, save]);

  async function turnOn() {
    if (!publicKey) return;
    setState("working");
    try {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        setState(permission === "denied" ? "denied" : "off");
        return;
      }
      const registration = await navigator.serviceWorker.ready;
      const subscription = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) });
      setState((await save(subscription.toJSON())) ? "on" : "off");
    } catch {
      setState("off");
    }
  }

  async function turnOff() {
    setState("working");
    const registration = await navigator.serviceWorker.ready;
    const subscription = await registration.pushManager.getSubscription();
    if (subscription) {
      await remove(subscription.endpoint);
      await subscription.unsubscribe();
    }
    setState("off");
  }

  return (
    <section className="card push-settings" aria-labelledby="push-head">
      <h2 id="push-head"><BellRing aria-hidden="true" />Phone notifications</h2>
      {state === "unsupported" && (
        <p className="muted">
          {publicKey ? "This browser can't receive notifications. On an iPhone, add Turf Gong to your home screen first, then open it from there." : "Phone notifications aren't set up on this server yet."}
        </p>
      )}
      {state === "denied" && <p className="muted">Notifications are blocked for this site. Allow them in your browser&rsquo;s site settings, then come back.</p>}
      {(state === "off" || state === "on" || state === "working" || state === "loading") && (
        <div className="row-actions">
          <p className="muted">{state === "on" ? "On for this device." : "Get a buzz when teams are out, someone mentions you, and results land."}</p>
          {state === "on" ? (
            <button type="button" className="small ghost" onClick={turnOff}><BellOff aria-hidden="true" />Turn off here</button>
          ) : (
            <button type="button" className="small" onClick={turnOn} disabled={state !== "off"} aria-busy={state === "working"}>
              <BellRing aria-hidden="true" />Turn on
            </button>
          )}
        </div>
      )}
      {state === "on" && (
        <ul className="plain push-groups">
          {PUSH_GROUP_KEYS.map((group) => {
            const on = !shownMuted.has(group);
            return (
              <li key={group}>
                <span className="row-main">
                  <span className="row-title">{PUSH_GROUPS[group].label}</span>
                  <span className="meta">{PUSH_GROUPS[group].detail}</span>
                </span>
                <form
                  data-instant=""
                  action={async (formData) => {
                    toggle(group);
                    await mute(formData);
                  }}
                >
                  <StayField />
                  <input type="hidden" name="group" value={group} />
                  <input type="hidden" name="muted" value={String(on)} />
                  <button type="submit" role="switch" aria-checked={on} className={`switch${on ? " on" : ""}`} aria-label={PUSH_GROUPS[group].label}>
                    <span className="switch-knob" aria-hidden="true" />
                  </button>
                </form>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
