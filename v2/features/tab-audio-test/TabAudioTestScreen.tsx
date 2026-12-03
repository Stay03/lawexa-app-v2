'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import { AlertTriangle, Download, MonitorSpeaker, Mic, RotateCw, Square } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { LevelMeter } from '@/v2/features/recording/RecorderPanel';
import { useV2Session } from '@/v2/runtime/session-context';
import { canShareTabs, clockOf, sizeOf, START_PROBLEMS, STEPS } from './tab-audio-model';
import { TabAudioRecorder, type TabAudioState } from './tab-audio-recorder';

/**
 * `/labs/tab-audio-test` (thread 19f0b34d, 3 December 2026): a hidden test
 * page. Can Lawexa record a call in another tab (Meet, Teams) with the
 * person's microphone, on Chrome or Edge on a computer? Signed-in accounts
 * only, linked from no menu, nothing sent anywhere. If it works, a real
 * "Record a call in another tab" option is Arthur's separate decision.
 */

const noSubscribe = () => () => {};

function Meter({ label, icon: Icon, levels, off }: { label: string; icon: typeof Mic; levels: number[]; off?: string | null }) {
  return (
    <div className="flex flex-col gap-2 rounded-2xl bg-muted/50 px-4 py-3">
      <span className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
        <Icon aria-hidden className="size-3.5" />
        {label}
      </span>
      {off ? <p className="text-[13px] text-muted-foreground">{off}</p> : <LevelMeter levels={levels} bars={32} />}
    </div>
  );
}

function Recorded({ state, onAgain }: { state: TabAudioState; onAgain: () => void }) {
  const recording = state.recording;
  if (!recording) return null;
  return (
    <div className="flex flex-col gap-3">
      <p className="text-[14px] text-foreground">
        Recorded {clockOf(recording.seconds)} ({sizeOf(recording.bytes)}). Play it to check both voices are there.
      </p>
      <audio controls src={recording.url} className="w-full" />
      <div className="flex flex-wrap gap-2">
        <Button asChild>
          <a href={recording.url} download={recording.fileName}>
            <Download aria-hidden />
            Download
          </a>
        </Button>
        <Button variant="outline" onClick={onAgain}>
          <RotateCw aria-hidden />
          Record again
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">The recording stays in this browser. Leaving the page drops it, so download it first if you want to keep it.</p>
    </div>
  );
}

export function TabAudioTestScreen() {
  const { signedIn, role } = useV2Session();
  const [recorder] = useState(() => new TabAudioRecorder());
  const state = useSyncExternalStore(recorder.subscribe, recorder.getSnapshot, recorder.getSnapshot);
  // Read in the browser only; the server draws the page as if it can.
  const supported = useSyncExternalStore(noSubscribe, () => canShareTabs(navigator.mediaDevices), () => true);

  // Leaving the page stops sharing, the microphone and the recording.
  useEffect(() => {
    const leave = () => recorder.dispose();
    window.addEventListener('pagehide', leave);
    return () => {
      window.removeEventListener('pagehide', leave);
      recorder.dispose();
    };
  }, [recorder]);

  const account = signedIn && role !== 'guest';
  const recording = state.phase === 'recording';

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-6 px-4 py-6">
      <header className="flex flex-col gap-1">
        <h1 className="text-xl font-semibold text-foreground md:text-2xl">Record a call in another tab</h1>
        <p className="text-[14px] text-muted-foreground">
          A test. It records a Google Meet or Microsoft Teams call running in another tab, with your microphone, into one file in this browser. Nothing is sent to Lawexa.
        </p>
      </header>

      {!account ? (
        <p className="text-[14px] text-muted-foreground">Sign in to use this test page.</p>
      ) : !supported ? (
        <p className="flex items-start gap-2 rounded-2xl bg-muted/60 px-4 py-3 text-[14px] text-foreground">
          <AlertTriangle aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
          {START_PROBLEMS['not-supported']}
        </p>
      ) : (
        <>
          <ol className="flex list-decimal flex-col gap-1.5 pl-5 text-[14px] leading-relaxed text-foreground marker:text-muted-foreground">
            {STEPS.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>

          <section aria-label="Recording" className="flex flex-col gap-4 rounded-3xl border border-border/80 bg-background p-5 shadow-[0_12px_32px_-18px_rgba(0,0,0,0.25)]">
            <div className="flex flex-wrap items-center gap-3">
              {recording || state.phase === 'stopping' ? (
                <Button variant="destructive" onClick={() => void recorder.stop()} disabled={state.phase === 'stopping'}>
                  <Square aria-hidden className="fill-current" />
                  Stop
                </Button>
              ) : (
                <Button onClick={() => void recorder.start()} disabled={state.phase === 'starting'}>
                  Start
                </Button>
              )}
              <span className={cn('text-[14px] tabular-nums', recording ? 'text-foreground' : 'text-muted-foreground')} role="status">
                {state.phase === 'starting'
                  ? 'Pick the call’s tab in the box that opened'
                  : recording
                    ? `Recording ${clockOf(state.elapsed)}`
                    : state.phase === 'stopping'
                      ? 'Finishing the file'
                      : null}
              </span>
            </div>

            {state.phase === 'problem' && state.problem ? (
              <p className="flex items-start gap-2 text-[14px] text-destructive">
                <AlertTriangle aria-hidden className="mt-0.5 size-4 shrink-0" />
                {START_PROBLEMS[state.problem]}
              </p>
            ) : null}

            {recording ? (
              <div className="grid gap-3 sm:grid-cols-2">
                <Meter label="The call (shared tab)" icon={MonitorSpeaker} levels={state.tabLevels} />
                <Meter
                  label="Your microphone"
                  icon={Mic}
                  levels={state.micLevels}
                  off={state.micMissing ? 'Microphone not allowed: only the call is recorded.' : null}
                />
              </div>
            ) : null}

            <Recorded state={state} onAgain={recorder.reset} />
          </section>
        </>
      )}
    </div>
  );
}
