import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
  ]),

  // --- v2 import boundaries (phase-1 WP3) -----------------------------------
  // Keeps the v2 overhaul layer decoupled from v1. Uses `import/no-restricted-
  // paths` (from eslint-plugin-import, already registered + alias-resolving via
  // eslint-config-next). The two directions live in separate config objects
  // scoped to disjoint file sets, so neither overrides the other.

  // Forward boundary: v2 code may import `lib/api`, `types`, `lib/constants`,
  // and pure utils — but NOT v1 experience code, so v2 can't silently re-couple
  // to the surface it's replacing.
  {
    files: [
      "v2/**/*.{js,mjs,cjs,jsx,ts,tsx,mts,cts}",
      "app/v2/**/*.{js,mjs,cjs,jsx,ts,tsx,mts,cts}",
    ],
    rules: {
      "import/no-restricted-paths": [
        "error",
        {
          zones: [
            {
              target: ["./v2", "./app/v2"],
              from: "./components",
              // PERMANENT primitive-layer policy (phase-2 "medium pivot",
              // docs/v2-docs/phases/phase-2-design-language/plan.md): the shadcn
              // `components/ui/**` and prompt-kit `components/prompt-kit/**` are
              // library-derived shared primitives — NOT v1 feature code — so v2
              // builds on them directly and never forks them. Every OTHER
              // `components/**` path stays v1 feature code and remains blocked.
              except: ["ui", "prompt-kit"],
              message:
                "v2 must not import v1 feature components. Only components/ui and components/prompt-kit are allowed — they are the shared primitive layer (permanent policy, phase-2 medium pivot).",
            },
            {
              target: ["./v2", "./app/v2"],
              from: "./lib/hooks",
              message:
                "v2 must not import v1 hooks — build a v2 feature queries.ts / hook instead.",
            },
            {
              target: ["./v2", "./app/v2"],
              from: "./lib/stores",
              // `lib/stores/authStore` is the sanctioned v1→v2 token bridge
              // (read by session-sync). Extension required so the resolved
              // file path matches the exception exactly.
              except: ["authStore.ts"],
              message:
                "v2 must not import v1 stores (lib/stores/authStore is the only exception — the sanctioned token bridge).",
            },
            {
              target: ["./v2", "./app/v2"],
              from: "./lib/contexts",
              message:
                "v2 must not import v1 React contexts — use the v2 runtime/session DAL instead.",
            },
            {
              target: ["./v2", "./app/v2"],
              from: "./providers",
              message:
                "v2 must not import v1 providers — v2 mounts its own runtime providers.",
            },
            {
              target: ["./v2", "./app/v2"],
              from: "./lib/realtime",
              message:
                "v2 must not import the v1 Echo singleton — the v2 realtime spine (phase 5) owns sockets.",
            },
            {
              target: ["./v2", "./app/v2"],
              from: "./lib/firebase",
              message:
                "v2 must not import the v1 firebase wiring — v2 push lands with the phase-5 notification spine.",
            },
          ],
        },
      ],
    },
  },

  // Reverse boundary: v1 code (everything outside v2/app-v2, and proxy.ts which
  // legitimately wires the switch) may NOT reach into v2, except the two
  // sanctioned switch touchpoints. Scoped via `ignores` so the rule runs only
  // on v1 files, letting the zone target the whole tree.
  //
  // `app/sw.js/**` is v2's service-worker route. It lives at the root path
  // because a worker's scope is its script's folder and the worker must cover
  // "/", and it is reached only by a browser that a v2 page registered. It
  // ships in no page bundle, so importing v2 there pulls nothing toward v1.
  {
    files: ["**/*.{js,mjs,cjs,jsx,ts,tsx,mts,cts}"],
    ignores: ["v2/**", "app/v2/**", "proxy.ts", "app/sw.js/**"],
    rules: {
      "import/no-restricted-paths": [
        "error",
        {
          zones: [
            {
              target: ".",
              from: "./v2",
              // The sanctioned crossings, all dependency-free contract modules
              // that pull no v2 runtime toward the v1 bundle: `@/v2/cookie`,
              // `@/v2/stream-style` and `@/v2/search-position` (the three v2
              // preference surfaces in DeveloperSettings) and
              // `@/v2/routes.manifest` (proxy).
              //
              // `bar-tuning.ts` earns its place on the same terms, and is the
              // most temporary of them: it exists so the owner can choose the
              // top bar's treatment on his own phone (17 August 2026), and it
              // is expected to be deleted with the losing treatment once he
              // has. It imports `useSyncExternalStore` and nothing else.
              //
              // `bar-colour-test.ts` earns its place on the same terms and is
              // the most temporary of the lot: it exists ONLY to answer whether
              // the installed app reads the page's bar instruction at all
              // (2 September 2026), because two sources currently hold the same
              // colour and looking at the bar cannot separate them. It comes out
              // as soon as that is answered. `useSyncExternalStore` and nothing
              // else.
              //
              // `search-position.ts` earns its place on the same terms as
              // `stream-style.ts`: it imports `useSyncExternalStore` from React
              // and nothing else at all — no v2 type, no v2 runtime, no
              // transitive edge into the v2 tree — so adding it to the v1
              // settings card cannot pull the v2 bundle behind it.
              //
              // `features/conversations/admin-view/AdminTranscript.tsx` is the
              // one crossing that DOES carry v2 runtime, on purpose: the admin
              // conversation view draws a chat with the owner's own v2 rows
              // (Stay, thread 085a980c; Techlead's yes, 25 November 2026). It
              // is the single entry file, it mounts every v2 provider and style
              // the rows need itself, and only the admin conversation page
              // imports it, so the v2 rows load on that route alone.
              //
              // `features/private-items/TemplateDocument.tsx` is the second
              // crossing that carries v2 runtime, on purpose: the admin
              // template page draws a template's text as it reads, with its
              // layout and blanks, the same page the person's own templates
              // use (Techlead's yes, 2 December 2026, thread 9ae498ae). It
              // brings the draft panel's document walker and its three
              // stylesheets with it, and only the admin template page imports
              // it. Any other v1 import of v2 still fails here.
              except: [
                "cookie.ts",
                "routes.manifest.ts",
                "stream-style.ts",
                "search-position.ts",
                "bar-tuning.ts",
                "bar-colour-test.ts",
                "features/conversations/admin-view/AdminTranscript.tsx",
                "features/private-items/TemplateDocument.tsx",
              ],
              message:
                "v1 code must not import from v2 (only @/v2/cookie, @/v2/stream-style, @/v2/search-position, @/v2/bar-tuning, @/v2/bar-colour-test, @/v2/routes.manifest the admin conversation view's AdminTranscript and the admin template page's TemplateDocument are sanctioned crossings).",
            },
          ],
        },
      ],
    },
  },
  // The admin conversation view's transcript is the one v2 module v1 code may import (above), and only its
  // admin page may: any other importer would carry the v2 rows into another v1 bundle (review of 7ed967c8).
  {
    files: ["**/*.{js,mjs,cjs,jsx,ts,tsx,mts,cts}"],
    ignores: ["v2/**", "app/v2/**", "components/admin/conversations/AdminConversationScreen.tsx"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["@/v2/features/conversations/admin-view/*", "**/v2/features/conversations/admin-view/*"],
              message:
                "Only components/admin/conversations/AdminConversationScreen.tsx may import the admin conversation view's transcript.",
            },
          ],
        },
      ],
    },
  },
]);

export default eslintConfig;
