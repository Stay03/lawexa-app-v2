import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ImageResponse } from 'next/og';

import type { LinkCard, LinkCardDetail } from '@/lib/og/link-cards';

/**
 * The share card every Lawexa link unfurls with (Stay picked B2 on 2 December
 * 2026, thread 44c7dd83; the 19 cards checked by Techlead the same day). The
 * pillar and the word on a warm canvas at the left; a white sheet on the right
 * whose small grey line starts with the link's type in plain words ("Case ·
 * Supreme Court of Nigeria, 2026"), the title in the serif under it, then one
 * detail: a gold citation or count, an italic excerpt, a plain line, a score
 * to beat, or a Space's member initials.
 *
 * The words sit inside x 301 to 901 so WhatsApp's square crop of the card
 * (x 285 to 915) still shows them whole.
 *
 * Fonts and the mark are vendored beside this file (OFL-1.1 fonts from
 * Fontsource; the pillar cut from the logo), read once per server instance.
 * A failed read never fails the image: the card renders in the bundled
 * default sans and without the mark.
 */

export const LINK_CARD_SIZE = { width: 1200, height: 630 };

const T = {
  navy: '#0F1B2D',
  ivory: '#F2EDE1',
  gold: '#C9A227',
  goldOnWhite: '#8A6D0B',
  ink: '#151A22',
  muted: '#5D6370',
  canvas: '#F3F2EE',
  hairline: '#E4E1D8',
};

type Font = { name: string; data: Buffer; weight: 400 | 500 | 600 | 700; style: 'normal' | 'italic' };
interface Assets {
  fonts: Font[];
  mark: string | null;
}

let assetsPromise: Promise<Assets> | null = null;

function loadAssets(): Promise<Assets> {
  const dir = join(process.cwd(), 'app', 'api', 'og', '_card');
  const read = (file: string) => readFile(join(dir, file));
  assetsPromise ??= Promise.all([
    Promise.all([
      read('fraunces-600.woff'),
      read('fraunces-400-italic.woff'),
      read('geist-400.woff'),
      read('geist-500.woff'),
      read('comfortaa-700.woff'),
    ]).then(
      ([serif, serifItalic, sans, sansMedium, word]): Font[] => [
        { name: 'Fraunces', data: serif, weight: 600, style: 'normal' },
        { name: 'Fraunces', data: serifItalic, weight: 400, style: 'italic' },
        { name: 'Geist', data: sans, weight: 400, style: 'normal' },
        { name: 'Geist', data: sansMedium, weight: 500, style: 'normal' },
        { name: 'Comfortaa', data: word, weight: 700, style: 'normal' },
      ],
      () => [],
    ),
    read('mark.png').then(
      (png) => `data:image/png;base64,${png.toString('base64')}`,
      () => null,
    ),
  ]).then(([fonts, mark]) => ({ fonts, mark }));
  return assetsPromise;
}

/** The title's size: shorter titles stand larger. */
export function titleSize(title: string): number {
  if (title.length <= 24) return 66;
  if (title.length <= 36) return 58;
  if (title.length <= 60) return 48;
  return 42;
}

/** The small line: the type, then what follows it. */
export function smallLine(card: Pick<LinkCard, 'kind' | 'where'>): string {
  return card.where ? `${card.kind}  ·  ${card.where}` : card.kind;
}

function Detail({ detail }: { detail: LinkCardDetail }) {
  if ('gold' in detail) {
    // A case's law report citation sits on its own line under Lawexa's (thread 95471daa).
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 24, color: T.goldOnWhite, fontSize: 28, fontWeight: 500 }}>
        <div style={{ display: 'flex' }}>{detail.gold}</div>
        {detail.goldNext ? <div style={{ display: 'flex' }}>{detail.goldNext}</div> : null}
      </div>
    );
  }
  if ('excerpt' in detail) {
    return (
      <div style={{ display: 'flex', marginTop: 22, color: T.muted, fontFamily: 'Fraunces', fontStyle: 'italic', fontSize: 28, lineHeight: 1.35 }}>
        {`“${detail.excerpt}”`}
      </div>
    );
  }
  if ('line' in detail) {
    return <div style={{ display: 'flex', marginTop: 22, color: T.muted, fontSize: 26, lineHeight: 1.4 }}>{detail.line}</div>;
  }
  if ('score' in detail) {
    return (
      <div style={{ display: 'flex', marginTop: 24, alignItems: 'baseline', gap: 10, color: T.goldOnWhite }}>
        <div style={{ display: 'flex', fontFamily: 'Fraunces', fontWeight: 600, fontSize: 56 }}>{detail.score}</div>
        <div style={{ display: 'flex', fontSize: 24, color: T.muted }}>{detail.scoreWord}</div>
      </div>
    );
  }
  return (
    <div style={{ display: 'flex', marginTop: 24, alignItems: 'center', gap: 14 }}>
      <div style={{ display: 'flex' }}>
        {detail.people.slice(0, 4).map((initials, index) => (
          <div
            key={index}
            style={{
              display: 'flex',
              width: 48,
              height: 48,
              borderRadius: 999,
              background: index % 2 ? T.navy : T.gold,
              color: index % 2 ? T.ivory : T.navy,
              border: '3px solid #fff',
              marginLeft: index ? -12 : 0,
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: 17,
              fontWeight: 500,
            }}
          >
            {initials}
          </div>
        ))}
      </div>
      <div style={{ display: 'flex', color: T.muted, fontSize: 24 }}>{detail.peopleLine}</div>
    </div>
  );
}

function Card({ card, mark }: { card: LinkCard; mark: string | null }) {
  return (
    <div style={{ display: 'flex', width: '100%', height: '100%', background: T.canvas, fontFamily: 'Geist' }}>
      <div style={{ display: 'flex', width: 250, flexDirection: 'column', alignItems: 'center', justifyContent: 'space-between', padding: '64px 0 54px' }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {mark ? <img src={mark} width={86} height={94} alt="" /> : <div style={{ display: 'flex' }} />}
        <div style={{ display: 'flex', color: T.goldOnWhite, fontFamily: 'Comfortaa', fontWeight: 700, fontSize: 30 }}>lawexa</div>
      </div>
      <div
        style={{
          display: 'flex',
          flex: 1,
          marginTop: 56,
          background: '#FFFFFF',
          borderTopLeftRadius: 30,
          border: `1px solid ${T.hairline}`,
          boxShadow: '0 18px 50px rgba(15,27,45,0.10)',
          flexDirection: 'column',
          padding: '40px 70px 0 50px',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
          <div style={{ display: 'flex', color: T.muted, fontSize: 22 }}>lawexa.com</div>
        </div>
        <div style={{ display: 'flex', flex: 1, flexDirection: 'column', justifyContent: 'center', maxWidth: 600, paddingBottom: 40 }}>
          <div style={{ display: 'flex', color: T.muted, fontSize: 26, marginBottom: 16 }}>{smallLine(card)}</div>
          <div style={{ display: 'flex', color: T.ink, fontFamily: 'Fraunces', fontWeight: 600, fontSize: titleSize(card.title), lineHeight: 1.12, letterSpacing: -0.4 }}>
            {card.title}
          </div>
          {card.detail ? <Detail detail={card.detail} /> : null}
        </div>
      </div>
    </div>
  );
}

/**
 * How long a card may be kept. A real card ten minutes (a title edit shows
 * soon); a fallback, drawn because a read failed or found nothing, never: an
 * API error at the first fetch must not leave WhatsApp or a CDN holding the
 * wrong card (Techlead's review, 2 December 2026).
 */
export const CARD_CACHE = 'public, max-age=600, s-maxage=600';
export const FALLBACK_CACHE = 'no-store';

/**
 * The card as a 1200 x 630 PNG response. `fallback` for a card drawn in place
 * of the real one; `canTurnPrivate` for a thing its owner can make private
 * at any moment (a chat, a radar report, a quiz, an invite): its card is not
 * kept either, so un-sharing takes the card away at once (thread 44c7dd83).
 */
export async function linkCardImage(
  card: LinkCard,
  { fallback = false, canTurnPrivate = false }: { fallback?: boolean; canTurnPrivate?: boolean } = {},
): Promise<ImageResponse> {
  const { fonts, mark } = await loadAssets();
  return new ImageResponse(<Card card={card} mark={mark} />, {
    ...LINK_CARD_SIZE,
    ...(fonts.length > 0 ? { fonts } : {}),
    headers: { 'Cache-Control': fallback || canTurnPrivate ? FALLBACK_CACHE : CARD_CACHE },
  });
}
