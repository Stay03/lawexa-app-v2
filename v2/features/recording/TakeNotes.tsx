'use client';

import { useState } from 'react';
import { AlertTriangle, Check, Loader2, NotebookPen, Square } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Popover, PopoverContent, PopoverDescription, PopoverHeader, PopoverTitle, PopoverTrigger } from '@/components/ui/popover';
import { PromptInputAction } from '@/components/ui/prompt-input';
import { cn } from '@/lib/utils';
import { FOCUS_RING } from '@/v2/shell/designs/modules';
import { COMPOSER_ACTION } from '@/v2/features/channels/composer/ChatComposerShell';
import type { RecorderController, RecorderState } from './recorder-controller';
import { clock, startProblemLine } from './recording-model';

/**
 * Take Notes (Arthur's spec, thread e425b882; settled in f1204b64, 9 December
 * 2026). One icon everywhere, the notebook with a pen: the chat and channel
 * boxes' button, Start Listening and the listening bar. The microphone stays
 * with dictation.
 *
 * There is no consent screen. The menu says Lawexa will take notes and asks
 * the person to tell everyone, and Start Listening starts in the same click:
 * the microphone, or with "I'm in a virtual meeting" the browser's tab window,
 * where the person picks the meeting tab and turns on its audio. If they
 * cancel that window or share without sound, the menu opens again with what
 * went wrong and Try again.
 *
 * `place` picks the trigger: in a chat it sits in the PromptInput row with
 * that row's tooltip; in a channel or thread it is one of the box's own
 * actions, and the notes post there.
 */
export function TakeNotesButton({
  state,
  recorder,
  disabled = false,
  place = 'chat',
  defaultOpen = false,
}: {
  state: RecorderState;
  recorder: RecorderController;
  disabled?: boolean;
  place?: 'chat' | 'channel';
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const [virtual, setVirtual] = useState(false);
  const starting = state.phase === 'starting';
  // A start that failed (tab window cancelled, no sound, no microphone) opens the menu again with the reason.
  const failed = state.phase === 'problem';
  const shown = open || failed;

  const inChannel = place === 'channel';

  const startListening = () => {
    setOpen(false);
    recorder.begin(virtual ? 'call' : 'room');
  };

  const onOpenChange = (next: boolean) => {
    // Closing the menu after a failed start lets the problem go.
    if (!next && failed) recorder.cancel();
    setOpen(next);
  };

  const icon = starting ? (
    <Loader2 className="size-4 animate-spin motion-reduce:animate-none" />
  ) : (
    <NotebookPen className="size-4" />
  );

  return (
    <Popover open={shown} onOpenChange={onOpenChange}>
      {inChannel ? (
        <PopoverTrigger asChild>
          <button
            type="button"
            aria-label="Take Notes"
            title="Take Notes"
            disabled={disabled || starting}
            className={cn(COMPOSER_ACTION, 'aria-expanded:bg-primary/10 aria-expanded:text-primary disabled:opacity-50')}
          >
            {icon}
          </button>
        </PopoverTrigger>
      ) : (
        <PromptInputAction tooltip="Take Notes">
          <PopoverTrigger asChild>
            <button
              type="button"
              aria-label="Take Notes"
              disabled={disabled || starting}
              className="v2-interactive text-muted-foreground hover:text-foreground hover:bg-secondary focus-visible:ring-ring flex size-8 shrink-0 items-center justify-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 disabled:cursor-not-allowed disabled:opacity-50 aria-expanded:bg-primary/10 aria-expanded:text-primary"
            >
              {icon}
            </button>
          </PopoverTrigger>
        </PromptInputAction>
      )}
      {/* A click inside must not reach the message box (a portal still bubbles to it), as the + menu stops it. */}
      <PopoverContent
        align={inChannel ? 'start' : 'end'}
        side="top"
        sideOffset={inChannel ? 12 : 52}
        className="w-80 gap-4"
        onClick={(event) => event.stopPropagation()}
      >
        <PopoverHeader>
          <PopoverTitle className="text-[15px] font-semibold">Take Notes</PopoverTitle>
          <PopoverDescription className="text-[13px] leading-relaxed">
            Lawexa captures your discussion and prepares a transcript, summary and action items when you stop.
          </PopoverDescription>
        </PopoverHeader>

        <label className="v2-interactive hover:bg-secondary/60 flex cursor-pointer items-start gap-3 rounded-xl border px-3 py-2.5">
          <Checkbox checked={virtual} onCheckedChange={(next) => setVirtual(next === true)} className="mt-0.5" />
          <span className="flex flex-col gap-0.5">
            <span className="text-foreground text-[14px] font-medium">I&rsquo;m in a virtual meeting</span>
            {virtual ? (
              <span className="text-muted-foreground text-[12.5px] leading-snug">
                When you click Start Listening, your browser asks which tab to share. Pick your meeting tab and turn on
                &ldquo;Also share tab audio&rdquo;.
              </span>
            ) : null}
          </span>
        </label>

        {state.problem ? (
          <p role="alert" className="bg-destructive/10 text-destructive flex items-start gap-2 rounded-xl px-3 py-2.5 text-[13px] leading-snug">
            <AlertTriangle aria-hidden className="mt-px size-4 shrink-0" />
            {startProblemLine(state.problem.kind, state.problem.message)}
          </p>
        ) : null}

        {failed ? null : (
          <p className="text-muted-foreground text-[12.5px] leading-snug">
            Lawexa will take notes on this meeting. Let everyone know you&rsquo;re recording.
          </p>
        )}

        <Button type="button" className="w-full gap-2" onClick={startListening} disabled={starting}>
          <NotebookPen className="size-4" />
          {failed ? 'Try again' : 'Start Listening'}
        </Button>
      </PopoverContent>
    </Popover>
  );
}

/**
 * The listening state: one bar above the message box, which stays open so the
 * person keeps chatting while Lawexa listens. Arthur cut it to what the person
 * needs (f1204b64): the red recording-now dot, the notebook, "Lawexa is taking
 * notes", how long, and Stop. No source, no sound level.
 */
export function ListeningBar({ state, recorder }: { state: RecorderState; recorder: RecorderController }) {
  const { phase } = state;
  if (phase !== 'live' && phase !== 'stopping' && phase !== 'finalising') return null;
  const finishing = phase !== 'live';
  const done = phase === 'finalising' && state.stage === 'done';

  return (
    <section
      aria-label="Taking notes"
      className="bg-background mb-2 flex items-center gap-2.5 rounded-2xl border py-1.5 pr-1.5 pl-3.5 text-[13px]"
    >
      {finishing ? (
        done ? (
          <Check aria-hidden className="text-primary size-3.5 shrink-0" />
        ) : (
          <Loader2 aria-hidden className="text-primary size-3.5 shrink-0 animate-spin motion-reduce:animate-none" />
        )
      ) : (
        <span aria-hidden className="relative flex size-2 shrink-0">
          <span className="absolute inline-flex size-full rounded-full bg-red-500/60 motion-safe:animate-ping" />
          <span className="relative inline-flex size-2 rounded-full bg-red-500" />
        </span>
      )}
      <NotebookPen aria-hidden className="text-primary size-4 shrink-0" />
      <span className="text-foreground min-w-0 flex-1 truncate font-medium">
        {done ? 'Notes ready' : finishing ? 'Lawexa is writing your notes' : 'Lawexa is taking notes'}
      </span>
      <span className="text-muted-foreground shrink-0 tabular-nums">{clock(state.elapsed)}</span>
      {finishing ? null : (
        <button
          type="button"
          onClick={() => void recorder.stop()}
          className={cn(
            'v2-interactive flex h-8 shrink-0 items-center gap-1.5 rounded-full bg-red-600 px-3 text-xs font-medium text-white transition-colors hover:bg-red-600/90',
            FOCUS_RING,
          )}
        >
          <Square aria-hidden className="size-3 rounded-[2px] fill-current" />
          Stop
        </button>
      )}
    </section>
  );
}
