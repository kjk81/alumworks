"use client";

import { X } from "lucide-react";
import { useEffect, useRef } from "react";

/** A native <dialog> sheet for focused tasks (create, invite). Escape and the close button dismiss it. */
export function Sheet({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: React.ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog ref={ref} className="sheet" onClose={onClose} aria-label={title}>
      <div className="sheet-h">
        <h2 className="h2">{title}</h2>
        <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
          <X size={18} />
        </button>
      </div>
      <div className="sheet-b">{open && children}</div>
    </dialog>
  );
}
