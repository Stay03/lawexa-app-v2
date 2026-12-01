'use client';

import { useRef, useState, type ReactNode } from 'react';
import { Loader2, Pause, Play } from 'lucide-react';

import { cn } from '@/lib/utils';
import { FOCUS_RING } from '@/v2/shell/designs/modules';
import { clock } from './recording-model';

/**
 * One recording player, used by the recording's card where it was posted
 * (RecordingCard) and by the Files page's Recordings list (Arthur, 1 December
 * 2026, thread 04425e8e: a row tapped went to the Space instead of playing).
 *
 * ONE AUDIO ELEMENT PER PLACE. The list keeps one for all its rows, so a tap
 * on a row loads that recording and plays it from inside the tap (a browser
 * may refuse a start that comes later than the person's tap), and another
 * row's tap moves the one player to that recording.
 *
 * The audio's address is signed for ten minutes, so it is read when the person
 * presses play. One that has expired fails to load: the player forgets it, and
 * the next press reads a fresh one.
 */
export interface RecordingAudio {
  /** The one audio element: render it once where the hook is used. */
  element: ReactNode;
  /** The recording loaded, or null. */
  current: string | null;
  loading: boolean;
  playing: boolean;
  position: number;
  problem: string | null;
  /** Play this recording (reading its address with `load` when needed), or pause it when it plays. */
  toggle: (key: string, load: () => Promise<string | null | undefined>) => Promise<void>;
  seek: (seconds: number) => void;
}

export function useRecordingAudio(): RecordingAudio {
  const audio = useRef<HTMLAudioElement | null>(null);
  const [current, setCurrent] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [position, setPosition] = useState(0);
  const [problem, setProblem] = useState<string | null>(null);

  const toggle = async (key: string, load: () => Promise<string | null | undefined>) => {
    const player = audio.current;
    if (!player) return;
    setProblem(null);
    if (key === current && player.src) {
      if (playing) {
        player.pause();
        return;
      }
    } else {
      player.pause();
      player.removeAttribute('src');
      setCurrent(key);
      setPosition(0);
      setLoading(true);
      try {
        const url = await load();
        if (!url) throw new Error('no address');
        player.src = url;
      } catch {
        setProblem('The recording could not be loaded. Try again.');
        setLoading(false);
        return;
      }
    }
    try {
      await player.play();
    } catch {
      setProblem('The recording could not be played. Try again.');
    } finally {
      setLoading(false);
    }
  };

  const seek = (seconds: number) => {
    setPosition(seconds);
    if (audio.current?.src) audio.current.currentTime = seconds;
  };

  const element = (
    <audio
      ref={audio}
      preload="none"
      onPlay={() => setPlaying(true)}
      onPause={() => setPlaying(false)}
      onEnded={() => {
        setPlaying(false);
        setPosition(0);
      }}
      onTimeUpdate={(event) => setPosition(Math.floor(event.currentTarget.currentTime))}
      onError={(event) => {
        // An address that expired or failed: forget it, so the next press reads a new one.
        if (event.currentTarget.getAttribute('src')) {
          event.currentTarget.removeAttribute('src');
          setPlaying(false);
        }
      }}
    />
  );

  return { element, current, loading, playing, position, problem, toggle, seek };
}

/** The play button, the position bar and the times, for one recording. */
export function RecordingControls({
  player,
  recordingKey,
  title,
  durationSeconds,
  disabled,
  onToggle,
  heading,
  className,
}: {
  player: RecordingAudio;
  recordingKey: string;
  title: string;
  durationSeconds: number;
  disabled?: boolean;
  onToggle: () => void;
  /** Drawn above the position bar, beside the button (the card's title). */
  heading?: ReactNode;
  className?: string;
}) {
  const mine = player.current === recordingKey;
  const playing = mine && player.playing;
  const loading = mine && player.loading;
  const position = mine ? player.position : 0;
  const duration = Math.max(1, durationSeconds);
  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      <div className="flex items-center gap-3">
        <button
          type="button"
          aria-label={`${playing ? 'Pause' : 'Play'} ${title}`}
          onClick={onToggle}
          disabled={loading || disabled}
          className={cn('v2-interactive flex size-10 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-sm disabled:opacity-60', FOCUS_RING)}
        >
          {loading ? (
            <Loader2 aria-hidden className="size-4 animate-spin motion-reduce:animate-none" />
          ) : playing ? (
            <Pause aria-hidden className="size-4 fill-current" />
          ) : (
            <Play aria-hidden className="size-4 translate-x-px fill-current" />
          )}
        </button>
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          {heading}
          <input
            type="range"
            aria-label={`Position in ${title}`}
            min={0}
            max={duration}
            step={1}
            value={Math.min(position, duration)}
            disabled={!mine}
            onChange={(event) => player.seek(Number(event.target.value))}
            className="h-1.5 w-full cursor-pointer accent-primary disabled:cursor-default"
          />
          <span className="flex justify-between text-[11px] tabular-nums text-muted-foreground">
            <span>{clock(position)}</span>
            <span>{clock(durationSeconds)}</span>
          </span>
        </div>
      </div>
      {mine && player.problem ? <p className="text-xs text-destructive">{player.problem}</p> : null}
    </div>
  );
}
