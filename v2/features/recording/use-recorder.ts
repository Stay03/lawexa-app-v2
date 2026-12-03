'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import { usePathname } from 'next/navigation';

import type { RecordingTargetInput } from '@/types/recording';
import { HELD_PHASES, heldRecording } from './held-recording';
import { RecorderController, type RecorderState } from './recorder-controller';

const keyOf = (target: RecordingTargetInput) =>
  'conversation_uuid' in target ? `c:${target.conversation_uuid}` : `s:${target.space_uuid}:${target.channel_uuid}:${target.thread_uuid ?? ''}`;

/** The recording carrying on or finishing for this target (kept across pages), else a new recorder. */
const recorderFor = (key: string, target: RecordingTargetInput) => heldRecording.claim(key) ?? new RecorderController(target);

/**
 * The recorder for one chat or Space thread. A new controller when the target
 * changes (the composer stays mounted between chats).
 *
 * A recording under way is held above the page (held-recording.ts, Arthur's
 * option B): leaving the chat lets go of it without ending it, the bar on
 * every other page carries it, and coming back to this chat shows the same
 * recorder. A recording finishing after Stop is kept for its chat the same
 * way (`keepFinishing`), so coming back shows "Finalising", or the failed step
 * and Retry, until it is done. A recorder with nothing under way is disposed
 * as before.
 */
export function useRecorder(target: RecordingTargetInput): { state: RecorderState; recorder: RecorderController } {
  const key = keyOf(target);
  const pathname = usePathname();
  const [entry, setEntry] = useState(() => ({ key, recorder: recorderFor(key, target) }));
  // Another chat: its recorder, set during render (React's "adjust state when a prop changes").
  if (entry.key !== key) setEntry({ key, recorder: recorderFor(key, target) });
  const { recorder, key: recorderKey } = entry;

  useEffect(() => {
    heldRecording.attach(recorder);
    return () => {
      // Held: it carries on across pages. Finishing after Stop: kept for its chat, so
      // coming back shows its steps (thread 19f0b34d). Otherwise this box was its only screen.
      if (!heldRecording.detach(recorder) && !heldRecording.keepFinishing(recorderKey, recorder)) recorder.dispose();
    };
  }, [recorder, recorderKey]);

  const state = useSyncExternalStore(recorder.subscribe, recorder.getSnapshot, recorder.getSnapshot);

  // A recording under way is held, with this page as the place the bar goes back to.
  const underWay = HELD_PHASES.has(state.phase);
  useEffect(() => {
    if (underWay && pathname) heldRecording.hold({ key, href: pathname, recorder });
  }, [underWay, key, pathname, recorder]);

  return { state, recorder };
}
