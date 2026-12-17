'use client';

import { useEffect, useId, useRef, useState } from 'react';
import Link from 'next/link';
import { Check, ChevronRight, FileText, KanbanSquare, Loader2, NotebookPen, Play, Sparkles } from 'lucide-react';

import { cn } from '@/lib/utils';
import type { RecordingActionItem, RecordingLiveNotes, RecordingMessageMeta, RecordingNotes, RecordingSuggestion } from '@/types/recording';
import { useOpenFileInNewTab } from '@/v2/features/channels/feed/use-file-url';
import { FOCUS_RING } from '@/v2/shell/designs/modules';
import { useDrawsAsNotes } from './live-notes-store';
import { RecordingCard } from './RecordingCard';
import { recordingNotesView } from './recording-notes-model';
import { AddToBoardDialog } from './AddToBoardDialog';
import { useRecordingNotesHost, type RecordingNotesHost } from './notes-host';
import {
  SUGGESTION_GUARD_MS,
  boardItemState,
  dueLabel,
  localDay,
  suggestionState,
  visibleSuggestions,
} from './recording-notes-actions';

/**
 * A recording's message as notes (Arthur's spec f1204b64, 9 December 2026).
 * Posted at Start, it fills in: "Noted so far" while Lawexa listens (no
 * speaker names), "Lawexa is writing your notes" after Stop, then "Notes:
 * {topic}" with the summary and action items first and the transcript and
 * the recording folded into two rows below. In a Space every member of the
 * channel sees the same message move. A message from before live notes has
 * no stage and keeps the recording's card as it was.
 *
 * The notes come from the message only: each move is a broadcast that says
 * they moved, and the page reads the message again (Backend cb99dea6).
 */
export function RecordingNotesCard({ recording }: { recording: RecordingMessageMeta }) {
  const moved = useDrawsAsNotes(recording);
  const view = recordingNotesView(recording, recording.live_notes ?? null, recording.notes ?? null, moved);

  const host = useRecordingNotesHost();
  if (view.kind === 'card') return <RecordingCard recording={recording} />;
  // Tap to edit (the draft card's pattern): only the finished notes, and only
  // where the page can open the note. Live notes stay read only ("Noted so far").
  const note = view.kind === 'final' && host ? (view.notes.note ?? null) : null;
  const edited = view.kind === 'final' && view.notes.note?.edited_at ? 'Edited' : null;
  const subtitle = [view.subtitle, edited].filter(Boolean).join(' · ') || null;
  const openNote = note && host ? () => host.openNote(note) : null;

  return (
    <div className="bg-card border-border/80 w-[min(34rem,100%)] overflow-hidden rounded-2xl border text-left shadow-[0_4px_14px_-10px_rgba(0,0,0,0.35)]">
      <div
        // The whole notes area opens the note on a tap or click; the title is
        // the real button for the keyboard and screen readers. A tap on a
        // control inside (Add to board) does not open it.
        onClick={openNote ? (event) => (insideControl(event.target) ? undefined : openNote()) : undefined}
        className={cn(
          'flex flex-col gap-3 px-4 pt-4 pb-3.5 text-[14px] leading-relaxed',
          openNote && 'hover:bg-muted/40 cursor-pointer transition-colors motion-reduce:transition-none',
        )}
      >
        <header className="flex items-center gap-2.5">
          <span aria-hidden className="bg-primary/10 text-primary flex size-8 shrink-0 items-center justify-center rounded-lg">
            {view.kind === 'writing' ? (
              <Loader2 className="size-4 animate-spin motion-reduce:animate-none" />
            ) : (
              <NotebookPen className="size-4" />
            )}
          </span>
          <span className="min-w-0">
            {openNote && note ? (
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation();
                  openNote();
                }}
                aria-label={note.can_edit ? `Edit ${view.title}` : `Open ${view.title}`}
                className={cn('text-foreground block rounded-sm text-left text-[15px] font-semibold leading-snug', FOCUS_RING)}
              >
                {view.title}
              </button>
            ) : (
              <span className="text-foreground block text-[15px] font-semibold leading-snug">{view.title}</span>
            )}
            {subtitle ? <span className="text-muted-foreground block text-xs">{subtitle}</span> : null}
          </span>
        </header>

        {view.kind === 'final' ? (
          <FinalNotes notes={view.notes} recordingUuid={recording.recording_uuid} />
        ) : (
          <LiveNotes live={recording.live_notes ?? null} listening={view.kind === 'live'} />
        )}
        {view.kind === 'failed' && view.error ? <p className="text-destructive text-[13px]">{view.error}</p> : null}
      </div>

      {view.kind === 'final' && host ? <Suggestions notes={view.notes} recordingUuid={recording.recording_uuid} host={host} /> : null}
      {view.kind === 'final' || view.kind === 'failed' ? <FoldedFiles recording={recording} /> : null}
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-1">
      <h4 className="text-foreground text-[13px] font-semibold">{title}</h4>
      {children}
    </section>
  );
}

function Lines({ items }: { items: readonly React.ReactNode[] }) {
  return (
    <ul className="text-foreground list-disc space-y-0.5 pl-5 marker:text-muted-foreground">
      {items.map((item, index) => (
        <li key={index}>{item}</li>
      ))}
    </ul>
  );
}

function LiveNotes({ live, listening }: { live: RecordingLiveNotes | null; listening: boolean }) {
  const empty = !live || (!live.summary && live.key_points.length + live.decisions.length + live.action_items.length === 0);
  if (empty) {
    return (
      <p className="text-muted-foreground text-[13px]">
        {listening ? 'Lawexa is listening. Notes appear here as the discussion goes on.' : 'Nothing was noted before Stop.'}
      </p>
    );
  }
  return (
    <>
      {live.summary ? <Section title="Summary"><p className="text-foreground">{live.summary}</p></Section> : null}
      {live.key_points.length > 0 ? <Section title="Key points"><Lines items={live.key_points} /></Section> : null}
      {live.decisions.length > 0 ? <Section title="Decisions"><Lines items={live.decisions} /></Section> : null}
      {live.action_items.length > 0 ? <Section title="Action items"><Lines items={live.action_items} /></Section> : null}
    </>
  );
}

/** A click that lands on a control inside the notes (a button or link) is that control's, not a tap to edit. */
function insideControl(target: EventTarget): boolean {
  return target instanceof Element && target.closest('button, a, [role="dialog"]') !== null;
}

function FinalNotes({ notes, recordingUuid }: { notes: RecordingNotes; recordingUuid: string }) {
  return (
    <>
      {notes.summary ? <Section title="Summary"><p className="text-foreground">{notes.summary}</p></Section> : null}
      {notes.action_items.length > 0 ? (
        <Section title="Action items">
          <ul className="text-foreground list-disc space-y-1 pl-5 marker:text-muted-foreground">
            {notes.action_items.map((item, index) => (
              <ActionItemRow key={item.id ?? index} item={item} recordingUuid={recordingUuid} />
            ))}
          </ul>
        </Section>
      ) : null}
      {notes.key_points.length > 0 ? <Section title="Key points"><Lines items={notes.key_points} /></Section> : null}
      {notes.decisions.length > 0 ? <Section title="Decisions"><Lines items={notes.decisions} /></Section> : null}
    </>
  );
}

/**
 * "Kemi: send the draft · by 15 Dec", and in a Space a quiet "Add to board"
 * that opens the owner check before any task is made, or "On the board" once
 * it was added.
 */
function ActionItemRow({ item, recordingUuid }: { item: RecordingActionItem; recordingUuid: string }) {
  const host = useRecordingNotesHost();
  const [confirming, setConfirming] = useState(false);
  // The task this reader just made, until the notes update names it.
  const [addedTask, setAddedTask] = useState<string | null>(null);
  // The reader's own date, read once when the row mounts, so "this year" needs no clock in render.
  const [today] = useState(() => localDay(new Date()));
  const due = dueLabel(item.due_date, today);
  const shown = boardItemState(item, !!host?.space);
  const board = shown.kind === 'add' && addedTask ? { kind: 'on-board' as const, taskUuid: addedTask } : shown;

  return (
    <li>
      <span className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
        <span className="min-w-0">
          {item.owner ? <span className="font-semibold">{item.owner}:</span> : null} {item.text}
          {due ? <span className="text-muted-foreground"> · {due}</span> : null}
        </span>
        {board.kind === 'add' && host?.space ? (
          <button
            type="button"
            onClick={() => setConfirming(true)}
            className={cn(
              'v2-interactive text-muted-foreground hover:text-foreground hover:bg-muted inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium',
              FOCUS_RING,
            )}
          >
            <KanbanSquare aria-hidden className="size-3.5" />
            Add to board
          </button>
        ) : board.kind === 'on-board' ? (
          <span className="text-muted-foreground inline-flex items-center gap-1 text-xs">
            <Check aria-hidden className="size-3.5" />
            On the board
          </span>
        ) : null}
      </span>
      {confirming && host?.space ? (
        // React carries a click inside the dialog (a portal) up to the notes
        // area, which would open the note: it stops here.
        <span onClick={(event) => event.stopPropagation()}>
        <AddToBoardDialog
          item={item}
          recordingUuid={recordingUuid}
          space={host.space}
          onClose={() => setConfirming(false)}
          onAdded={setAddedTask}
        />
        </span>
      ) : null}
    </li>
  );
}

/**
 * What Lawexa can do next, after the notes and apart from people's action
 * items (Arthur, 11 December 2026). A tap sends at once; for a few seconds
 * the button waits, so a double tap sends once. Once Lawexa answered, it shows
 * as done with a link to the answer, and a tap runs it again.
 */
function Suggestions({ notes, recordingUuid, host }: { notes: RecordingNotes; recordingUuid: string; host: RecordingNotesHost }) {
  const suggestions = visibleSuggestions(notes);
  if (suggestions.length === 0) return null;
  return (
    <section className="border-border/70 flex flex-col gap-2 border-t px-4 pt-3 pb-3.5">
      <h4 className="text-foreground text-[13px] font-semibold">Suggested actions</h4>
      <div className="flex flex-wrap gap-2">
        {suggestions.map((suggestion) => (
          <SuggestionButton key={suggestion.id} suggestion={suggestion} recordingUuid={recordingUuid} host={host} />
        ))}
      </div>
    </section>
  );
}

function SuggestionButton({
  suggestion,
  recordingUuid,
  host,
}: {
  suggestion: RecordingSuggestion;
  recordingUuid: string;
  host: RecordingNotesHost;
}) {
  const [tappedAt, setTappedAt] = useState<number | null>(null);
  const [now, setNow] = useState(0);
  // The tap's send has not settled: a slow send or a long answer keeps the
  // guard on past its 5 s, so a second tap cannot send the prompt twice.
  const [pending, setPending] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  const guardTimer = useRef<number | null>(null);
  const state = suggestionState(suggestion, tappedAt, now, pending);

  useEffect(
    () => () => {
      if (guardTimer.current !== null) window.clearTimeout(guardTimer.current);
    },
    [],
  );

  const run = () => {
    if (state.kind === 'sending') return;
    const at = Date.now();
    setTappedAt(at);
    setNow(at);
    setPending(true);
    setRefusal(null);
    void host
      .sendSuggestion(suggestion, recordingUuid)
      .then(setRefusal, () => setRefusal(null))
      .finally(() => setPending(false));
    // Re-read the guard once it has run out, so the button comes back.
    if (guardTimer.current !== null) window.clearTimeout(guardTimer.current);
    guardTimer.current = window.setTimeout(() => {
      guardTimer.current = null;
      setNow(Date.now());
    }, SUGGESTION_GUARD_MS);
  };

  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <button
        type="button"
        onClick={run}
        aria-disabled={state.kind === 'sending'}
        className={cn(
          'v2-interactive border-border text-foreground hover:bg-muted inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium',
          state.kind === 'sending' && 'opacity-60',
          FOCUS_RING,
        )}
      >
        {state.kind === 'sending' ? (
          <Loader2 aria-hidden className="size-3.5 animate-spin motion-reduce:animate-none" />
        ) : state.kind === 'done' ? (
          <Check aria-hidden className="text-primary size-3.5" />
        ) : (
          <Sparkles aria-hidden className="text-primary size-3.5" />
        )}
        {suggestion.label}
      </button>
      {state.kind === 'done' ? (
        <button
          type="button"
          onClick={() => host.showAnswer(state.answerRef)}
          className={cn('text-muted-foreground hover:text-foreground rounded-sm text-xs underline underline-offset-2', FOCUS_RING)}
        >
          See answer
        </button>
      ) : null}
      {refusal ? (
        <span role="alert" className="text-destructive basis-full text-xs">
          {refusal}
        </span>
      ) : null}
    </span>
  );
}

const TRANSCRIPT_BUTTON = cn('v2-interactive border-border text-foreground hover:bg-muted rounded-full border px-3 py-1.5 text-xs font-medium', FOCUS_RING);

/**
 * The transcript and the recording, folded: each row opens in place. The
 * transcript opens in Lawexa's Note view when the server made it a note
 * (Arthur, 16 December 2026), else as the Word file in a new tab.
 */
function FoldedFiles({ recording }: { recording: RecordingMessageMeta }) {
  const [openRow, setOpenRow] = useState<'transcript' | 'recording' | null>(null);
  const openInTab = useOpenFileInNewTab();
  const transcriptId = useId();
  const recordingId = useId();
  const transcript = recording.transcript_file;
  const transcriptNote = recording.transcript_note ?? null;
  const toggle = (row: 'transcript' | 'recording') => setOpenRow((current) => (current === row ? null : row));
  const minutes = recording.duration_seconds ? `${Math.max(1, Math.round(recording.duration_seconds / 60))} min` : null;

  return (
    <div className="border-border/70 border-t">
      {transcript || transcriptNote ? (
        <>
          <FoldRow
            icon={<FileText aria-hidden className="size-4" />}
            label="Full transcript"
            detail={
              recording.speaker_count
                ? `${recording.speaker_count} ${recording.speaker_count === 1 ? 'speaker' : 'speakers'}`
                : transcriptNote
                  ? null
                  : 'Word document'
            }
            open={openRow === 'transcript'}
            controls={transcriptId}
            onToggle={() => toggle('transcript')}
          />
          {openRow === 'transcript' ? (
            <div id={transcriptId} className="px-4 pb-3">
              {transcriptNote ? (
                <Link href={`/notes/${encodeURIComponent(transcriptNote.slug)}`} className={cn(TRANSCRIPT_BUTTON, 'inline-block')}>
                  Open the transcript
                </Link>
              ) : transcript ? (
                <button
                  type="button"
                  onClick={() => (openInTab.ready ? openInTab.save() : openInTab.open(transcript.id, { name: transcript.name }))}
                  disabled={openInTab.opening}
                  className={TRANSCRIPT_BUTTON}
                >
                  {openInTab.opening ? 'Opening…' : openInTab.ready ? 'Save the transcript' : 'Open the transcript'}
                </button>
              ) : null}
            </div>
          ) : null}
        </>
      ) : null}
      {recording.audio_file ? (
        <>
          <FoldRow
            icon={<Play aria-hidden className="size-4" />}
            label="Recording"
            detail={minutes}
            open={openRow === 'recording'}
            controls={recordingId}
            onToggle={() => toggle('recording')}
          />
          {openRow === 'recording' ? (
            <div id={recordingId} className="px-4 pb-3.5">
              <RecordingCard recording={{ ...recording, transcript_file: null }} />
            </div>
          ) : null}
        </>
      ) : null}
    </div>
  );
}

function FoldRow({
  icon,
  label,
  detail,
  open,
  controls,
  onToggle,
}: {
  icon: React.ReactNode;
  label: string;
  detail: string | null;
  open: boolean;
  controls: string;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      aria-expanded={open}
      aria-controls={controls}
      onClick={onToggle}
      className={cn('v2-interactive hover:bg-muted/60 text-foreground flex w-full items-center gap-2.5 px-4 py-2.5 text-left text-[13.5px] transition-colors', FOCUS_RING)}
    >
      <span className="text-muted-foreground">{icon}</span>
      <span className="flex-1 font-medium">{label}</span>
      {detail ? <span className="text-muted-foreground text-xs">{detail}</span> : null}
      <ChevronRight aria-hidden className={cn('text-muted-foreground size-4 transition-transform motion-reduce:transition-none', open && 'rotate-90')} />
    </button>
  );
}
