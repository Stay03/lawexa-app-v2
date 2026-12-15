'use client';

import type { Ref } from 'react';

/**
 * The line under the draft's title in the phone sheet's header: "Draft · N
 * words" while the reader reads, and, while they type, the line the editor
 * draws into `editingRef`'s box ("Editing · saved as you type", Arthur's
 * screen 2). draft-panel.css swaps the two while the editor has focus; with
 * the box empty (a draft that cannot be edited) the reading line stays.
 */
export function DraftSubtitle({ reading, editingRef }: { reading: string; editingRef: Ref<HTMLSpanElement> }) {
  return (
    <>
      <span className="v2-draft-reading-line">{reading}</span>
      <span ref={editingRef} className="v2-draft-editing-line hidden" />
    </>
  );
}
