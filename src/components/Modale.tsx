"use client";

/**
 * A modal (`<dialog>`): Escape always closes it; a click outside its content
 * too, with `fermerEnDehors` (household decision, 04/11/2026).
 *
 * The modal's backdrop is the `<dialog>` itself: a click that starts and ends
 * on it, outside the content, closes it. A gesture started in the content (a
 * text selection dragged outside) does not count. The keyboard already has
 * Escape: the listening goes through the browser, not through an `onClick`.
 *
 * An open modal lies in the top layer and leaves the rest of the page inert:
 * the « new version » banner is therefore drawn inside it too, at the top of
 * the screen, the modal moving down to leave it room (globals.css).
 */
import { createContext, type ReactNode, useEffect, useRef } from "react";
import { BandeauMiseAJour } from "./BandeauMiseAJour";

/** Whether one is inside a modal: a confirmation is then asked in place. */
export const DansUneModale = createContext(false);

export function Modale({
  titre,
  fermerEnDehors,
  retenue = false,
  onClose,
  className = "",
  children,
}: Readonly<{
  /** The modal's name for screen readers. */
  titre: string;
  fermerEnDehors: boolean;
  /**
   * While sending: Escape does not close it, or a possible error would have
   * nowhere left to show.
   */
  retenue?: boolean;
  /** Called once the modal is closed, whichever way. */
  onClose: () => void;
  className?: string;
  /** The content; `fermer` closes the modal. */
  children: (fermer: () => void) => ReactNode;
}>) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialogue = ref.current;

    if (dialogue === null) {
      return;
    }

    // Run again in development (StrictMode): do not open it twice.
    if (!dialogue.open) {
      dialogue.showModal();
      // The focus goes to the modal, not to its first button: otherwise its
      // ring shows as soon as it opens, by touch as by keyboard.
      dialogue.focus();
    }

    let depuisLeFond = false;
    const appui = (event: PointerEvent) => {
      depuisLeFond = event.target === dialogue;
    };
    const clic = (event: MouseEvent) => {
      if (fermerEnDehors && depuisLeFond && event.target === dialogue) {
        dialogue.close();
      }
    };

    dialogue.addEventListener("pointerdown", appui);
    dialogue.addEventListener("click", clic);

    // No `close()` on unmounting: it would call `onClose`, and the modal run
    // again would close itself. Removed from the page, it disappears.
    return () => {
      dialogue.removeEventListener("pointerdown", appui);
      dialogue.removeEventListener("click", clic);
    };
  }, [fermerEnDehors]);

  return (
    <dialog
      ref={ref}
      aria-label={titre}
      tabIndex={-1}
      onClose={onClose}
      onCancel={event => {
        if (retenue) {
          event.preventDefault();
        }
      }}
      className={`m-auto border-0 bg-transparent p-0 outline-none backdrop:bg-black/40 ${className}`}
    >
      <BandeauMiseAJour className="fixed inset-x-0 top-0" />
      <DansUneModale value={true}>
        {children(() => ref.current?.close())}
      </DansUneModale>
    </dialog>
  );
}
