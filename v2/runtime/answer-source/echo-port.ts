import { getV2Echo } from '@/v2/runtime/realtime/echo';
import { BEAT_EVENT, FRAME_EVENT } from './contract';
import type { ChannelPort } from './reverb-source';

/**
 * The answer source's way into the Reverb connection the app already keeps
 * open (v2/runtime/realtime/echo.ts, owned by the spine). Joining an answer's
 * channel never opens a second connection; leaving it never closes the one
 * there is.
 */

/** The part of pusher-js's connection this reads: its state changes. */
interface ConnectionLike {
  bind(event: 'state_change', callback: (states: { previous: string; current: string }) => void): void;
  unbind(event: 'state_change', callback: (states: { previous: string; current: string }) => void): void;
}

export function echoChannelPort(): ChannelPort | null {
  const echo = getV2Echo();
  if (!echo) return null;
  return {
    join(channel, { onJoined, onRefused, onEvent }) {
      // `answers.{executionId}` from the server; Echo adds the `private-` prefix itself.
      const name = channel.replace(/^private-/, '');
      const subscription = echo.private(name);
      subscription.subscribed(onJoined);
      subscription.error(onRefused);
      // A leading dot: the server's own event names, not Laravel class names.
      for (const event of [FRAME_EVENT, BEAT_EVENT]) {
        subscription.listen(`.${event}`, (payload: unknown) => onEvent(event, payload));
      }
      return { leave: () => echo.leave(name) };
    },
    onReconnect(callback) {
      const connection = (echo.connector as unknown as { pusher?: { connection?: ConnectionLike } }).pusher?.connection;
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
  };
}
