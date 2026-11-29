"use client";

import { X } from "lucide-react";
import { useRouter } from "next/navigation";
import { type ReactNode, useEffect, useRef } from "react";

/**
 * A panel that slides up over the page (from the bottom on phones, centred on wider
 * screens) for something opened from a link: a comment thread, a player's card. The page
 * underneath stays where it was; closing goes back. Opened by the routes in src/app/@sheet,
 * which intercept the link, so the same URL loaded directly is a full page.
 */
export function Sheet({ title, children }: { title: string; children: ReactNode }) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const d = dialog.current;
    if (d && !d.open) d.showModal();
  }, []);

  return (
    <dialog
      ref={dialog}
      className="sheet"
      aria-labelledby="sheet-title"
      onClose={() => router.back()}
      onClick={(event) => {
        // A tap on the backdrop (the dialog itself, outside its body) closes it.
        if (event.target === dialog.current) dialog.current.close();
      }}
    >
      <div className="sheet-body">
        <header className="sheet-head">
          <span className="sheet-grip" aria-hidden="true" />
          <h2 id="sheet-title">{title}</h2>
          <button type="button" className="ghost small sheet-close" aria-label="Close" onClick={() => dialog.current?.close()}>
            <X aria-hidden="true" />
          </button>
        </header>
        {children}
      </div>
    </dialog>
  );
}
