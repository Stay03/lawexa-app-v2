import localFont from 'next/font/local';

/**
 * Wrapped's type (Arthur's design system: Unbounded 900, plus 700 for Wrapped 2026, Inter 500 and 700), loaded only
 * by the /wrapped route. The CSS variables feed app/wrapped/wrapped.css; the
 * family names feed the share image's canvas, which draws with the same fonts.
 *
 * Served from our own files in app/fonts (card 8255ed8f, 2 Dec 2026), so the
 * GitHub build never fetches from Google: the files Google serves (Inter
 * 4.001 with its whole weight axis at the default optical size, Unbounded
 * 1.701 with its whole weight axis), declared for the weights asked for as
 * Google declares them (Inter 500 and 700, Unbounded 700 and 900), latin
 * preloaded and the other characters fetched only when needed. Licences:
 * app/fonts/OFL-*.txt.
 */

/** Unbounded beyond the latin block. Not preloaded: the browser fetches it only for a page that uses one of these characters. */
export const wrappedDisplayRest = localFont({
  src: [
    { path: '../fonts/unbounded-rest.woff2', weight: '700' },
    { path: '../fonts/unbounded-rest.woff2', weight: '900' },
  ],
  display: 'swap',
  preload: false,
  adjustFontFallback: false,
  variable: '--font-wrapped-display-rest',
  declarations: [
    { prop: 'font-family', value: 'Unbounded' },
    { prop: 'unicode-range', value: 'U+0460-052F, U+1C80-1C8A, U+20B4, U+2DE0-2DFF, U+A640-A69F, U+FE2E-FE2F, U+0301, U+0400-045F, U+0490-0491, U+04B0-04B1, U+2116, U+0102-0103, U+0110-0111, U+0128-0129, U+0168-0169, U+01A0-01A1, U+01AF-01B0, U+0300-0301, U+0303-0304, U+0308-0309, U+0323, U+0329, U+1EA0-1EF9, U+20AB, U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+0304, U+0308, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C4, U+2113, U+2C60-2C7F, U+A720-A7FF' },
  ],
});

/** Unbounded, the latin block (preloaded). */
export const wrappedDisplay = localFont({
  src: [
    { path: '../fonts/unbounded-latin.woff2', weight: '700' },
    { path: '../fonts/unbounded-latin.woff2', weight: '900' },
  ],
  display: 'swap',
  variable: '--font-wrapped-display',
  declarations: [
    { prop: 'font-family', value: 'Unbounded' },
    { prop: 'unicode-range', value: 'U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD' },
  ],
});

/** Inter beyond the latin block. Not preloaded: the browser fetches it only for a page that uses one of these characters. */
export const wrappedBodyRest = localFont({
  src: [
    { path: '../fonts/inter-rest.woff2', weight: '500' },
    { path: '../fonts/inter-rest.woff2', weight: '700' },
  ],
  display: 'swap',
  preload: false,
  adjustFontFallback: false,
  variable: '--font-wrapped-body-rest',
  declarations: [
    { prop: 'font-family', value: 'Inter' },
    { prop: 'unicode-range', value: 'U+0460-052F, U+1C80-1C8A, U+20B4, U+2DE0-2DFF, U+A640-A69F, U+FE2E-FE2F, U+0301, U+0400-045F, U+0490-0491, U+04B0-04B1, U+2116, U+1F00-1FFF, U+0370-0377, U+037A-037F, U+0384-038A, U+038C, U+038E-03A1, U+03A3-03FF, U+0102-0103, U+0110-0111, U+0128-0129, U+0168-0169, U+01A0-01A1, U+01AF-01B0, U+0300-0301, U+0303-0304, U+0308-0309, U+0323, U+0329, U+1EA0-1EF9, U+20AB, U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+0304, U+0308, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C4, U+2113, U+2C60-2C7F, U+A720-A7FF' },
  ],
});

/** Inter, the latin block (preloaded). */
export const wrappedBody = localFont({
  src: [
    { path: '../fonts/inter-latin.woff2', weight: '500' },
    { path: '../fonts/inter-latin.woff2', weight: '700' },
  ],
  display: 'swap',
  variable: '--font-wrapped-body',
  declarations: [
    { prop: 'font-family', value: 'Inter' },
    { prop: 'unicode-range', value: 'U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD' },
  ],
});

/** The classes that put every Wrapped face on the page (the /wrapped layout). */
export const wrappedFontVariables = [wrappedDisplay, wrappedDisplayRest, wrappedBody, wrappedBodyRest].map((font) => font.variable).join(' ');

export const wrappedFontFamilies = {
  display: wrappedDisplay.style.fontFamily,
  body: wrappedBody.style.fontFamily,
};
