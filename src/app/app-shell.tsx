"use client";

import { Download, WifiOff } from "lucide-react";
import { useEffect, useState } from "react";

/**
 * Registers the service worker on every page (it only caches the scoring screen and the
 * static assets, see public/sw.js), which also makes the app installable, and tells the
 * person when they have lost signal, since server actions cannot work offline.
 */
export function OfflineBanner() {
  const [offline, setOffline] = useState(false);
  useEffect(() => {
    navigator.serviceWorker?.register("/sw.js").catch(() => undefined);
    const update = () => setOffline(!navigator.onLine);
    update();
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);
  if (!offline) return null;
  return (
    <p className="offline-banner" role="status">
      <WifiOff aria-hidden="true" />
      You&rsquo;re offline. Pages you open won&rsquo;t update and changes won&rsquo;t save until the signal is back. Live scoring still works.
    </p>
  );
}

interface InstallEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

/** "Add to home screen", offered only where the browser supports installing and the app is not installed yet. */
export function InstallButton() {
  const [event, setEvent] = useState<InstallEvent | null>(null);
  useEffect(() => {
    const keep = (e: Event) => {
      e.preventDefault();
      setEvent(e as InstallEvent);
    };
    const done = () => setEvent(null);
    window.addEventListener("beforeinstallprompt", keep);
    window.addEventListener("appinstalled", done);
    return () => {
      window.removeEventListener("beforeinstallprompt", keep);
      window.removeEventListener("appinstalled", done);
    };
  }, []);
  if (!event) return null;
  return (
    <button
      type="button"
      className="ghost"
      onClick={async () => {
        await event.prompt();
        await event.userChoice;
        setEvent(null);
      }}
    >
      <Download aria-hidden="true" />Add to home screen
    </button>
  );
}
