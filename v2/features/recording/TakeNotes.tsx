'use client';

import { useState } from 'react';
import { AlertTriangle, Check, Loader2, Mic, MonitorSpeaker, Square } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Popover, PopoverContent, PopoverDescription, PopoverHeader, PopoverTitle, PopoverTrigger } from '@/components/ui/popover';
import { PromptInputAction } from '@/components/ui/prompt-input';
import { cn } from '@/lib/utils';
import { FOCUS_RING } from '@/v2/shell/designs/modules';
import { LevelMeter } from './RecorderPanel';
import type { RecorderController, RecorderState } from './recorder-controller';
import { clock, startProblemLine } from './recording-model';

/**
 * Take Notes (Arthur's spec, thread e425b882, 8 December 2026): the audio
 * icon keeps its place in the composer. Its menu has one action, Start
 * Listening, and one choice: "From a virtual meeting" shares a browser tab's
 * audio; without it Lawexa listens through the microphone.
 */
export function TakeNotesButton({
  state,
  recorder,
  disabled,
  defaultOpen = false,
}: {
  state: RecorderState;
  recorder: RecorderController;
  disabled: boolean;
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const [virtual, setVirtual] = useState(false);
  const starting = state.phase === 'starting';

  const startListening = () => {
    recorder.ask();
    recorder.chooseSource(virtual ? 'call' : 'room');
    void recorder.start();
    setOpen(false);
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PromptInputAction tooltip="Take Notes">
        <PopoverTrigger asChild>
          <button
            type="button"
            aria-label="Take Notes"
            disabled={disabled || starting}
            className="v2-interactive text-muted-foreground hover:text-foreground hover:bg-secondary focus-visible:ring-ring flex size-8 shrink-0 items-center justify-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 disabled:cursor-not-allowed disabled:opacity-50 aria-expanded:bg-primary/10 aria-expanded:text-primary"
          >
            {starting ? <Loader2 className="size-4 animate-spin motion-reduce:animate-none" /> : <Mic className="size-4" />}
          </button>
        </PopoverTrigger>
      </PromptInputAction>
      {/* A click inside must not reach the message box (a portal still bubbles to it), as the + menu stops it. */}
      <PopoverContent align="end" side="top" sideOffset={52} className="w-80 gap-4" onClick={(event) => event.stopPropagation()}>
        <PopoverHeader>
          <PopoverTitle className="text-[15px] font-semibold">Take Notes</PopoverTitle>
          <PopoverDescription className="text-[13px] leading-relaxed">
            Lawexa listens and keeps chatting with you. When you stop, the transcript, a summary and the action items
            appear in this chat.
          </PopoverDescription>
        </PopoverHeader>

        <label className="v2-interactive hover:bg-secondary/60 flex cursor-pointer items-start gap-3 rounded-xl border px-3 py-2.5">
          <Checkbox checked={virtual} onCheckedChange={(next) => setVirtual(next === true)} className="mt-0.5" />
          <span className="flex flex-col gap-0.5">
            <span className="text-foreground text-[14px] font-medium">From a virtual meeting</span>
            <span className="text-muted-foreground text-[12.5px] leading-snug">
              {virtual
                ? 'Next, pick the browser tab with the meeting and share its audio.'
                : 'Off: Lawexa listens through your microphone.'}
            </span>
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
