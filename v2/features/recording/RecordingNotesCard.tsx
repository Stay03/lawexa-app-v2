'use client';

import { useId, useState } from 'react';
import { ChevronRight, FileText, Loader2, NotebookPen, Play } from 'lucide-react';

import { cn } from '@/lib/utils';
import type { RecordingLiveNotes, RecordingMessageMeta, RecordingNotes } from '@/types/recording';
import { useOpenFileInNewTab } from '@/v2/features/channels/feed/use-file-url';
import { FOCUS_RING } from '@/v2/shell/designs/modules';
import { useRecordingNotes } from './live-notes-store';
import { RecordingCard } from './RecordingCard';
import { recordingNotesView } from './recording-notes-model';

/**
 * A recording's message as notes (Arthur's spec f1204b64, 9 December 2026).
 * Posted at Start, it fills in: "Noted so far" while Lawexa listens (no
 * speaker names), "Lawexa is writing your notes" after Stop, then "Notes:
 * {topic}" with the summary and action items first and the transcript and
 * the recording folded into two rows below. In a Space every member of the
 * channel sees the same message move. A message from before live notes has
 * no stage and keeps the recording's card as it was.
 */
export function RecordingNotesCard({ recording }: { recording: RecordingMessageMeta }) {
  const { live, notes } = useRecordingNotes(recording.recording_uuid, recording);
  const view = recordingNotesView(recording, live, notes);

  if (view.kind === 'card') return <RecordingCard recording={recording} />;

  return (
    <div className="bg-card border-border/80 w-[min(34rem,100%)] overflow-hidden rounded-2xl border text-left shadow-[0_4px_14px_-10px_rgba(0,0,0,0.35)]">
      <div className="flex flex-col gap-3 px-4 pt-4 pb-3.5 text-[14px] leading-relaxed">
        <header className="flex items-center gap-2.5">
          <span aria-hidden className="bg-primary/10 text-primary flex size-8 shrink-0 items-center justify-center rounded-lg">
            {view.kind === 'writing' ? (
              <Loader2 className="size-4 animate-spin motion-reduce:animate-none" />
            ) : (
              <NotebookPen className="size-4" />
            )}
          </span>
          <span className="min-w-0">
            <span className="text-foreground block text-[15px] font-semibold leading-snug">{view.title}</span>
            {view.subtitle ? <span className="text-muted-foreground block text-xs">{view.subtitle}</span> : null}
          </span>
        </header>

        {view.kind === 'final' ? <FinalNotes notes={view.notes} /> : <LiveNotes live={live} listening={view.kind === 'live'} />}
        {view.kind === 'failed' && view.error ? <p className="text-destructive text-[13px]">{view.error}</p> : null}
      </div>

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

function FinalNotes({ notes }: { notes: RecordingNotes }) {
  return (
    <>
      {notes.summary ? <Section title="Summary"><p className="text-foreground">{notes.summary}</p></Section> : null}
      {notes.action_items.length > 0 ? (
        <Section title="Action items">
          <Lines
            items={notes.action_items.map((item) =>
              item.owner ? (
                <>
                  <span className="font-semibold">{item.owner}:</span> {item.text}
                </>
              ) : (
                item.text
              ),
            )}
          />
        </Section>
      ) : null}
      {notes.key_points.length > 0 ? <Section title="Key points"><Lines items={notes.key_points} /></Section> : null}
      {notes.decisions.length > 0 ? <Section title="Decisions"><Lines items={notes.decisions} /></Section> : null}
    </>
  );
}

/** The transcript and the recording, folded: each row opens in place. */
function FoldedFiles({ recording }: { recording: RecordingMessageMeta }) {
  const [openRow, setOpenRow] = useState<'transcript' | 'recording' | null>(null);
  const openInTab = useOpenFileInNewTab();
  const transcriptId = useId();
  const recordingId = useId();
  const transcript = recording.transcript_file;
  const toggle = (row: 'transcript' | 'recording') => setOpenRow((current) => (current === row ? null : row));
  const minutes = recording.duration_seconds ? `${Math.max(1, Math.round(recording.duration_seconds / 60))} min` : null;

  return (
    <div className="border-border/70 border-t">
      {transcript ? (
        <>
          <FoldRow
            icon={<FileText aria-hidden className="size-4" />}
            label="Full transcript"
            detail={recording.speaker_count ? `${recording.speaker_count} ${recording.speaker_count === 1 ? 'speaker' : 'speakers'}` : 'Word document'}
            open={openRow === 'transcript'}
            controls={transcriptId}
            onToggle={() => toggle('transcript')}
          />
          {openRow === 'transcript' ? (
            <div id={transcriptId} className="px-4 pb-3">
              <button
                type="button"
                onClick={() => (openInTab.ready ? openInTab.save() : openInTab.open(transcript.id, { name: transcript.name }))}
                disabled={openInTab.opening}
                className={cn('v2-interactive border-border text-foreground hover:bg-muted rounded-full border px-3 py-1.5 text-xs font-medium', FOCUS_RING)}
              >
                {openInTab.opening ? 'Opening…' : openInTab.ready ? 'Save the transcript' : 'Open the transcript'}
              </button>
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
