import { recordingsApi } from '@/lib/api/recordings';
import { extractApiError } from '@/lib/utils/api-error';
import type { RecordingLiveConfig, RecordingSource, RecordingStage, RecordingTargetInput } from '@/types/recording';
import { LiveSegmentSender, SEGMENT_FLUSH_MS, sessionSeqStore } from './live-segments';
import { ElevenLabsLiveSession } from './elevenlabs-live';
import { heldRecording } from './held-recording';
import { onRecordingUpdated, emitRecordingMessagePosted } from './recording-events';
import { PieceQueue } from './piece-queue';
import {
  applyLiveEvent,
  EMPTY_TRANSCRIPT,
  micProblem,
  PIECE_MS,
  pickAudioMime,
  shareProblem,
  type LiveTranscript,
  type StartProblem,
} from './recording-model';

/**
 * One recording, from the consent screen to the posted card (thread ac47b1df;
 * the design Stay OK'd on 20 November 2026; Backend's shapes of 21 November).
 * An external store, so the screen reads it with useSyncExternalStore and no
 * effect sets state.
 *
 * Two things run from the one microphone while recording:
 * - the saved audio: MediaRecorder hands over a piece every 30 seconds and the
 *   PieceQueue uploads it at once, so a closed tab loses at most one piece;
 * - the live text: an AudioWorklet turns the microphone into 16 kHz PCM, sent
 *   straight to the live transcriber with the single-use token. Our server
 *   carries no live audio. A dropped socket reconnects with a fresh token; the
 *   saved audio never depends on it.
 */

export type RecorderPhase = 'idle' | 'consent' | 'starting' | 'live' | 'stopping' | 'finalising' | 'problem';

export interface RecorderState {
  phase: RecorderPhase;
  paused: boolean;
  /** Seconds recorded, pauses left out. */
  elapsed: number;
  /** The microphone's loudness, 0 to 1, a few times a second. */
  level: number;
  /** The last few loudness readings, oldest first, for the sound bar. */
  levels: number[];
  transcript: LiveTranscript;
  /** Pieces of the saved audio the server holds, from the start without a gap. */
  savedPieces: number;
  /** The live text stopped (no token, or the service refused); the recording goes on. */
  liveDown: boolean;
  /** The server turned live speaker labels on for this recording (`live.diarize`). */
  speakerLabels: boolean;
  problem: { kind: StartProblem; message: string | null } | null;
  recordingUuid: string | null;
  /** After Stop: the server's stage, and its sentence if a step failed. */
  stage: RecordingStage | null;
  stageError: string | null;
  /**
   * The server closed the recording before Stop: nothing reached it for 10
   * minutes (a tab or phone asleep), so it finished what it had.
   */
  closedByServer: boolean;
  /** Where the sound comes from: the room's microphone, or a call in another tab with the microphone. */
  source: RecordingSource;
  /** Recording a call with the microphone refused or missing: only the call's sound is recorded. */
  micMissing: boolean;
}

const IDLE: RecorderState = {
  phase: 'idle',
  paused: false,
  elapsed: 0,
  level: 0,
  levels: [],
  transcript: EMPTY_TRANSCRIPT,
  savedPieces: 0,
  liveDown: false,
  speakerLabels: false,
  problem: null,
  recordingUuid: null,
  stage: null,
  stageError: null,
  closedByServer: false,
  source: 'room',
  micMissing: false,
};

/** 409 recording_stopped: the server closed the recording itself. */
function isRecordingStopped(error: unknown): boolean {
  const { status, errors } = extractApiError(error);
  return status === 409 && (errors as { reason?: unknown } | null)?.reason === 'recording_stopped';
}

/** How long Stop waits for the last pieces (Techlead's review: Stop must never spin for ever). */
const STOP_LIMIT_MS = 60_000;
/** The least time the Stop call itself gets, even when the pieces used the rest. */
const STOP_CALL_MIN_MS = 15_000;

/**
 * An upload the server refused for good: any 4xx but a timeout (408) or a
 * rate limit (429), which a later try can pass. A 5xx or no answer is retried.
 */
export function isFinalUploadError(error: unknown): boolean {
  const { status } = extractApiError(error);
  return typeof status === 'number' && status >= 400 && status < 500 && status !== 408 && status !== 429;
}

/** The promise's value (`true` for a void one), or null once `ms` has passed. */
export function within<T>(promise: Promise<T>, ms: number): Promise<Exclude<T, undefined> | true | null> {
  return Promise.race([
    promise.then((value) => (value === undefined ? true : (value as Exclude<T, undefined>))),
    new Promise<null>((resolve) => setTimeout(() => resolve(null), Math.max(0, ms))),
  ]);
}

const POLL_MS = 4_000;
/**
 * How often an open recording tells the server it is still there, paused or
 * not (Backend, 21 November 2026). A pause sends no pieces, and the server
 * closes a recording that hears nothing for 10 minutes: a court recess would
 * otherwise lose its second half.
 */
const KEEPALIVE_MS = 60_000;
/** How many loudness readings the sound bar draws (its widest, on a phone). */
const LEVEL_HISTORY = 36;
const RECONNECT_GAP_MS = 5_000;

export class RecorderController {
  private state: RecorderState = IDLE;
  private readonly listeners = new Set<() => void>();
  private readonly target: RecordingTargetInput;

  private stream: MediaStream | null = null;
  /**
   * Recording a call: the shared tab, the microphone and the graph that mixes
   * them into `stream`. The mix is never played back, so nothing echoes into
   * the call.
   */
  private shared: MediaStream | null = null;
  private mic: MediaStream | null = null;
  private mixer: AudioContext | null = null;
  private recorder: MediaRecorder | null = null;
  private audio: AudioContext | null = null;
  private worklet: AudioWorkletNode | null = null;
  private live: ElevenLabsLiveSession | null = null;
  private queue: PieceQueue | null = null;
  private wakeLock: { release: () => Promise<void> } | null = null;
  private ticker: ReturnType<typeof setInterval> | null = null;
  private keepalive: ReturnType<typeof setInterval> | null = null;
  /** The live transcript's settled lines, sent on for the live notes. */
  private segments: LiveSegmentSender | null = null;
  private segmentTimer: ReturnType<typeof setInterval> | null = null;
  private poller: ReturnType<typeof setInterval> | null = null;
  private stopListening: (() => void) | null = null;

  /** performance.now() when recording started, and the pause time so far. */
  private startedAt = 0;
  private pausedTotal = 0;
  private pausedAt = 0;
  private lastReconnect = 0;
  /**
   * The screen went away (another page, another chat). Set by dispose, cleared
   * by ask: a recording started after it is a new one. A recording that was
   * live then is finished as Stop finishes it, with no card left to update.
   */
  private disposed = false;
  /** The server answered 409 recording_stopped: it closed this recording itself. */
  private serverClosed = false;
  /** How long Stop waits for the pieces to go up before finishing with what the server holds. */
  stopLimitMs = STOP_LIMIT_MS;

  constructor(target: RecordingTargetInput) {
    this.target = target;
  }

  // ── The store ──────────────────────────────────────────────────────────
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getSnapshot = () => this.state;

  private set(next: Partial<RecorderState>) {
    this.state = { ...this.state, ...next };
    for (const listener of this.listeners) listener();
  }

  // ── What the person does ───────────────────────────────────────────────
  /** The microphone was tapped: the consent screen. */
  ask = () => {
    this.disposed = false;
    if (this.state.phase !== 'idle' && this.state.phase !== 'problem') return;
    // One recording at a time: another page's recording is still going (option B).
    if (heldRecording.busyFor(this)) {
      this.set({ ...IDLE, phase: 'problem', problem: { kind: 'recording_elsewhere', message: null } });
      return;
    }
    // "Try again" after a problem keeps the source the person chose.
    this.set({ ...IDLE, phase: 'consent', source: this.state.source });
  };

  /** The consent screen's choice: the room's microphone, or a call in another tab. */
  chooseSource = (source: RecordingSource) => {
    if (this.state.phase !== 'consent') return;
    this.set({ source });
  };

  cancel = () => {
    if (this.state.phase === 'consent' || this.state.phase === 'problem') this.set(IDLE);
  };

  /**
   * Take Notes' Start Listening (Arthur's spec f1204b64, 9 December 2026): no
   * consent screen, the menu itself says Lawexa will take notes. Runs ask,
   * the source and start in the same click, so the browser still treats the
   * tab picker (a call) or the microphone prompt as the person's own action.
   */
  begin = (source: RecordingSource) => {
    this.ask();
    if (this.state.phase !== 'consent') return;
    this.set({ source });
    void this.start();
  };

  /** Start recording: the microphone, the recording on the server, the saved audio and the live text. */
  start = async () => {
    if (this.state.phase !== 'consent') return;
    // Another chat's recording began while this consent screen was open: one at a time.
    if (heldRecording.busyFor(this)) return this.fail('recording_elsewhere');
    this.set({ phase: 'starting' });
    if (typeof window === 'undefined' || !window.isSecureContext) return this.fail('insecure');
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') return this.fail('unsupported');
    const mime = pickAudioMime((type) => MediaRecorder.isTypeSupported(type));
    if (!mime) return this.fail('unsupported');

    if (this.state.source === 'call') {
      const problem = await this.captureCall();
      if (problem) return this.fail(problem);
    } else {
      try {
        this.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, channelCount: 1 } });
      } catch (error) {
        return this.fail(micProblem(error));
      }
    }
    // Left while the browser asked for the microphone or the tab: nothing was recorded, let it go.
    if (this.disposed) return this.releaseMedia();

    let live: RecordingLiveConfig;
    try {
      const answer = await recordingsApi.create(this.target, mime, this.state.source);
      if (!answer.data) throw new Error(answer.message);
      this.set({ recordingUuid: answer.data.uuid });
      live = answer.data.live;
      // The recording's message is in the chat from now on: the chat reads it in.
      if ('conversation_uuid' in this.target) emitRecordingMessagePosted(this.target.conversation_uuid);
    } catch (error) {
      const { status, message, errors } = extractApiError(error);
      // 403 no_access: this account may not record (can_record off); anything else says the server's sentence.
      const reason = (errors as { reason?: unknown } | null)?.reason;
      return this.fail(status === 403 && reason === 'no_access' ? 'no_access' : 'server', message);
    }
    // Left while the server made the recording: it holds no audio, and the server closes it.
    if (this.disposed) return this.releaseMedia();
    // The microphone, or a call's mix: set above on every path that reaches here.
    const stream = this.stream;
    if (!stream) return this.fail('unsupported');

    const uuid = this.state.recordingUuid as string;
    this.queue = this.makeQueue(uuid);
    this.recorder = new MediaRecorder(stream, { mimeType: mime });
    this.recorder.ondataavailable = (event) => this.queue?.push(event.data);
    this.recorder.start(PIECE_MS);
    this.startedAt = performance.now();
    this.pausedTotal = 0;

    this.segments = new LiveSegmentSender((batch) => recordingsApi.liveSegments(uuid, batch), isRecordingStopped, sessionSeqStore(uuid));
    this.segmentTimer = setInterval(() => void this.segments?.flush(), SEGMENT_FLUSH_MS);
    await this.startLiveAudio(live);
    this.ticker = setInterval(() => this.set({ elapsed: this.recordedSeconds() }), 500);
    this.keepalive = setInterval(() => void this.sendKeepalive(), KEEPALIVE_MS);
    void this.holdScreen();
    window.addEventListener('beforeunload', this.warnBeforeLeaving);
    this.set({ phase: 'live', elapsed: 0 });
    // Left while the live text was connecting: finish what was recorded, as on any leave.
    if (this.disposed) void this.stop();
  };

  pause = () => {
    if (this.state.phase !== 'live' || this.state.paused) return;
    this.recorder?.pause();
    this.worklet?.port.postMessage({ paused: true });
    this.pausedAt = performance.now();
    this.set({ paused: true, level: 0 });
  };

  resume = () => {
    if (this.state.phase !== 'live' || !this.state.paused) return;
    this.recorder?.resume();
    this.worklet?.port.postMessage({ paused: false });
    this.pausedTotal += performance.now() - this.pausedAt;
    this.set({ paused: false });
  };

  /**
   * Stop: the last piece, every piece up, then the server's final transcript
   * and summary. Never left waiting (Techlead's review, 2 December 2026): the
   * pieces get `stopLimitMs` to go up, and a piece the server refuses for good
   * ends the wait. Then Stop is sent for the pieces the server holds, so the
   * recording is finished with what reached it rather than spinning.
   */
  stop = async () => {
    if (this.state.phase !== 'live') return;
    if (this.state.paused) this.resume();
    const duration = this.recordedSeconds();
    const deadline = performance.now() + this.stopLimitMs;
    this.set({ phase: 'stopping', elapsed: duration, level: 0 });
    this.live?.finish();
    await this.stopRecorder();
    this.releaseMedia();
    // The last settled lines go before Stop: after it the server answers 409.
    await within(this.segments?.flush() ?? Promise.resolve(), 3000);
    this.segments?.close();
    const uuid = this.state.recordingUuid;
    const queue = this.queue;
    if (!uuid || !queue) return;
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const drained = await within(queue.drain(), deadline - performance.now());
      // The server closed it itself (409 recording_stopped): follow its finish.
      if (this.serverClosed) return this.followServerClose(uuid);
      // Out of time, or a piece refused for good: finish with the pieces the server holds.
      const complete = drained !== null && !queue.givenUp;
      if (!complete) queue.abandon();
      const lastSeq = complete ? queue.count - 1 : queue.savedPieces - 1;
      if (lastSeq < 0) return this.endStopping('None of the recording reached Lawexa. Check your connection and record again.');
      try {
        const answer = await within(
          recordingsApi.stop(uuid, {
            last_seq: lastSeq,
            duration_seconds: Math.round(duration),
            paused_seconds: Math.round(this.pausedTotal / 1000),
          }),
          Math.max(STOP_CALL_MIN_MS, deadline - performance.now()),
        );
        if (answer === null) return this.endStopping('Finishing the recording is taking too long. The audio is saved; its card arrives in the chat when it is done.');
        window.removeEventListener('beforeunload', this.warnBeforeLeaving);
        this.set({ phase: 'finalising', stage: (answer === true ? null : answer.data?.stage) ?? 'uploading' });
        // The recording's card arrives in the chat by itself; only a screen still here follows the stage.
        if (!this.disposed) this.pollStage(uuid);
        return;
      } catch (error) {
        if (isRecordingStopped(error)) {
          this.serverClosed = true;
          return this.followServerClose(uuid);
        }
        const { status, errors, message } = extractApiError(error);
        const missing = (errors as { missing?: number[] } | null)?.missing;
        if (complete && status === 409 && Array.isArray(missing) && missing.length > 0 && performance.now() < deadline) {
          queue.resend(missing);
          continue;
        }
        return this.endStopping(message || 'The recording was saved, but finishing it failed. Try again.');
      }
    }
    this.endStopping('The recording was saved, but finishing it failed. Try again.');
  };

  /** The saved audio's upload queue for this recording, with what each kind of refusal means. */
  private makeQueue(uuid: string): PieceQueue {
    return new PieceQueue(
      async (seq, piece) => {
        try {
          await recordingsApi.uploadChunk(uuid, seq, piece);
        } catch (error) {
          if (isRecordingStopped(error)) {
            // While live, follow the server's close; while stopping, Stop finishes it (below).
            this.serverClosed = true;
            if (this.state.phase === 'live') void this.closedByServer();
            else this.queue?.giveUp();
          } else if (this.state.phase === 'stopping' && isFinalUploadError(error)) {
            // Refused for good while stopping (signed out, too large): no retry can help.
            this.queue?.giveUp();
          }
          throw error;
        }
      },
      (savedPieces) => this.set({ savedPieces }),
    );
  }

  /** Stop could not finish it here: say why, and let the page go (the bar and the one-at-a-time hold end). */
  private endStopping(sentence: string) {
    this.queue?.abandon();
    window.removeEventListener('beforeunload', this.warnBeforeLeaving);
    this.set({ phase: 'finalising', stage: 'failed', stageError: sentence });
  }

  /**
   * Let go of this recording at once, without finishing it here (signing out
   * ran out of time to Stop). Uploads stop, the microphone and live text go,
   * and nothing holds the page; the server finishes it after 10 minutes with
   * the pieces it has.
   */
  abandonNow = () => {
    this.live?.close();
    this.queue?.abandon();
    void this.stopRecorder();
    this.releaseMedia();
    this.stopPolling();
    if (typeof window !== 'undefined') window.removeEventListener('beforeunload', this.warnBeforeLeaving);
    this.set(IDLE);
  };

  /** Run the failed step again (the audio is never lost on a failure). */
  retry = async () => {
    const uuid = this.state.recordingUuid;
    if (!uuid || this.state.stage !== 'failed') return;
    try {
      const answer = await recordingsApi.retry(uuid);
      this.set({ stage: answer.data?.stage ?? 'uploading', stageError: null });
      this.pollStage(uuid);
    } catch (error) {
      this.set({ stageError: extractApiError(error).message || 'It failed again. Try again later.' });
    }
  };

  /** Close the finalising card; the recording's card arrives in the chat by itself. */
  close = () => {
    if (this.state.phase !== 'finalising') return;
    this.stopPolling();
    this.set(IDLE);
  };

  /**
   * The screen is going away: another page, or another chat in the same box.
   * A live recording is finished as Stop finishes it, so its last piece goes
   * up, the server makes its transcript and summary, and its card is posted.
   * It used to be abandoned here: the pieces still on the device were dropped
   * and the server never heard Stop (Arthur, 27 November 2026: a 7-minute
   * meeting kept only what was uploaded before he changed page). The page
   * itself stays open, so the uploads finish; closing the tab still asks first.
   */
  dispose = () => {
    this.disposed = true;
    this.stopPolling();
    if (this.state.phase === 'live') {
      void this.stop();
      return;
    }
    // Already stopping: stop() is finishing it and will not follow the stage now.
    if (this.state.phase === 'stopping') return;
    this.live?.close();
    this.queue?.abandon();
    void this.stopRecorder();
    this.releaseMedia();
    if (typeof window !== 'undefined') window.removeEventListener('beforeunload', this.warnBeforeLeaving);
  };

  // ── Inside ─────────────────────────────────────────────────────────────
  private fail(kind: StartProblem, message: string | null = null) {
    this.releaseMedia();
    this.set({ phase: 'problem', problem: { kind, message } });
  }

  private recordedSeconds(): number {
    if (!this.startedAt) return 0;
    const pausedNow = this.state.paused ? performance.now() - this.pausedAt : 0;
    return Math.max(0, (performance.now() - this.startedAt - this.pausedTotal - pausedNow) / 1000);
  }

  /**
   * A call in another tab (thread 19f0b34d): the browser's tab picker shares
   * the call's tab with its sound, the microphone records the person, and
   * WebAudio mixes the two into `stream`, which the rest of the recorder uses
   * as it uses the microphone alone. Runs first in Start, inside the click, as
   * the tab picker requires. Returns the problem when it cannot start.
   */
  private async captureCall(): Promise<StartProblem | null> {
    if (typeof navigator.mediaDevices.getDisplayMedia !== 'function') return 'unsupported';
    try {
      this.shared = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
    } catch (error) {
      return shareProblem(error);
    }
    const tabSound = this.shared.getAudioTracks();
    // Shared without "Also share tab audio": nothing of the call would be heard.
    if (tabSound.length === 0) return 'no_tab_audio';
    // The picture is not recorded; kept, not stopped, so the browser keeps the share open.
    for (const track of this.shared.getVideoTracks()) track.enabled = false;
    // The browser's own "Stop sharing" ends the recording as Stop does.
    tabSound[0].addEventListener('ended', () => void this.stop());

    try {
      this.mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, channelCount: 1 } });
    } catch {
      // No microphone: the call's sound alone, and the panel says so.
      this.mic = null;
    }

    try {
      const mixer = new AudioContext();
      this.mixer = mixer;
      const mix = mixer.createMediaStreamDestination();
      mixer.createMediaStreamSource(new MediaStream(tabSound)).connect(mix);
      if (this.mic) mixer.createMediaStreamSource(this.mic).connect(mix);
      // Not connected to the speakers: the call already plays in its own tab.
      await mixer.resume();
      this.stream = mix.stream;
    } catch {
      return 'unsupported';
    }
    this.set({ micMissing: this.mic === null });
    return null;
  }

  private async startLiveAudio(config: RecordingLiveConfig) {
    if (!this.stream) return;
    try {
      this.audio = new AudioContext();
      await this.audio.audioWorklet.addModule('/recording/pcm-worklet.js');
      this.worklet = new AudioWorkletNode(this.audio, 'lawexa-pcm');
      this.worklet.port.onmessage = (event: MessageEvent<{ pcm: ArrayBuffer; level: number }>) => {
        this.live?.send(event.data.pcm);
        const level = this.state.paused ? 0 : Math.min(1, event.data.level * 4);
        this.set({ level, levels: [...this.state.levels, level].slice(-LEVEL_HISTORY) });
      };
      this.audio.createMediaStreamSource(this.stream).connect(this.worklet);
      this.openLive(config);
    } catch {
      // No live text on this browser: the recording and its final transcript still go ahead.
      this.set({ liveDown: true });
    }
  }

  private openLive(config: RecordingLiveConfig) {
    this.live?.close();
    this.live = new ElevenLabsLiveSession(
      {
        onMessage: (message) => {
          if (message.kind === 'event') {
            if (message.event.kind === 'committed') this.segments?.push(message.event.text, message.event.at);
            this.set({ transcript: applyLiveEvent(this.state.transcript, message.event), liveDown: false });
          }
          else if (message.kind === 'expired') void this.reconnectLive();
          else if (message.kind === 'error') this.set({ liveDown: true });
        },
        onDropped: () => void this.reconnectLive(),
      },
      () => this.recordedSeconds(),
      () => this.state.transcript.lines.length,
    );
    this.set({ speakerLabels: config.diarize === true });
    this.live.open(config, config.diarize === true);
  }

  /** A fresh single-use token and a new socket, at most once every 5 seconds. */
  private async reconnectLive() {
    const uuid = this.state.recordingUuid;
    if (!uuid || this.state.phase !== 'live') return;
    const now = performance.now();
    if (now - this.lastReconnect < RECONNECT_GAP_MS) {
      this.set({ liveDown: true });
      return;
    }
    this.lastReconnect = now;
    try {
      const answer = await recordingsApi.liveToken(uuid);
      if (answer.data && this.state.phase === 'live') this.openLive(answer.data.live);
    } catch {
      this.set({ liveDown: true });
    }
  }

  private stopRecorder(): Promise<void> {
    const recorder = this.recorder;
    this.recorder = null;
    if (!recorder || recorder.state === 'inactive') return Promise.resolve();
    return new Promise((resolve) => {
      recorder.onstop = () => resolve();
      recorder.stop();
    });
  }

  /** "Still here", paused or not. A missed one is harmless: the next comes in a minute. */
  private async sendKeepalive() {
    const uuid = this.state.recordingUuid;
    if (!uuid || this.state.phase !== 'live') return;
    try {
      await recordingsApi.keepalive(uuid, this.state.paused);
    } catch (error) {
      if (isRecordingStopped(error)) await this.closedByServer();
    }
  }

  /**
   * The server already closed this recording (409 recording_stopped on a
   * keepalive or a piece): stop recording here and follow the server as it
   * finishes what it has.
   */
  private async closedByServer() {
    if (this.state.phase !== 'live') return;
    const uuid = this.state.recordingUuid;
    this.set({ phase: 'stopping', elapsed: this.recordedSeconds(), level: 0 });
    this.live?.close();
    this.queue?.abandon();
    await this.stopRecorder();
    this.releaseMedia();
    window.removeEventListener('beforeunload', this.warnBeforeLeaving);
    this.set({ phase: 'finalising', stage: 'transcribing', closedByServer: true });
    if (uuid && !this.disposed) this.pollStage(uuid);
  }

  /** Stop found the recording already closed by the server: follow its finish as closedByServer does. */
  private followServerClose(uuid: string) {
    this.queue?.abandon();
    window.removeEventListener('beforeunload', this.warnBeforeLeaving);
    this.set({ phase: 'finalising', stage: 'transcribing', closedByServer: true });
    if (!this.disposed) this.pollStage(uuid);
  }

  private releaseMedia() {
    if (this.ticker) clearInterval(this.ticker);
    this.ticker = null;
    if (this.keepalive) clearInterval(this.keepalive);
    this.keepalive = null;
    if (this.segmentTimer) clearInterval(this.segmentTimer);
    this.segmentTimer = null;
    this.worklet?.disconnect();
    this.worklet = null;
    void this.audio?.close().catch(() => {});
    this.audio = null;
    for (const track of this.stream?.getTracks() ?? []) track.stop();
    this.stream = null;
    // A call's tab share and microphone: the browser's sharing bar and mic light go off.
    for (const track of [...(this.shared?.getTracks() ?? []), ...(this.mic?.getTracks() ?? [])]) track.stop();
    this.shared = null;
    this.mic = null;
    void this.mixer?.close().catch(() => {});
    this.mixer = null;
    void this.wakeLock?.release().catch(() => {});
    this.wakeLock = null;
  }

  /** Keep a phone's screen on while recording (a locked iPhone stops the microphone). */
  private async holdScreen() {
    const wakeLock = (navigator as Navigator & { wakeLock?: { request: (type: 'screen') => Promise<{ release: () => Promise<void> }> } }).wakeLock;
    try {
      this.wakeLock = (await wakeLock?.request('screen')) ?? null;
    } catch {
      this.wakeLock = null;
    }
  }

  private warnBeforeLeaving = (event: BeforeUnloadEvent) => {
    event.preventDefault();
  };

  /** The server's stage after Stop, until it is done or failed. */
  private pollStage(uuid: string) {
    this.stopPolling();
    this.stopListening = onRecordingUpdated((event) => this.noteStage(event.uuid, event.stage, event.error));
    this.poller = setInterval(async () => {
      try {
        const answer = await recordingsApi.get(uuid);
        if (!answer.data) return;
        this.set({ stage: answer.data.stage, stageError: answer.data.error });
        if (answer.data.stage === 'done' || answer.data.stage === 'failed') this.stopPolling();
      } catch {
        // A missed read: the next one tries again.
      }
    }, POLL_MS);
  }

  private stopPolling() {
    if (this.poller) clearInterval(this.poller);
    this.poller = null;
    this.stopListening?.();
    this.stopListening = null;
  }

  /** The `.recording.updated` broadcast moves the stage at once (the poll is the fallback). */
  noteStage(uuid: string, stage: RecordingStage, error: string | null) {
    if (uuid !== this.state.recordingUuid || this.state.phase !== 'finalising') return;
    this.set({ stage, stageError: error });
    if (stage === 'done' || stage === 'failed') this.stopPolling();
  }
}
