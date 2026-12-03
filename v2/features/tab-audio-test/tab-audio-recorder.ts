import { levelOf, pickRecordingType, recordingFileName, startProblemOf, type StartProblem } from './tab-audio-model';

/**
 * Records a call running in another tab, with the person's microphone, into
 * one file in this browser (thread 19f0b34d, the tab-audio test page).
 *
 * The tab is shared with getDisplayMedia (the person picks the call's tab and
 * ticks "Also share tab audio"); the microphone comes from getUserMedia. Both
 * are mixed with WebAudio into one stream, which one MediaRecorder records.
 * The mix is never played back here, so nothing echoes into the call.
 *
 * Nothing leaves the browser: the recording is a blob URL the page plays and
 * offers as a download, and it is gone when the page closes or Start runs
 * again. External store, no React: the screen reads it with
 * useSyncExternalStore, so no effect sets state.
 */

export type TabAudioPhase = 'idle' | 'starting' | 'recording' | 'stopping' | 'stopped' | 'problem';

export interface TabAudioState {
  phase: TabAudioPhase;
  problem: StartProblem | null;
  /** The microphone was refused or is missing: the call's sound is recorded alone. */
  micMissing: boolean;
  /** The last readings of each source, 0 to 1, oldest first, for the meters. */
  tabLevels: number[];
  micLevels: number[];
  /** Seconds recorded. */
  elapsed: number;
  recording: { url: string; fileName: string; bytes: number; seconds: number } | null;
}

const METER_LENGTH = 32;
const TICK_MS = 100;

const IDLE: TabAudioState = {
  phase: 'idle',
  problem: null,
  micMissing: false,
  tabLevels: [],
  micLevels: [],
  elapsed: 0,
  recording: null,
};

export class TabAudioRecorder {
  private state: TabAudioState = IDLE;
  private listeners = new Set<() => void>();
  private display: MediaStream | null = null;
  private mic: MediaStream | null = null;
  private audio: AudioContext | null = null;
  private recorder: MediaRecorder | null = null;
  private chunks: Blob[] = [];
  private ticker: ReturnType<typeof setInterval> | null = null;
  private startedAt = 0;
  /** The page is gone: a recorder's late stop event makes no recording. */
  private disposed = false;

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getSnapshot = () => this.state;

  private set(patch: Partial<TabAudioState>) {
    this.state = { ...this.state, ...patch };
    for (const listener of this.listeners) listener();
  }

  /** Start: the share prompt, then the microphone, then the recording. Must run from a click. */
  start = async () => {
    if (this.state.phase === 'starting' || this.state.phase === 'recording') return;
    this.forgetRecording();
    this.set({ ...IDLE, phase: 'starting' });

    try {
      this.display = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
    } catch (error) {
      this.set({ phase: 'problem', problem: startProblemOf(error) });
      return;
    }
    const tabTracks = this.display.getAudioTracks();
    if (tabTracks.length === 0) {
      // The tab was shared without "Also share tab audio": nothing of the call would be recorded.
      this.release();
      this.set({ phase: 'problem', problem: 'no-tab-audio' });
      return;
    }
    // The picture is not recorded; it is kept (not stopped) so the browser keeps the share open.
    for (const track of this.display.getVideoTracks()) track.enabled = false;
    // The person pressed the browser's own "Stop sharing": finish as Stop does.
    tabTracks[0].addEventListener('ended', () => void this.stop());

    try {
      this.mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    } catch {
      this.mic = null;
    }

    try {
      const audio = new AudioContext();
      this.audio = audio;
      const mix = audio.createMediaStreamDestination();
      const tabMeter = this.meter(audio, new MediaStream(tabTracks), mix);
      const micMeter = this.mic ? this.meter(audio, this.mic, mix) : null;

      const type = pickRecordingType((candidate) => MediaRecorder.isTypeSupported(candidate));
      const recorder = new MediaRecorder(mix.stream, type ? { mimeType: type } : undefined);
      this.recorder = recorder;
      this.chunks = [];
      recorder.addEventListener('dataavailable', (event) => {
        if (event.data.size > 0) this.chunks.push(event.data);
      });
      recorder.addEventListener('stop', () => this.finish(recorder.mimeType || type || 'audio/webm'));
      recorder.start(1000);
      this.startedAt = Date.now();

      this.ticker = setInterval(() => {
        this.set({
          elapsed: (Date.now() - this.startedAt) / 1000,
          tabLevels: [...this.state.tabLevels, tabMeter()].slice(-METER_LENGTH),
          micLevels: micMeter ? [...this.state.micLevels, micMeter()].slice(-METER_LENGTH) : [],
        });
      }, TICK_MS);
      this.set({ phase: 'recording', micMissing: this.mic === null });
    } catch {
      this.release();
      this.set({ phase: 'problem', problem: 'failed' });
    }
  };

  /** Stop: the recording is finished and offered to play and download. */
  stop = async () => {
    if (this.state.phase !== 'recording') return;
    this.set({ phase: 'stopping' });
    if (this.ticker) clearInterval(this.ticker);
    this.ticker = null;
    if (this.recorder && this.recorder.state !== 'inactive') this.recorder.stop();
    else this.finish('audio/webm');
  };

  /** Back to the start, the last recording dropped. */
  reset = () => {
    this.forgetRecording();
    this.set(IDLE);
  };

  /** The page is going away: stop sharing and recording, and drop the recording. */
  dispose = () => {
    this.disposed = true;
    if (this.ticker) clearInterval(this.ticker);
    this.ticker = null;
    if (this.recorder && this.recorder.state !== 'inactive') this.recorder.stop();
    this.release();
    this.forgetRecording();
  };

  // ── Inside ─────────────────────────────────────────────────────────────

  /** Routes one source into the mix and returns a reader of its loudness. */
  private meter(audio: AudioContext, stream: MediaStream, mix: MediaStreamAudioDestinationNode): () => number {
    const source = audio.createMediaStreamSource(stream);
    const analyser = audio.createAnalyser();
    analyser.fftSize = 512;
    source.connect(analyser);
    source.connect(mix);
    const samples = new Uint8Array(analyser.fftSize);
    return () => {
      analyser.getByteTimeDomainData(samples);
      return levelOf(samples);
    };
  }

  private finish(type: string) {
    if (this.disposed) return;
    const blob = new Blob(this.chunks, { type });
    this.chunks = [];
    const seconds = (Date.now() - this.startedAt) / 1000;
    this.release();
    this.set({
      phase: 'stopped',
      recording: { url: URL.createObjectURL(blob), fileName: recordingFileName(new Date(), type), bytes: blob.size, seconds },
      elapsed: seconds,
    });
  }

  /** Every device and the audio graph let go: the browser's sharing bar and mic light go off. */
  private release() {
    for (const stream of [this.display, this.mic]) for (const track of stream?.getTracks() ?? []) track.stop();
    this.display = null;
    this.mic = null;
    void this.audio?.close().catch(() => {});
    this.audio = null;
    this.recorder = null;
  }

  private forgetRecording() {
    if (this.state.recording) URL.revokeObjectURL(this.state.recording.url);
  }
}
