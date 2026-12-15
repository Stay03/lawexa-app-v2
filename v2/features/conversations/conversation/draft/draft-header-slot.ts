'use client';

import { createContext, useContext } from 'react';

/**
 * The phone sheet's header places for what the editor knows (Arthur's screens
 * 1, 2 and 6, 10 December 2026). The header is the side panel's
 * (ChatSidePanel), drawn by DraftPanel; what goes in it needs the editor, its
 * note and its saves, which live in DraftEditor, below it. DraftPanel puts
 * empty boxes in the header and hands them down here; the editor draws into
 * them through portals.
 *
 *   actions   download and ··· (screens 1 and 6)
 *   editing   the line under the title while the reader types, in place of
 *             "Draft · N words" (screen 2, draft-panel.css)
 *
 * Each is `null` until its box is drawn, and wherever no draft panel holds one.
 */
export interface DraftHeaderSlots {
  actions: HTMLElement | null;
  editing: HTMLElement | null;
}

const NO_SLOTS: DraftHeaderSlots = { actions: null, editing: null };

export const DraftHeaderSlot = createContext<DraftHeaderSlots>(NO_SLOTS);

export function useDraftHeaderSlots(): DraftHeaderSlots {
  return useContext(DraftHeaderSlot);
}
