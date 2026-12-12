'use client';

import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { NotesIcon, useRecordingNoteOpen } from './RecordingNotePanel';

/**
 * A recording's finished notes in a Space channel (`?panel=notes:{slug}`):
 * the same editor as the chat's side panel (RecordingNotePanel), on the
 * channel's own sheet from the right, as its Lawexa sessions open, so Back
 * closes it. Every member of the channel sees the saved notes move on the
 * card; who may edit is the note's `can_edit`.
 */
export function RecordingNoteSheet({ slug, onOpenChange }: { slug: string | null; onOpenChange: (open: boolean) => void }) {
  return (
    <Sheet open={slug !== null} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="flex flex-col gap-0 p-0 data-[side=right]:w-full data-[side=right]:sm:max-w-xl">
        {slug ? <SheetNote key={slug} slug={slug} /> : null}
      </SheetContent>
    </Sheet>
  );
}

function SheetNote({ slug }: { slug: string }) {
  const note = useRecordingNoteOpen(slug);
  return (
    <>
      <SheetHeader className="border-border/70 border-b px-5 pt-5 pb-3">
        <div className="flex items-center gap-2.5 pr-8">
          <NotesIcon />
          <SheetTitle className="min-w-0 truncate text-base">{note.title}</SheetTitle>
        </div>
        <SheetDescription className="sr-only">The recording’s notes. Changes save as you type.</SheetDescription>
      </SheetHeader>
      <div className="min-h-0 flex-1 overflow-y-auto">{note.body}</div>
    </>
  );
}
