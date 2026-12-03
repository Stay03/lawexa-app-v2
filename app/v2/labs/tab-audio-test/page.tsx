import type { Metadata } from 'next';

import { TabAudioTestScreen } from '@/v2/features/tab-audio-test/TabAudioTestScreen';

/**
 * v2 `/labs/tab-audio-test`: can Lawexa record a call in another browser tab
 * (thread 19f0b34d, 3 December 2026)? A test page: signed-in accounts only,
 * linked from no menu; `v2/routes.manifest.ts` claims this EXACT path.
 */
export const metadata: Metadata = {
  title: 'Tab audio test',
  robots: { index: false, follow: false },
};

export default function V2TabAudioTestPage() {
  return <TabAudioTestScreen />;
}
