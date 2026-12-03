/**
 * The tab-audio test page as data (thread 19f0b34d, 3 December 2026): can the
 * browser record a call running in another tab (Google Meet, Microsoft Teams)
 * together with the person's microphone? Pure, so it is tested with Node's
 * runner; the recorder (`tab-audio-recorder.ts`) and the screen only draw it.
 *
 * A test page only. If it works, a real "Record a call in another tab" option
 * is a separate decision (Arthur's).
 */

/** The recording formats to try, best first. Chrome and Edge record Opus in WebM. */
export const RECORDING_TYPES: readonly string[] = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus'];

/** The first format this browser records, or '' to let the browser choose. */
export function pickRecordingType(isTypeSupported: (type: string) => boolean): string {
  return RECORDING_TYPES.find((type) => isTypeSupported(type)) ?? '';
}

/** "lawexa-tab-audio-test-2026-12-03-1530.webm": the downloaded file's name, in the person's local time. */
export function recordingFileName(at: Date, type: string): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const stamp = `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}-${pad(at.getHours())}${pad(at.getMinutes())}`;
  const extension = type.includes('ogg') ? 'ogg' : 'webm';
  return `lawexa-tab-audio-test-${stamp}.${extension}`;
}

/**
 * Whether this browser can share another tab's sound at all. Phones and
 * tablets have no getDisplayMedia; desktop Chrome and Edge do. Firefox and
 * Safari share a screen but not a tab's sound, so the page says which
 * browsers to use rather than guessing from the user agent.
 */
export function canShareTabs(mediaDevices: { getDisplayMedia?: unknown } | undefined): boolean {
  return typeof mediaDevices?.getDisplayMedia === 'function';
}

/**
 * How loud a slice of sound is, 0 to 1, from an analyser's time-domain bytes
 * (128 is silence). Root mean square, lifted so ordinary speech fills the
 * meter rather than a sliver of it.
 */
export function levelOf(samples: ArrayLike<number>): number {
  if (samples.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < samples.length; i += 1) {
    const centred = (samples[i] - 128) / 128;
    sum += centred * centred;
  }
  return Math.min(1, Math.sqrt(sum / samples.length) * 4);
}

/** "3:07": minutes and seconds recorded. */
export function clockOf(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
}

/** "1.4 MB" or "820 KB": the recording's size. */
export function sizeOf(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/** What went wrong at Start, in words the person can act on. */
export type StartProblem = 'no-tab-audio' | 'share-refused' | 'not-supported' | 'failed';

export const START_PROBLEMS: Record<StartProblem, string> = {
  'no-tab-audio':
    'The tab you picked is not sharing its sound. Press Start again, choose the call’s tab, and tick “Also share tab audio” before you press Share.',
  'share-refused': 'Nothing was shared. Press Start again and pick the call’s tab.',
  'not-supported': 'This test needs Chrome or Microsoft Edge on a computer. Phones and other browsers cannot share another tab’s sound.',
  failed: 'The recording could not start. Reload the page and try again.',
};

/** The browser's refusal of the share prompt (the person pressed Cancel) reads as NotAllowedError. */
export function startProblemOf(error: unknown): StartProblem {
  const name = (error as { name?: unknown } | null)?.name;
  if (name === 'NotAllowedError' || name === 'AbortError') return 'share-refused';
  if (name === 'NotSupportedError' || name === 'TypeError') return 'not-supported';
  return 'failed';
}

/** The steps the page lists, in order. */
export const STEPS: readonly string[] = [
  'Open the call (Google Meet or Microsoft Teams) in another tab of Chrome or Edge on a computer.',
  'Press Start here. In the box that opens, choose the “Chrome tab” (or “Tab”) option and pick the call’s tab.',
  'Tick “Also share tab audio”, then press Share.',
  'Allow the microphone, so your own voice is recorded too.',
  'Talk in the call. The two meters below show the call’s sound and your microphone.',
  'Press Stop, then play the recording here or download it.',
];
