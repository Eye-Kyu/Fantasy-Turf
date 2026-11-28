"use client";

import Link from "next/link";
import { RotateCcw } from "lucide-react";

/** Something broke while building a page: say so plainly and offer a way back, never a stack trace. */
export default function ErrorPage({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main className="narrow">
      <div className="empty">
        <h1>That didn&rsquo;t load</h1>
        <p>Something went wrong on our side, or the connection dropped. Your last saved changes are safe.</p>
        <div className="band-actions">
          <button type="button" onClick={reset}><RotateCcw aria-hidden="true" />Try again</button>
          <Link href="/" className="button ghost">Home</Link>
        </div>
      </div>
    </main>
  );
}
