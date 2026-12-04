import { getV2Echo } from '@/v2/runtime/realtime/echo';
import { BEAT_EVENT, FRAME_EVENT } from './contract';
import type { ChannelPort } from './reverb-source';

/**
 * The answer source's way into the Reverb connection the app already keeps
 * open (v2/runtime/realtime/echo.ts, owned by the spine). Joining an answer's
 * channel never opens a second connection; leaving it never closes the one
 * there is.
 *
 * ── ONE CHANNEL, SEVERAL SOURCES ───────────────────────────────────────────
 * The same answer can be opened twice in a tab: the home page's send opens
 * it, then the chat page opens it again as it takes over (the recorded e2e
 * run, 3 December 2026). Echo keeps one channel object per name, and its
 * `subscribed` callback waits for the NEXT "subscription succeeded", which an
 * already-joined channel never sends again. So the second source was never
 * told it had joined: its 2 s timer moved the answer to SSE and the tab stayed
 * on SSE for the session. And one source's leave unsubscribed the channel the
 * other still read.
 *
 * Now each join is counted per channel. A channel already subscribed reports
 * joined at once. A source's leave stops only its own listeners, and the
 * channel is left when the last source leaves it. A source that has left hears
 * nothing more, even from callbacks Echo cannot unbind.
 */

/** The part of pusher-js's connection this reads: its state changes. */
interface ConnectionLike {
  /** pusher-js's connection state: initialized, connecting, connected, unavailable, failed or disconnected. */
  state?: string;
  bind(event: 'state_change', callback: (states: { previous: string; current: string }) => void): void;
  unbind(event: 'state_change', callback: (states: { previous: string; current: string }) => void): void;
}

/** The part of Echo's private channel this uses. */
interface ChannelLike {
  subscribed(callback: () => void): ChannelLike;
  error(callback: (status: unknown) => void): ChannelLike;
  listen(event: string, callback: (payload: unknown) => void): ChannelLike;
  stopListening(event: string, callback?: (payload: unknown) => void): ChannelLike;
}

/** The part of Echo this uses: its private channels, leaving one, and pusher-js underneath. */
export interface EchoLike {
  private(name: string): ChannelLike;
  leave(name: string): void;
  connector: unknown;
}

interface PusherLike {
  connection?: ConnectionLike;
  /** pusher-js's own channel, once subscribed: `subscribed` says whether it has joined. */
  channel?: (name: string) => { subscribed?: boolean } | undefined;
}

const pusherOf = (echo: EchoLike) => (echo.connector as { pusher?: PusherLike } | null)?.pusher;

/**
 * One port per Echo connection. Each answer source asks for the port when it
 * opens, and the count of readers per channel lives in the port: if every
 * source had its own port, the first to leave would unsubscribe the channel
 * the others still read (independent review, 4 December 2026).
 */
const ports = new WeakMap<EchoLike, ChannelPort>();

/** States in which pusher-js has given up connecting for now: an answer opened then goes to SSE at once. */
const DOWN_STATES: ReadonlySet<string> = new Set(['unavailable', 'failed']);

export function echoChannelPort(echo: EchoLike | null = getV2Echo() as unknown as EchoLike | null): ChannelPort | null {
  if (!echo) return null;
  let port = ports.get(echo);
  if (!port) ports.set(echo, (port = portFor(echo)));
  return port;
}

function portFor(echo: EchoLike): ChannelPort {
  /** How many sources read each channel now: the channel is left when the last one leaves. */
  const readers = new Map<string, number>();
  return {
    connectionDown() {
      return DOWN_STATES.has(pusherOf(echo)?.connection?.state ?? '');
    },
    join(channel, { onJoined, onRefused, onEvent }) {
      // `answers.{executionId}` from the server; Echo adds the `private-` prefix itself.
      const name = channel.replace(/^private-/, '');
      const subscription = echo.private(name);
      readers.set(name, (readers.get(name) ?? 0) + 1);
      let active = true;

      // Joined already (another source of this tab reads it): say so now, as the event will not come again.
      if (pusherOf(echo)?.channel?.(`private-${name}`)?.subscribed === true) {
        queueMicrotask(() => {
          if (active) onJoined();
        });
      }
      // Echo cannot unbind these two; `active` keeps a source that has left from hearing them.
      subscription.subscribed(() => {
        if (active) onJoined();
      });
      subscription.error(() => {
        if (active) onRefused();
      });
      // A leading dot: the server's own event names, not Laravel class names.
      const handlers = [FRAME_EVENT, BEAT_EVENT].map((event) => {
        const handler = (payload: unknown) => {
          if (active) onEvent(event, payload);
        };
        subscription.listen(`.${event}`, handler);
        return { event, handler };
      });

      return {
        leave: () => {
          if (!active) return;
          active = false;
          for (const { event, handler } of handlers) subscription.stopListening(`.${event}`, handler);
          const left = (readers.get(name) ?? 1) - 1;
          if (left > 0) {
            readers.set(name, left);
            return;
          }
          readers.delete(name);
          echo.leave(name);
        },
      };
    },
    onReconnect(callback) {
      const connection = pusherOf(echo)?.connection;
      if (!connection) return () => {};
      let dropped = false;
      const onChange = ({ current }: { previous: string; current: string }) => {
        if (current !== 'connected') {
          dropped = true;
        } else if (dropped) {
          dropped = false;
          callback();
        }
      };
      connection.bind('state_change', onChange);
      return () => connection.unbind('state_change', onChange);
    },
    onDropped(callback) {
      const connection = pusherOf(echo)?.connection;
      if (!connection) return () => {};
      // Connected, then not: a server restart or a network drop. pusher-js reconnects on its own;
      // the answer source decides how long a live answer waits for it.
      const onChange = ({ previous, current }: { previous: string; current: string }) => {
        if (previous === 'connected' && current !== 'connected') callback();
      };
      connection.bind('state_change', onChange);
      return () => connection.unbind('state_change', onChange);
    },
  };
}
