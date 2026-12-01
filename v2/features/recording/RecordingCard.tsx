'use client';

import { FileText, Mic } from 'lucide-react';

import { cn } from '@/lib/utils';
import { formatFileSize } from '@/lib/utils/format-bytes';
import type { RecordingMessageMeta } from '@/types/recording';
import { useOpenFileInNewTab } from '@/v2/features/channels/feed/use-file-url';
import { FOCUS_RING } from '@/v2/shell/designs/modules';
import { RecordingControls, useRecordingAudio } from './recording-player';
import { useHeldItemsSource } from '@/v2/features/conversations/conversation/held-items-source';

/**
 * A recording where it was posted (thread ac47b1df; the card in the design
 * Stay OK'd on 20 November 2026): the player, then the transcript as a Word
 * document with how many speakers. The audio's address is signed for ten
 * minutes, so it is read when the person presses play, not when the card shows.
 */
export function RecordingCard({ recording }: { recording: RecordingMessageMeta }) {
  const player = useRecordingAudio();
  const openInTab = useOpenFileInNewTab();
  const duration = recording.duration_seconds ?? 0;
  const title = (recording.audio_file?.name ?? 'Recording').replace(/\.[a-z0-9]+$/i, '');

  // The owner's route, or the admin view's read of a recording its chat holds (held-items-source.ts).
  const held = useHeldItemsSource();
  const play = () => player.toggle(recording.recording_uuid, async () => (await held.recording(recording.recording_uuid)).data?.audio_url);

  const transcript = recording.transcript_file;
  const speakers = recording.speaker_count;

  return (
    <div className="w-[min(22rem,100%)] overflow-hidden rounded-2xl border border-border/80 bg-card text-left shadow-[0_4px_14px_-10px_rgba(0,0,0,0.35)]">
      <div className="px-3.5 pt-3.5 pb-3">
        <RecordingControls
          player={player}
          recordingKey={recording.recording_uuid}
          title={title}
          durationSeconds={duration}
          disabled={!recording.audio_file}
          onToggle={() => void play()}
          heading={
            <span className="flex items-center gap-1.5 text-[13px] font-medium text-foreground">
              <Mic aria-hidden className="size-3.5 shrink-0 text-primary" />
              <span className="truncate">{title}</span>
            </span>
          }
        />
        {player.element}
      </div>
      {transcript ? (
        <button
          type="button"
          onClick={() => (openInTab.ready ? openInTab.save() : openInTab.open(transcript.id, { name: transcript.name }))}
          disabled={openInTab.opening}
          className={cn(
            'v2-interactive flex w-full items-center gap-2.5 border-t border-border/70 bg-muted/40 px-3.5 py-2.5 text-left transition-colors hover:bg-muted',
            FOCUS_RING,
          )}
        >
          <FileText aria-hidden className="size-4 shrink-0 text-blue-600 dark:text-blue-400" />
          <span className="min-w-0 flex-1">
            <span className="block text-[13px] font-medium text-foreground">Transcript</span>
            <span className="block text-[11px] text-muted-foreground">
              {speakers ? `${speakers} ${speakers === 1 ? 'speaker' : 'speakers'} · ` : ''}Word document · {formatFileSize(transcript.size)}
            </span>
          </span>
          <span className="text-xs font-medium text-primary">
            {openInTab.opening ? 'Opening…' : openInTab.ready ? 'Save' : 'Open'}
          </span>
        </button>
      ) : null}
    </div>
  );
}
