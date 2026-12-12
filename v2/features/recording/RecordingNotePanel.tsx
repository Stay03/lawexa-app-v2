'use client';

import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { EditorContent, useEditor } from '@tiptap/react';
import { NotebookPen } from 'lucide-react';

import { cn } from '@/lib/utils';
import { extractApiError } from '@/lib/utils/api-error';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useV2Session } from '@/v2/runtime/session-context';
import { ChatSidePanel } from '@/v2/features/conversations/conversation/side-panel/ChatSidePanel';
import { notesQueries } from '@/v2/features/notes/queries';
import type { NoteRecord } from '@/v2/features/notes/types';
import { createNoteExtensions } from '@/v2/features/notes/editor/extensions';
import { createCaseMentionStore } from '@/v2/features/notes/editor/mention-store';
import { draftMirrorQuery, noteMirrorKey } from '@/v2/features/notes/editor/draft-mirror';
import { RestoreDraftBar } from '@/v2/features/notes/editor/RestoreDraftBar';
import { SaveIndicator } from '@/v2/features/notes/editor/SaveIndicator';
import { stripPastedPresentation } from '@/v2/features/notes/editor/paste-sanitizer';
import { useNoteAutosave } from '@/v2/features/notes/editor/use-autosave';
import { pickRestoreCandidate, useDraftMirrorWriter } from '@/v2/features/notes/editor/use-draft-mirror';

/**
 * A recording's finished notes, open in the side panel beside the messages
 * (`?side=note:{slug}`; Arthur's yes, thread e425b882, 12 December 2026).
 * The draft card's pattern: a tap on the notes opens them here, they save as
 * the reader types, and there is no Save button. The notes are a note, so the
 * note editor's own autosave and device copy keep every keystroke; the server
 * reads each save back into the card (`.recording.notes.updated`), and the
 * transcript and recording never change.
 *
 * Who may edit is the note's `can_edit` (the recorder, and in a Space its
 * Owner and Contributors); anyone else reads it here.
 */
export function RecordingNotePanel({ slug }: { slug: string }) {
  const note = useRecordingNoteOpen(slug);
  return (
    <ChatSidePanel label="Notes" title={note.title} icon={<NotesIcon />}>
      {note.body}
    </ChatSidePanel>
  );
}

/**
 * The note's server copy, and what the panel or sheet around it shows: its
 * title, and the editor (a skeleton while it loads, a line if it cannot open).
 * Shared by the chat's side panel and a Space channel's sheet.
 */
export function useRecordingNoteOpen(slug: string): { title: string; body: React.ReactNode } {
  const { userId: viewerId } = useV2Session();
  // The server's copy on every open, never the device's (notesQueries.editorOpen).
  const read = useQuery(notesQueries.editorOpen({ slug, viewerId }));
  // A newer copy than the one open: "Reload" opens the editor again on the server's.
  const [opened, setOpened] = useState(0);
  const record = read.data?.data ?? null;

  const body = read.isPending ? (
    <div className="flex flex-col gap-3 px-5 py-6" aria-busy>
      <Skeleton className="h-4 w-2/3" />
      <Skeleton className="h-4 w-full" />
      <Skeleton className="h-4 w-5/6" />
    </div>
  ) : record ? (
    <NoteBody
      key={`${record.id}:${opened}`}
      record={record}
      onReload={() => void read.refetch().then(() => setOpened((n) => n + 1))}
    />
  ) : (
    <p className="text-muted-foreground px-5 py-6 text-sm">
      {[403, 404].includes(extractApiError(read.error).status)
        ? 'These notes aren’t open to you. Their recording may have been deleted, or they come from a channel you can’t read.'
        : 'These notes couldn’t be opened. Close this and try again.'}
    </p>
  );
  return { title: record?.title ?? 'Notes', body };
}

export function NotesIcon() {
  return (
    <span aria-hidden className="bg-primary/10 text-primary flex size-7 items-center justify-center rounded-lg">
      <NotebookPen className="size-3.5" />
    </span>
  );
}

function NoteBody({ record, onReload }: { record: NoteRecord; onReload: () => void }) {
  const queryClient = useQueryClient();
  const { userId: viewerId } = useV2Session();
  const canEdit = record.can_edit === true;
  const mirrorKey = noteMirrorKey(record.id);
  const { write: mirrorWrite, forget: mirrorForget } = useDraftMirrorWriter({
    key: mirrorKey,
    noteId: record.id,
    viewerId: canEdit ? viewerId : null,
  });

  // The edit saved, but the note was too big for the server to read its action
  // items back, so the card's items stayed as they were (Backend cb99dea6).
  const [itemsNotUpdated, setItemsNotUpdated] = useState(false);
  const autosave = useNoteAutosave({
    scopeId: String(record.id),
    initial: { id: record.id, draft: { title: record.title, content: record.content ?? '' }, updatedAt: record.updated_at ?? null },
    paused: !canEdit,
    onSaved: (saved) => {
      if (autosave.currentStatus() === 'clean') mirrorForget(mirrorKey);
      // Each save says it again, so a shorter note clears the line.
      setItemsNotUpdated(saved.items_not_updated === true);
    },
  });
  const { change: reportDraft } = autosave;

  const mirrorLookup = useQuery({ ...draftMirrorQuery({ key: mirrorKey, viewerId, includeOrphan: false }), enabled: canEdit });
  const [offerDismissed, setOfferDismissed] = useState(false);
  const typingOffer = canEdit && !offerDismissed ? pickRestoreCandidate(mirrorLookup.data, record) : null;

  const [extensions] = useState(() =>
    createNoteExtensions({ placeholder: 'Write your notes…', mentionStore: createCaseMentionStore({ queryClient, viewerId }) }),
  );
  const editor = useEditor({
    immediatelyRender: false,
    extensions,
    content: record.content ?? '',
    editable: canEdit,
    onUpdate: ({ editor: instance }) => {
      const draft = { title: record.title, content: instance.getHTML() };
      reportDraft(draft);
      mirrorWrite(draft);
    },
    editorProps: {
      transformPastedHTML: stripPastedPresentation,
      attributes: {
        'aria-label': 'Notes',
        'aria-readonly': canEdit ? 'false' : 'true',
        class: cn(
          'v2-note-fonts prose prose-neutral max-w-none dark:prose-invert',
          'min-h-[40vh] pb-10 text-base leading-relaxed focus:outline-none',
          'prose-headings:font-semibold prose-headings:tracking-tight prose-a:text-primary',
        ),
      },
    },
  });

  return (
    <div className="flex flex-col gap-3 px-5 pt-4">
      {canEdit ? (
        <div className="flex min-h-6 items-center justify-end">
          <SaveIndicator
            status={autosave.status}
            savedAt={autosave.savedAt}
            failure={autosave.failure}
            retryScheduled={autosave.retryScheduled}
            onRetry={autosave.retry}
          />
        </div>
      ) : (
        <p className="text-muted-foreground text-xs">Only the person who recorded this, or in a Space its Owner and Contributors, can change these notes.</p>
      )}
      {typingOffer && editor ? (
        <RestoreDraftBar
          savedAt={typingOffer.updated_at}
          onRestore={() => {
            editor.commands.setContent(typingOffer.content);
            reportDraft({ title: record.title, content: editor.getHTML() });
            setOfferDismissed(true);
          }}
          onDiscard={() => {
            setOfferDismissed(true);
            mirrorForget(typingOffer.key);
          }}
        />
      ) : null}
      {autosave.status === 'conflict' ? (
        <div role="alert" className="border-destructive/40 bg-destructive/5 flex flex-wrap items-center gap-3 rounded-lg border px-3 py-2 text-[13px]">
          <span className="min-w-0 flex-1">Someone else changed these notes since you opened them. What you typed since then isn’t saved; copy it first if you need it.</span>
          <Button type="button" size="sm" variant="outline" onClick={onReload}>
            Reload
          </Button>
        </div>
      ) : null}
      {itemsNotUpdated ? (
        <p role="status" className="border-border bg-muted/40 text-muted-foreground rounded-lg border px-3 py-2 text-[13px]">
          Your edit is saved. The note is too long to update its action items.
        </p>
      ) : null}
      <EditorContent editor={editor} />
    </div>
  );
}
