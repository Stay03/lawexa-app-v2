'use client';

import { createContext, useContext } from 'react';

/**
 * The phone sheet's header place for the draft's buttons (download and ···,
 * Arthur's screens 1 and 6, 10 December 2026). The header is the side panel's
 * (ChatSidePanel), drawn by DraftPanel; the buttons need the editor, its note
 * and its saves, which live in DraftEditor, below it. DraftPanel puts an empty
 * box in the header's actions and hands it down here; the editor draws its
 * buttons into that box through a portal. `null` until the box is drawn, and
 * wherever no draft panel holds one.
 */
export const DraftHeaderSlot = createContext<HTMLElement | null>(null);

export function useDraftHeaderSlot(): HTMLElement | null {
  return useContext(DraftHeaderSlot);
}
