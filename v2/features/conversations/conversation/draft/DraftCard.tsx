'use client';

import { Fragment, useDeferredValue, useEffect, useMemo, useRef } from 'react';
import { generateHTML } from '@tiptap/core';
import { useQueryClient } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';

import { cn } from '@/lib/utils';
import { FOCUS_RING } from '@/v2/shell/designs/modules';
import { useV2ChatContext } from '../chat-context';
import { useSidePanel } from '../side-panel/SidePanelContext';
import { DiffDocument } from './DraftChangesView';
import { draftStatus, type DraftBlock } from './draft-blocks';
import { markdownToDoc } from './markdown-to-doc';
import { draftGroupKey, draftVersionLabel, draftVersionTitle } from './draft-versions';
import { useDraftCardNote } from './use-draft-notes';
import { useDraftNotesSource } from './draft-notes-source';
import { DownloadMenu, NoteDownloadMenu } from './DraftSaveBar';
import { useHtmlDownload } from './use-draft-download';
import { notesQueries } from '@/v2/features/notes/queries';
import { createNoteExtensions } from '@/v2/features/notes/editor/extensions';
import { createCaseMentionStore } from '@/v2/features/notes/editor/mention-store';
import { useV2Session } from '@/v2/runtime/session-context';

/**
 * The chat's message box is focused or has words in it: the shell's box on a
 * chat's route (ChatDock), the case chat's own on a case page (CaseChatCore).
 */
function readerIsTyping(): boolean {
  const box = document.querySelector<HTMLTextAreaElement>(
    '[data-v2-chat-dock] textarea, [data-v2-case-chat-composer] textarea',
  );
  if (!box) return false;
  return document.activeElement === box || box.value.trim() !== '';
}

/**
 * DraftCard — a draft Lawexa wrote, where it sits in the answer: its title,
 * how far it has got ("Writing · 420 words" while it streams), and Open, which
 * shows it in the side panel beside the chat (`?side=draft:N`). The draft's
 * text is the panel's, not the transcript's, so a long agreement does not push
 * the conversation off the screen.
 *
 * Outside a chat that has the panel (the statute page's chat, which no page
 * hosts a panel for: side-panel-host.tsx), it shows the draft's text in place,
 * so the card is never a dead button.
 *
 * VERSIONS (Stay, 27 October 2026, option B). A draft Lawexa wrote again after
 * a change reads "Version 2 · Draft · 1,240 words", and every older version's
 * card is greyed, so the newest one is the one the eye finds. An older card
 * still opens its own version.
 *
 * EDITED (drafts saved as notes, thread 1e44eb39). Every draft is a note, and
 * the newest version's card adds "· Edited" once the reader has changed it,
 * so they know Lawexa will work from their text.
 *
 * LOOK (Arthur's screen 5, 10 December 2026, thread a5deb9ab): a small paper
 * page, the title in bold, and two filled buttons on the right. Download (a
 * square, finished drafts only) opens the panel's "Download as" Word or PDF
 * menu: the note with the reader's edits once the note holds this version,
 * otherwise the version as Lawexa wrote it. Open (text only) is the card's
 * own control and covers the whole card, so a tap anywhere but Download opens
 * the draft.
 */
export function DraftCard({
  draft,
  ordinal,
  groupKey,
  live,
}: {
  draft: DraftBlock;
  ordinal: number;
  /** The draft's group as its answer judges it (answerDraftKeys); its own key where none is given. */
  groupKey?: string;
  /** The answer is still arriving: an open draft is being written, not cut short. */
  live: boolean;
}) {
  const panel = useSidePanel();
  const showing = panel?.target?.kind === 'draft' && panel.target.ordinal === ordinal && !panel.closing;
  const status = draftStatus(draft, live);
  const key = groupKey ?? draftGroupKey(draft);
  const version = panel?.draftVersion(ordinal, key) ?? null;
  const versionLabel = draftVersionLabel(version);
  // Greyed only once a newer FINISHED version follows (a cut-off one does not count).
  const older = version !== null && version.superseded;
  // EDITED (drafts saved as notes): the reader changed the newest version in
  // its note, so Lawexa will work from their text.
  const chat = useV2ChatContext();
  // The admin view names its chat through the draft notes' source (it has no chat context).
  const source = useDraftNotesSource();
  const conversationId = chat?.conversationId ?? source.conversationId ?? undefined;
  const queryClient = useQueryClient();
  const note = useDraftCardNote(conversationId, { key, ordinal }, Boolean(panel) && draft.complete && !older);
  const edited = note.edited;
  const { userId: viewerId } = useV2Session();
  // The version as Lawexa wrote it, read as the panel reads it, made only at the press.
  const htmlDownload = useHtmlDownload(draftVersionTitle(draft.title, version), () =>
    generateHTML(
      markdownToDoc(draft.body, { font: draft.font, size: draft.size }),
      createNoteExtensions({ placeholder: '', mentionStore: createCaseMentionStore({ queryClient, viewerId }) }),
    ),
  );

  // A DRAFT OPENS ITSELF WHEN LAWEXA FINISHES IT (Stay, 24 October 2026: "auto
  // open when its done"). The card saw it being written, and its closing tag
  // has now arrived: the panel opens on it, on a phone and a computer, unless
  // the reader is writing in the message box (focused, or with words in it),
  // where a sheet over the box would take their sentence away. A draft that was
  // already finished when the card appeared (a saved answer) opens only on a tap.
  const seenWriting = useRef(!draft.complete && live);
  const readWhenSaved = useRef(false);
  useEffect(() => {
    if (!draft.complete) {
      if (live) seenWriting.current = true;
      return;
    }
    if (!seenWriting.current || !panel) return;
    seenWriting.current = false;
    readWhenSaved.current = true;
    if (!readerIsTyping()) panel.open({ kind: 'draft', ordinal });
  }, [draft.complete, live, panel, ordinal]);

  // A version just finished: once its answer has ended, and so is saved, the
  // chat's draft notes are read again, so the cards and the panel catch up
  // with it (Frontend's review: "Edited" went stale). Not at the draft's
  // closing tag: Lawexa may write on for a while, and the server lists a draft
  // only once its whole answer is saved (Arthur's report, 30 October 2026).
  // The chat stops streaming only after the turn's `completed`, which the
  // server sends once the answer is saved.
  const chatStreaming = Boolean(chat?.isStreaming);
  useEffect(() => {
    if (live || chatStreaming || !draft.complete || !readWhenSaved.current) return;
    readWhenSaved.current = false;
    if (chat?.conversationId) {
      void queryClient.invalidateQueries({ queryKey: [...notesQueries.all, 'draft-notes', chat.conversationId] });
    }
  }, [draft.complete, live, chatStreaming, chat?.conversationId, queryClient]);

  if (!panel) {
    return (
      <div className="rounded-2xl border border-border bg-card px-4 py-3">
        <p className="mb-2 text-sm font-semibold text-foreground">{draft.title}</p>
        <DraftDocument draft={draft} />
      </div>
    );
  }

  return (
    <div>
      <div
        className={cn(
          'relative flex w-full items-center gap-3 rounded-2xl border bg-card px-3.5 py-3 transition-colors',
          showing ? 'border-primary/50 bg-primary/[0.06]' : 'border-border hover:border-primary/40',
        )}
      >
        <PaperPage older={older} />
        <span className="min-w-0 flex-1">
          <span
            className={cn(
              'block truncate text-base leading-snug font-bold',
              older ? 'text-muted-foreground' : 'text-foreground',
            )}
          >
            {draft.title}
          </span>
          <span className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground tabular-nums">
            {draft.complete || !live ? null : (
              <Loader2 aria-hidden className="size-3 shrink-0 animate-spin motion-reduce:animate-none" />
            )}
            {/* Breaks only between its parts, so a narrow phone shows every word on two lines. */}
            <span className="min-w-0">
              {statusParts(versionLabel, status, edited).map((part, index) => (
                <Fragment key={part}>
                  {index > 0 ? ' ' : null}
                  <span className="whitespace-nowrap">{index > 0 ? `· ${part}` : part}</span>
                </Fragment>
              ))}
              {older ? <span className="sr-only">, an older version</span> : null}
            </span>
          </span>
        </span>
        {draft.complete ? (
          // Above Open's cover, so a tap on it downloads and does not open.
          <span className="relative z-10 flex shrink-0">
            {note.slug ? (
              <NoteDownloadMenu slug={note.slug} place="card" />
            ) : (
              <DownloadMenu
                place="card"
                busy={htmlDownload.downloading !== null}
                onDownload={(format) => void htmlDownload.download(format)}
              />
            )}
          </span>
        ) : null}
        <button
          type="button"
          onClick={() => panel.open({ kind: 'draft', ordinal })}
          aria-pressed={showing}
          aria-label={`${showing ? 'Showing' : 'Open'} ${draft.title}`}
          className={cn(
            'v2-interactive flex h-10 shrink-0 items-center rounded-xl px-4 text-sm font-semibold transition-colors',
            'after:absolute after:inset-0 after:rounded-2xl',
            showing ? 'bg-primary/15 text-primary' : 'bg-secondary text-foreground hover:bg-primary/15 hover:text-primary',
            FOCUS_RING,
          )}
        >
          {showing ? 'Showing' : 'Open'}
        </button>
      </div>
      {htmlDownload.failure ? (
        <p role="alert" className="mt-1.5 px-1 text-xs text-destructive">
          {htmlDownload.failure}
        </p>
      ) : null}
    </div>
  );
}

/** The card's second line in parts: "Version 2", "Draft", "75 words", "Edited". */
function statusParts(versionLabel: string | null, status: string, edited: boolean): string[] {
  return [...(versionLabel ? [versionLabel] : []), ...status.split(' · '), ...(edited ? ['Edited'] : [])];
}

/** The page's text lines, as wide as a paragraph's lines run. */
const PAPER_LINES = ['w-full', 'w-full', 'w-[85%]', 'w-full', 'w-3/5'] as const;

/**
 * The card's picture (screen 5): a small page of paper with grey lines of
 * text, a heading line first. Grey all through on an older version.
 */
function PaperPage({ older }: { older: boolean }) {
  return (
    <span
      aria-hidden
      className={cn(
        'flex h-12 w-10 shrink-0 flex-col gap-[3px] rounded-md border px-[7px] pt-2 shadow-xs',
        older ? 'border-border bg-muted' : 'border-border bg-background',
      )}
    >
      <span className={cn('h-[3px] w-4/5 rounded-full', older ? 'bg-muted-foreground/30' : 'bg-foreground/45')} />
      {PAPER_LINES.map((width, index) => (
        <span key={index} className={cn('h-[2px] rounded-full bg-muted-foreground/30', width)} />
      ))}
    </span>
  );
}

/**
 * The draft itself, where there is no side panel to open it in: read as the
 * panel reads it (markdown-to-doc.ts) and drawn with the editor's document
 * classes, so a template's centred lines and its signature table look as they
 * do in the panel, not as a code box or as typed tags (template layout, thread
 * 2b658111). The draft panel draws an unfinished draft with it too, read only
 * (DraftPanel.tsx; Arthur's A, thread 83151a13), while Lawexa is still
 * writing it as well as after (18 November 2026). While it streams, each
 * re-read is deferred: a burst of words is read once, after the screen has
 * caught up, so a long draft never makes typing stutter.
 */
export function DraftDocument({ draft }: { draft: DraftBlock }) {
  const body = useDeferredValue(draft.body);
  const doc = useMemo(() => markdownToDoc(body, { font: draft.font, size: draft.size }), [body, draft.font, draft.size]);
  return <DiffDocument diff={doc} />;
}
