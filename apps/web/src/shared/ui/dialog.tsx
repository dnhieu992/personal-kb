'use client';

import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';

/** Open dialogs, oldest first: Esc closes only the top one (a dialog opened over another). */
const stack: object[] = [];
/** Esc presses a dialog has already closed on (others on the page may call preventDefault for their own reasons). */
const handled = new WeakSet<Event>();

/** Centered modal: Esc / click outside / × closes; body scrolls inside. `full`: the whole window, its own close button. */
export function Dialog({ open, onClose, children, wide, full }: { open: boolean; onClose: () => void; children: React.ReactNode; wide?: boolean; full?: boolean }) {
  const me = useRef({});
  useEffect(() => {
    if (!open) return;
    const id = me.current;
    stack.push(id);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      stack.splice(stack.indexOf(id), 1);
      document.body.style.overflow = prev;
    };
  }, [open]);
  useEffect(() => {
    if (!open) return;
    // the top dialog takes the key and marks it handled: the one under it, once on top, must not close on the same press
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || handled.has(e) || stack[stack.length - 1] !== me.current) return;
      handled.add(e);
      onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  if (!open || typeof document === 'undefined') return null;
  // on the body: a transformed ancestor (a tab's animation) would otherwise shift `fixed`
  if (full)
    return createPortal(
      <div role="dialog" aria-modal className="fixed inset-0 z-50 flex flex-col bg-surface">
        {children}
      </div>,
      document.body,
    );
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/30 p-4 pt-[6vh]" onMouseDown={onClose}>
      <div
        className={`relative max-h-[88vh] w-full overflow-y-auto rounded-xl bg-surface shadow-2xl ${wide ? 'max-w-3xl' : 'max-w-lg'}`}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <button onClick={onClose} className="absolute right-3 top-3 rounded p-1 text-fg-subtle hover:bg-muted hover:text-fg-secondary" aria-label="Close">
          ✕
        </button>
        {children}
      </div>
    </div>,
    document.body,
  );
}
