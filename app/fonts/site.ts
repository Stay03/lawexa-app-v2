import localFont from "next/font/local";

/*
 * The site's two typefaces, served from our own files (card 8255ed8f, 2 Dec
 * 2026): next/font/google fetched them from Google during the GitHub build,
 * and the build failed once when that fetch did. The files in app/fonts are
 * the same versions Google serves (Comfortaa 3.105, Fraunces 1.000), with the
 * same axes next/font asked for (Comfortaa wght 300-700; Fraunces opsz, wght,
 * SOFT and WONK), split the way Google splits them: latin preloaded, every
 * other character in a second file fetched only when a page needs it. Both
 * halves share one family name, so the look is unchanged. Licences: OFL-*.txt.
 */

/** Comfortaa beyond the latin block. Not preloaded: the browser fetches it only for a page that uses one of these characters. */
export const comfortaaRest = localFont({
  src: "./comfortaa-rest.woff2",
  weight: "300 700",
  display: "swap",
  preload: false,
  adjustFontFallback: false,
  variable: "--font-comfortaa-rest",
  declarations: [
    { prop: "font-family", value: "Comfortaa" },
    { prop: "unicode-range", value: "U+0460-052F, U+1C80-1C8A, U+20B4, U+2DE0-2DFF, U+A640-A69F, U+FE2E-FE2F, U+0301, U+0400-045F, U+0490-0491, U+04B0-04B1, U+2116, U+0370-0377, U+037A-037F, U+0384-038A, U+038C, U+038E-03A1, U+03A3-03FF, U+0102-0103, U+0110-0111, U+0128-0129, U+0168-0169, U+01A0-01A1, U+01AF-01B0, U+0300-0301, U+0303-0304, U+0308-0309, U+0323, U+0329, U+1EA0-1EF9, U+20AB, U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+0304, U+0308, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C4, U+2113, U+2C60-2C7F, U+A720-A7FF" },
  ],
});

/** Comfortaa, the latin block (preloaded). */
export const comfortaa = localFont({
  src: "./comfortaa-latin.woff2",
  weight: "300 700",
  display: "swap",
  variable: "--font-comfortaa",
  declarations: [
    { prop: "font-family", value: "Comfortaa" },
    { prop: "unicode-range", value: "U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD" },
  ],
});

/** Fraunces beyond the latin block. Not preloaded: the browser fetches it only for a page that uses one of these characters. */
export const frauncesRest = localFont({
  src: "./fraunces-rest.woff2",
  weight: "100 900",
  display: "swap",
  preload: false,
  adjustFontFallback: false,
  variable: "--font-fraunces-rest",
  declarations: [
    { prop: "font-family", value: "Fraunces" },
    { prop: "unicode-range", value: "U+0102-0103, U+0110-0111, U+0128-0129, U+0168-0169, U+01A0-01A1, U+01AF-01B0, U+0300-0301, U+0303-0304, U+0308-0309, U+0323, U+0329, U+1EA0-1EF9, U+20AB, U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+0304, U+0308, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C4, U+2113, U+2C60-2C7F, U+A720-A7FF" },
  ],
});

/** Fraunces, the latin block (preloaded). */
export const fraunces = localFont({
  src: "./fraunces-latin.woff2",
  weight: "100 900",
  display: "swap",
  variable: "--font-fraunces",
  declarations: [
    { prop: "font-family", value: "Fraunces" },
    { prop: "unicode-range", value: "U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD" },
  ],
});

/** The classes that put every face on the page (the root layout's <html>). */
export const siteFontVariables = [comfortaa, comfortaaRest, fraunces, frauncesRest].map((font) => font.variable).join(" ");
