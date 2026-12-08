'use client';

import { useState } from 'react';
import { AlertTriangle, AudioLines, Check, Loader2, Mic, MonitorSpeaker, Square } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Popover, PopoverContent, PopoverDescription, PopoverHeader, PopoverTitle, PopoverTrigger } from '@/components/ui/popover';
import { PromptInputAction } from '@/components/ui/prompt-input';
import { cn } from '@/lib/utils';
import { FOCUS_RING } from '@/v2/shell/designs/modules';
import { COMPOSER_ACTION } from '@/v2/features/channels/composer/ChatComposerShell';
import { LevelMeter } from './RecorderPanel';
import type { RecorderController, RecorderState } from './recorder-controller';
import { clock, startProblemLine } from './recording-model';

/**
 * Take Notes (Arthur's spec, thread e425b882, 8 December 2026; entry point
 * changed in message 88c1f9ec): it opens from the audio icon (the sound-wave
 * mark staff record meetings with in channels). The microphone stays with
 * dictation. Its menu has one action, Start Listening, and one choice:
 * "Connect to a virtual meeting" shares a browser tab's audio; without it
 * Lawexa listens through the microphone.
 *
 * `place` picks the trigger: in a chat it sits in the PromptInput row with
 * that row's tooltip; in a channel or thread it is one of the box's own
 * actions (the button that said "Record a meeting"), and the notes post there.
 * Start Listening opens the existing consent step (`RecordingConsent`, which
 * the chat and channel boxes render, as on live), and its Start recording
 * button starts the recording.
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

  const inChannel = place === 'channel';

  const startListening = () => {
    recorder.ask();
    recorder.chooseSource(virtual ? 'call' : 'room');
    setOpen(false);
  };

  const icon = starting ? (
    <Loader2 className="size-4 animate-spin motion-reduce:animate-none" />
  ) : (
    <AudioLines className="size-4" />
  );

  return (
    <Popover open={open} onOpenChange={setOpen}>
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
            {inChannel
              ? 'Lawexa listens while everyone keeps talking here. When you stop, the transcript, a summary and the action items are posted in this channel.'
              : 'Lawexa listens and keeps chatting with you. When you stop, the transcript, a summary and the action items appear in this chat.'}
          </PopoverDescription>
        </PopoverHeader>

        <label className="v2-interactive hover:bg-secondary/60 flex cursor-pointer items-start gap-3 rounded-xl border px-3 py-2.5">
          <Checkbox checked={virtual} onCheckedChange={(next) => setVirtual(next === true)} className="mt-0.5" />
          <span className="flex flex-col gap-0.5">
            <span className="text-foreground text-[14px] font-medium">Connect to a virtual meeting</span>
            {virtual ? (
              <span className="text-muted-foreground text-[12.5px] leading-snug">Choose your meeting tab to share its audio</span>
            ) : null}
          </span>
        </label>

        {state.problem ? (
          <p role="alert" className="bg-destructive/10 text-destructive flex items-start gap-2 rounded-xl px-3 py-2.5 text-[13px] leading-snug">
            <AlertTriangle aria-hidden className="mt-px size-4 shrink-0" />
            {startProblemLine(state.problem.kind, state.problem.message)}
          </p>
        ) : null}

        <div className="flex flex-col gap-2">
          <Button type="button" className="w-full gap-2" onClick={startListening} disabled={starting}>
            {virtual ? <MonitorSpeaker className="size-4" /> : <Mic className="size-4" />}
            Start Listening
          </Button>
          <p className="text-muted-foreground text-center text-xs">Tell everyone that Lawexa is taking notes.</p>
        </div>
      </PopoverContent>
    </Popover>
  );
}

/**
 * The listening state: one compact bar above the message box, which stays
 * open so the person keeps chatting with Lawexa while it listens.
 */
export function ListeningBar({ state, recorder }: { state: RecorderState; recorder: RecorderController }) {
  const { phase } = state;
  if (phase !== 'live' && phase !== 'stopping' && phase !== 'finalising') return null;
  const finishing = phase !== 'live';
  const done = phase === 'finalising' && state.stage === 'done';

  return (
    <section
      aria-label="Taking notes"
      className="bg-background mb-2 flex items-center gap-3 rounded-2xl border py-1.5 pr-1.5 pl-3.5 text-[13px]"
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
      <span className="text-foreground shrink-0 font-medium whitespace-nowrap">
        {done ? 'Notes ready' : finishing ? 'Writing your notes' : 'Taking notes'}
      </span>
      <span className="text-muted-foreground shrink-0 tabular-nums">{clock(state.elapsed)}</span>
      {finishing ? null : (
        <span className="text-muted-foreground hidden items-center gap-1.5 text-xs sm:flex">
          {state.source === 'call' ? <MonitorSpeaker aria-hidden className="size-3.5" /> : <Mic aria-hidden className="size-3.5" />}
          {state.source === 'call' ? 'Meeting tab' : 'Microphone'}
        </span>
      )}
      {finishing ? null : <LevelMeter levels={state.levels} bars={16} className="ml-auto" />}
      {finishing ? (
        <span className="ml-auto" />
      ) : (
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
