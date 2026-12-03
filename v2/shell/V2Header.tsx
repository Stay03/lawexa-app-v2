'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Blocks, ChevronLeft, Menu, ShieldCheck } from 'lucide-react';

import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import { SidebarTrigger, useSidebar } from '@/components/ui/sidebar';
import type { SessionUser } from '@/v2/runtime/session';
import { useBackTo } from '@/v2/runtime/back-to';
import {
  useCollabHeader,
  type CollabHeaderContext,
} from '@/v2/features/collab/shell/collab-header';
import { parseCollabRoute } from '@/v2/features/collab/shell/collab-route';
import {
  CollabHeaderBack,
  CollabHeaderRailToggle,
  CollabHeaderTitle,
} from '@/v2/features/collab/shell/CollabHeaderSlot';
import { LogoMark, LogoWordmark } from './Logo';
import { V2NotificationBell } from './V2NotificationBell';
import { V2HeaderMenu } from './V2HeaderMenu';
import { HomeTabs } from './HomeTabs';
import { homeBarLabel, homeTabForPath } from './home-tabs';
import { useHeaderContext } from './header-context';
import { useHeaderPlace, type HeaderPlace } from './header-place';
import { FOCUS_RING } from './designs/modules';
import { pushedScreenFor, type PushedScreen } from './pushed-route';
import { hasOpenBar } from './top-level-route';
import { useShownPathname } from './move-first';
import { SCREEN_BAR_ACTION_ID, useScreenContext } from './screen-context';
import { NO_BREADCRUMB_DATA, breadcrumbTrail } from './breadcrumb-trail';
import { V2Breadcrumb } from './V2Breadcrumb';
import { isAccountRole } from '@/v2/runtime/account';

/**
 * THE SEE-THROUGH BAR'S CONTROLS, on a top-level screen below `md:` — a SOLID
 * disc each, and the only thing the bar paints in its own right.
 *
 * With no plate behind the bar (the only thing behind it is a thin strip that
 * treats what scrolls past without hiding it: see the see-through block in
 * `shell.css`), a `ghost` control is a bare glyph floating over
 * whatever text happens to be sliding past it. The owner watched both apps and
 * was explicit about which one is right: Claude's bare glyphs let text crowd
 * the controls and he disliked it; ChatGPT's controls sit in solid filled
 * circles, and that is what this is.
 *
 * Below `md:` only, because that is the only place the bar goes see-through. At
 * `md:` and up the bar keeps its plate and its controls keep the ghost
 * treatment they have always had.
 *
 * ── THE OWNER PICKED THIS, TWICE, AND A ROUND TALKED ITSELF OUT OF IT ──────
 * He chose "option 3" off a page of three working mock-ups: solid buttons,
 * nothing behind them, and the words travelling through the gap between them as
 * they scroll. He then said "option 3 but refined", "refined" was read as the
 * edge fade in his ChatGPT recordings, and the discs went translucent AND the
 * fade got stronger — two steps in the direction he had already ruled out.
 *
 * His correction, 16 August: "I like the buttons as they are, but you remember
 * option 3 in your artifact and how there's nothing at the header just the
 * buttons? That's what I want."
 *
 * THE MOCK-UP SETTLES THE AMBIGUITY IN "AS THEY ARE". Read alone, that clause
 * could mean the glass discs he was looking at when he typed it. It does not:
 * option 3 in the artifact is the only one of the three whose buttons have a
 * ground at all (`.btn.solid { background: var(--chip) }` — flat, opaque, no
 * blur, no ring, the other two are bare glyphs), and he named option 3 in the
 * same sentence. So: opaque disc, no ring, no blur, and nothing behind the bar.
 *
 * WHAT THIS COSTS, ACCEPTED WITH HIS EYES OPEN: a long title now runs behind a
 * button and out the other side rather than dissolving. That is what option 3
 * IS, and it is drawn that way in the mock-up he chose.
 *
 * ── AND THEN HE ASKED FOR THE GLASS ───────────────────────────────────────
 * Seeing it live: "Good, it's not complete see through, close to what I want.
 * Now I just need some little blur on that top header side, enough blur that
 * the text is still readable." So a `backdrop-filter` strip went in BEHIND
 * these discs, which are unchanged and stay unchanged: he said he likes the
 * buttons as they are, and the strip sits at `z-index: -1` precisely so it
 * frosts the page and never them. It is a blur, not the haze he rejected
 * twice: every word stays on the screen and stays legible through it.
 *
 * ── AND THEN: "MAYBE A FADE SEEMS BETTER, THE BLUR FEELS WEIRD" ───────────
 * A light wash was built as the alternative and both were filmed for him. The
 * choice is one constant in `AppShell.tsx`; the blur is still what ships, and
 * THESE DISCS ARE THE SAME EITHER WAY — the strip is at `z-index: -1` under
 * both treatments, so whichever he picks, the buttons he said he likes are
 * untouched by it.
 */
const OPEN_BAR_CONTROL =
  'max-md:bg-secondary max-md:text-foreground max-md:shadow-sm';

/**
 * V2Header — the top bar, deliberately UNCROWDED (a binding owner decision).
 * Three regions on a `1fr auto 1fr` grid so the middle is the TRUE visual centre
 * of the bar regardless of how wide the left/right clusters get (owner #29):
 *
 *  - LEFT (grid col 1): the nav/brand cluster.
 *    - Mobile (`md:hidden`): the hamburger (keeps `id="v2-nav-trigger"`, the
 *      focus-restore target for V2Drawer's `onCloseAutoFocus` — DO NOT CHANGE)
 *      plus the compact square LogoMark.
 *    - Desktop (`hidden md:*`): `SidebarTrigger` (slides the rail off-canvas), the
 *      wordmark ONLY while the rail is collapsed (the expanded rail already shows
 *      it), a separator, and a ROUTE-AWARE breadcrumb label (owner #43). The label
 *      is a quiet CATEGORY ("Home" / "Case"), never the specific title — the
 *      centre already carries that, so the left stays uncrowded and never
 *      duplicates it. Routes with no category hide the label + its separator.
 *    - On a TRAIL route (a space, a channel, a chat, a statute, a case, a
 *      folder, a note; the full list is in `breadcrumb-trail.ts`) the
 *      label's slot holds the breadcrumb trail instead (`V2Breadcrumb`, Arthur,
 *      16 October 2026). The centre is empty from `md:` up on every one of
 *      those routes, so there it is hidden and the left column takes its room:
 *      the trail can then print a statute's whole name. The grid keeps its
 *      three tracks below `md:` and on every other route.
 *  - CENTRE (grid col 2, auto): route-scoped (owner #43, option A). On the home
 *    (`/`, `/work`, `/study`) it is the `HomeTabs` product control (owner #34);
 *    on every other route it surfaces that route's published context — the title
 *    (+ a compact confidential badge), skeleton-first while it resolves. `HeaderCenter`
 *    cross-fades the two symmetrically. Equal `1fr` side columns keep it dead-centre;
 *    both clusters fit inside their track down to 320px.
 *
 * ── THE COLLAB ROUTE CONTEXT (phase-5 redesign) ────────────────────────────
 * Inside a space, a title is not enough: the reader has to know which SPACE
 * they are in and be able to get out of the channel and into its list. So
 * `v2/features/collab/shell/collab-header.ts` publishes a richer context and,
 * WHEN AND ONLY WHEN it is present, three things change — the mobile logo mark
 * becomes a back chevron, a channel-list toggle appears between `md:` and
 * `lg:`, and the centre carries the space crest with the channel name over the
 * space name BELOW `md:` only.
 *
 * THE CENTRE GOES EMPTY AT `md:` AND UP ON THESE ROUTES, deliberately: that is
 * where the channel screen's own `PlaceHeader` starts naming the channel and
 * its space directly under this bar, and printing the same name twice on one
 * screen is worse than printing it once. The generic `RouteContext` is not used
 * as a fallback there either — it would put the same title back.
 *
 * Everything else, on every other route, is untouched: no context, no swap,
 * byte-identical header.
 *  - RIGHT (grid col 3): at most TWO controls (owner #28) — the notification bell
 *    (hidden for guests) and the overflow menu (`V2HeaderMenu`), which draws
 *    only on a screen with actions of its own. Theme and Settings live in the
 *    account menu at the foot of the sidebar (Stay, 26 October 2026).
 *
 * Visibility is CSS-driven (`md:` variants), not `useIsMobile()`, so the correct
 * bar paints before hydration with no flash.
 *
 * ── A SCREEN YOU PUSHED INTO WEARS A DIFFERENT BAR (phase 7) ───────────────
 * The owner's rule, taken from the Claude and ChatGPT phone apps: a top-level
 * screen has the hamburger and puts its title in the PAGE; a screen you pushed
 * into has a BACK ARROW and puts its title in the BAR. Never both controls,
 * never both titles.
 *
 * Which one this is comes from `pushed-route.ts`, off the pathname, for the
 * same reason `screenOwnsPhoneBar` does: a published signal answers a paint
 * late, and the reader sees the hamburger swap to a chevron and the title jump
 * from the page into the bar. So on a pushed screen:
 *
 *   - the hamburger is GONE (there is one way out of a pushed screen, and it is
 *     back), replaced in the same slot by the back control;
 *   - the LogoMark is gone with it: the phone needs an "up" more than a second
 *     brand mark, which is the trade the collab routes already made;
 *   - the centre carries the screen's title BELOW `md:` only, and the page
 *     carries it from `md:` up, so exactly one title is on screen at any width.
 *
 * A DOCUMENT screen (a case, a statute, a note) is the deliberate exception:
 * its masthead is the document's own first page, so the page keeps the title at
 * every width and the bar carries none. See `PushedTitle` in `pushed-route.ts`.
 *
 * ── AND ON A TOP-LEVEL SCREEN THE BAR STOPS BEING A BAR (phase 10) ─────────
 * The other half of that rule, from the same recordings. A screen you did NOT
 * push into carries no title in the bar, so there is nothing left for the bar
 * to be: below `md:` there is no plate behind it, the content scrolls
 * underneath through a strip of frosted glass, and its controls sit on the page
 * as solid round buttons ({@link OPEN_BAR_CONTROL}). The structural half — the
 * collapsed header row, the content's resting padding, the glass and what it
 * costs — is in `shell.css`; which screens those are is `top-level-route.ts`.
 *
 * Three things follow here:
 *
 *   - the CENTRE goes empty at every width, because the title has moved into
 *     the page body (`ScreenTitle`). The home keeps the Chat|Work|Study strip,
 *     which is a control and not a title;
 *   - those screens no longer call `setHeaderContext`, so `title` is null on
 *     them and nothing can put a second name on the screen;
 *   - the hamburger, the bell and the overflow menu wear the solid circle. The
 *     brand mark does not: it is a mark, legible on any ground, and it is the
 *     one thing on this bar that is not a control.
 */
export function V2Header({ user }: { user: SessionUser | null }) {
  const { setOpenMobile, state } = useSidebar();
  // The tap's destination while a move-first frame shows, so the bar changes
  // with the frame and not a round trip later (`useShownPathname`).
  const pathname = useShownPathname();
  // CONSUMES the route context another feature PUBLISHES (header-context.ts): the
  // conversation screen sets {title, confidential} once its history resolves, and
  // may update the title later (async name generation). `title` is null until then.
  const { title, confidential } = useHeaderContext();
  // The place under the title (header-place.ts): a chat in a space names the
  // space there, as a link to it. `null` everywhere else.
  const place = useHeaderPlace();
  // Present only inside a space (`/spaces/{uuid}`, `/channels/{uuid}`), where
  // the collab frame publishes it. `null` everywhere else, and every branch
  // below falls back to exactly what it did before.
  const collab = useCollabHeader();
  // The bell belongs to an account; a guest pass has no notifications.
  const signedIn = !!user && isAccountRole(user.role);
  const railCollapsed = state === 'collapsed';

  // Every home ROUTE shows the tab control, not just the root — Work and Study are
  // their own paths now (see v2/shell/home-tabs.ts).
  const homeTab = homeTabForPath(pathname ?? '');
  const isHome = homeTab !== null;
  // Routes that EXPECT context show a title skeleton while it's null (skeleton-first)
  // instead of an empty centre. A route opts in when its title is LATE — fetched
  // rather than known — which is true of a conversation and of a case, and false
  // of `/cases` itself (a literal string, published on mount, so it simply
  // cross-fades in with no skeleton).
  const path = pathname ?? '';
  const isConversation = path.startsWith('/c/');
  const isCase = /^\/cases\/[^/]/.test(path);
  // A case no longer publishes a bar title at all (its masthead is its title —
  // see `pushed-route.ts`), so the only route left that expects one is a
  // conversation. A pushed screen answers this question for itself below.
  const expectsContext = isConversation;
  /**
   * ONE BAR ON A PHONE, DECIDED BY THE ADDRESS AND NOTHING ELSE.
   *
   * A channel screen carries its own bar below `md:` and this one stands down
   * (mobile overhaul, phase 3). That used to be a signal the collab frame
   * PUBLISHED once its channel query landed — which meant the answer arrived
   * two paints late, and the phone showed the shell's bar, then the screen's,
   * with the channel's name jumping between them. The owner filmed it: "double
   * skeleton, the title jumping from place to place".
   *
   * Which screen owns the bar is a fact about the ROUTE. `/channels/{uuid}`
   * always has a screen bar; `/spaces/{uuid}` never does. So it is read off the
   * pathname, synchronously, before any request — the same answer on the server
   * render, the first client paint and every paint after it.
   *
   * THE OTHER HALF OF THIS RULE LIVES IN `ChannelScreen`: on this route the
   * screen must paint a bar in EVERY state it can be in, refusals included,
   * because this one is no longer there to fall back on.
   */
  const collabRoute = parseCollabRoute(path);
  const screenOwnsPhoneBar = collabRoute.kind === 'channel';
  /**
   * IS THIS A SCREEN THE READER PUSHED INTO? Off the address, never a publish
   * (see the docblock). The collab routes are pushed too, and answer it from
   * the same place — the route, not the context, so the hamburger never paints
   * on `/spaces/{uuid}` before the crest arrives.
   */
  const pushed = pushedScreenFor(path);
  const isPushed = pushed !== null || collabRoute.kind !== 'none';
  /**
   * IS THIS A SCREEN THE READER DID NOT PUSH INTO? The other half of the same
   * grammar, off the same kind of table (`top-level-route.ts`) for the same
   * reason: a published answer arrives a paint late, and here that paint is the
   * whole page jumping by the bar's height as the bar goes transparent.
   *
   * The two tables are disjoint, so this is never true at the same time as
   * `isPushed`. It is not asserted at runtime because it cannot be made true by
   * anything but an edit to one of the two tables, and both carry the rule.
   */
  // A conversation wears the same open bar (`hasOpenBar`): its title is in the
  // transcript's masthead, so the centre stays empty here too.
  const isTopLevel = hasOpenBar(path);
  // The two things a pushed screen's ADDRESS cannot know: a data-derived parent
  // and the screen's own menu rows. Guarded by the pathname it was published
  // for, so nothing here can outlive its screen.
  const screen = useScreenContext(path);
  const back = screen?.back ?? null;
  const barAction = screen?.barAction ?? null;
  const BarIcon = barAction?.action.icon ?? null;
  // Quiet orientation label for the left cluster — a category, NOT the title.
  // None on a chat: its bar matches the chats list page's (Stay, 13 October
  // 2026: a chat should look like the list page), and its title is the masthead.
  // A trail takes this slot where there is one (below), so "Case" now shows
  // only on a case's sub-pages (its report), which have no trail.
  // A home tab names itself: Work and Study are not "Home" (finding 16).
  const leftLabel = homeTab ? homeBarLabel(homeTab) : isCase ? 'Case' : null;
  // Whether this address carries a breadcrumb trail. It depends on the route
  // alone, never on a name, so the bar's shape does not change as the names
  // land.
  const showsTrail = breadcrumbTrail(path, NO_BREADCRUMB_DATA) !== null;

  return (
    <div
      // Says the bar stands down on a phone, so a recording's band under it clears the notch itself (shell.css).
      data-v2-bar-stood-down={screenOwnsPhoneBar ? '' : undefined}
      className={cn(
        // The notch strip is painted by whichever bar is showing. It used to
        // ride the shell's header ROW, which meant a stood-down bar would have
        // left a dead padded strip above the screen (the trap the dock already
        // documents for the bottom edge).
        'v2-safe-top grid h-14 grid-cols-[1fr_auto_1fr] items-center gap-2 px-3',
        // ONE BAR ON A PHONE. Inside a channel the screen paints its own, so
        // this one gets out of the way below `md:` — see `screenOwnsPhoneBar`
        // above. A CSS variant, never a viewport hook.
        screenOwnsPhoneBar && 'max-md:hidden',
        // A trail route hides the centre from `md:` up (see `HeaderCenter`),
        // so the left column takes its room and the right keeps its own width.
        showsTrail && 'md:grid-cols-[minmax(0,1fr)_auto]',
      )}
    >
      {/* LEFT cluster. */}
      <div className="flex min-w-0 items-center gap-2">
        {/* Mobile: hamburger opens the drawer — on a TOP-LEVEL screen only. A
            screen you pushed into has one way out and it is back; two controls
            in one slot is the "three ways back" this pass exists to remove.
            The id is the focus-restore target for V2Drawer's onCloseAutoFocus
            (no SheetTrigger exists), and the drawer falls back to the shell's
            content region on a route that has no hamburger. */}
        {isPushed ? null : (
          <Button
            id="v2-nav-trigger"
            variant="ghost"
            size="icon"
            className={cn(
              'size-11 shrink-0 rounded-full md:hidden',
              isTopLevel && OPEN_BAR_CONTROL,
            )}
            aria-label="Open menu"
            onClick={() => setOpenMobile(true)}
          >
            <Menu className="size-5" />
          </Button>
        )}

        {/* The way out, in the slot the hamburger used to hold.
            Three cases, in the order they are decided:
             - a pushed screen from the table: its own back control, at EVERY
               width (a desktop reader lost their only "up" when the body chips
               went, and the rail cannot say "back to THIS case");
             - a collab route: the collab slot's chevron once the place has
               resolved, and a route-derived one until then. Both are a chevron
               in the same box, so nothing moves; only the address sharpens, and
               on `/spaces/{uuid}` it is `/spaces` either way;
             - anything else: the compact brand mark, exactly as before. */}
        {pushed ? (
          <PushedBack screen={pushed} override={back} open={isTopLevel} />
        ) : collabRoute.kind !== 'none' ? (
          collab ? (
            <CollabHeaderBack context={collab} />
          ) : (
            <CollabRouteBack />
          )
        ) : (
          <span className="flex shrink-0 items-center md:hidden">
            <LogoMark className="size-9" />
          </span>
        )}

        {/* Desktop: sidebar trigger + breadcrumb slot. The wordmark appears only
            while the rail is collapsed, so the brand never leaves the chrome and
            is never shown twice (reviewer finding). */}
        <SidebarTrigger className="-ml-1 hidden shrink-0 md:inline-flex" />
        {/* The channel-list toggle for the band where the space rail is not
            docked yet but the phone's centre cluster has already gone. */}
        {collab ? <CollabHeaderRailToggle context={collab} /> : null}
        {railCollapsed ? (
          <span className="hidden shrink-0 items-center md:flex">
            <LogoWordmark className="h-9" />
          </span>
        ) : null}
        {showsTrail ? (
          <V2Breadcrumb
            pathname={path}
            collab={collab}
            crumb={screen?.crumb ?? null}
          />
        ) : leftLabel ? (
          <>
            <Separator
              orientation="vertical"
              className="mr-1 hidden h-4 md:block"
            />
            <span className="hidden truncate text-sm text-muted-foreground md:inline">
              {leftLabel}
            </span>
          </>
        ) : null}
      </div>

      {/* CENTRE — home tabs on `/`, route context elsewhere (owner #43), and
          NOTHING on a top-level screen: its title lives in the page now. */}
      <HeaderCenter
        hiddenFromMd={showsTrail}
        isHome={isHome}
        isTopLevel={isTopLevel}
        pushed={pushed}
        expectsContext={expectsContext}
        title={title}
        confidential={confidential}
        place={place}
        collab={collab}
      />

      {/* RIGHT cluster — bell + overflow menu (owner #28). Uncrowded by decree.
          On a see-through bar both wear the solid circle: with no plate behind
          them a bare glyph reads as part of whatever is scrolling past. */}
      <div className="flex min-w-0 items-center justify-end gap-1">
        {/* The screen's one bar control (a statute's Contents), before the
            bell: always on screen, so nothing it opens has to float over the
            page. Its name is its tooltip and its accessible label. */}
        {barAction && BarIcon ? (
          <Button
            id={SCREEN_BAR_ACTION_ID}
            variant="ghost"
            size="icon"
            className={cn(
              'size-11 rounded-full text-muted-foreground md:size-9',
              !barAction.wide && 'min-[96rem]:hidden',
              isTopLevel && OPEN_BAR_CONTROL,
            )}
            aria-label={barAction.action.label}
            title={barAction.action.label}
            onClick={barAction.action.onSelect}
          >
            <BarIcon aria-hidden className="size-5 md:size-4" />
          </Button>
        ) : null}
        <V2NotificationBell
          signedIn={signedIn}
          className={isTopLevel ? OPEN_BAR_CONTROL : undefined}
        />
        <V2HeaderMenu className={isTopLevel ? OPEN_BAR_CONTROL : undefined} />
      </div>
    </div>
  );
}

/**
 * PushedBack — the one way out of a screen you pushed into.
 *
 * It is a `<Link>` and stays one: `useBackTo` keeps the real address (so
 * middle-click, long-press preview and a screen reader all still work) and
 * takes the history move ONLY when the parent really is the screen behind. A
 * reader who arrived from a notification with nothing behind them gets the push
 * they have always had, never a jump out of the app. A table entry with
 * `reach: 'anywhere'` (the inbox, whose chevron means "out") takes the history
 * move whenever any in-app screen is behind.
 *
 * The `override` is the screen's own answer where the address cannot have one
 * (a nested folder's parent, a draft note's stream). Address and label move
 * together, always: a control whose label disagrees with where it goes is the
 * bug this pass was sent to fix on `/spaces/{uuid}`.
 */
function PushedBack({
  screen,
  override,
  open = false,
}: {
  screen: PushedScreen;
  override: { href: string; label: string } | null;
  /** On an open bar (a case) it is a round solid button, as the bar's others are. */
  open?: boolean;
}) {
  const back = useBackTo(override?.href ?? screen.backHref, screen.reach ?? 'parent');
  return (
    <Button
      asChild
      variant="ghost"
      size="icon"
      className={cn('size-11 shrink-0 rounded-full text-muted-foreground md:size-9', open && OPEN_BAR_CONTROL)}
    >
      <Link {...back} aria-label={override?.label ?? screen.backLabel}>
        <ChevronLeft aria-hidden className="size-5" />
      </Link>
    </Button>
  );
}

/**
 * The collab routes' back control BEFORE their context has been published.
 *
 * The frame publishes a richer answer a moment later (a thread's parent
 * channel, the space a channel belongs to) and `CollabHeaderBack` replaces this
 * with it. Until then the only place this bar can honestly promise is the
 * spaces list, which is also the FINAL answer on `/spaces/{uuid}` — so on the
 * one route where a phone can see this, the address never changes at all.
 *
 * It exists because the alternative was worse: the slot used to fall back to
 * the brand mark, so a cold landing in a space painted a logo where the way out
 * belongs and then swapped it for a chevron.
 */
function CollabRouteBack() {
  const back = useBackTo('/spaces');
  return (
    <Button
      asChild
      variant="ghost"
      size="icon"
      className="size-9 shrink-0 rounded-full text-muted-foreground lg:hidden"
    >
      <Link {...back} aria-label="Back to your spaces">
        <ChevronLeft aria-hidden className="size-5" />
      </Link>
    </Button>
  );
}

/**
 * HeaderCenter — the bar's centre slot. Home (`/`) shows the Chat|Work|Study tabs;
 * every other route shows its published context (owner #43). Both live as two
 * layers GRID-STACKED in one cell (`col/row-start-1`), so the swap is a pure
 * opacity CROSS-FADE — inherently symmetric in both directions, with no
 * orchestration (no setState-in-effect) and no keyed enter-only remount (owner
 * #24). Stacking (not `position:absolute`) keeps both layers in flow, so the cell
 * holds a stable width and nothing jumps. The inactive layer is `inert`, so the
 * hidden HomeTabs never sits in the tab order / a11y tree while a conversation is
 * open (and the hidden context never does on home). `motion-reduce` disables the
 * fade; the swap is then instant but still correct.
 *
 * On a PUSHED screen the centre is answered by the route table instead, and only
 * below `md:` — see {@link PushedCentre}.
 *
 * On a TOP-LEVEL screen it is answered with nothing at all, at every width. The
 * home is the single exception and the reason the two layers still exist: the
 * Chat|Work|Study strip is a product CONTROL (owner #34), not a title, so it is
 * the one thing that rides a see-through bar. Every other top-level screen
 * prints its title in the page body (`ScreenTitle`), which is why they stopped
 * publishing a header context — a bar that still had one would put the reader's
 * screen name on the pixels twice.
 *
 * On a TRAIL route it is hidden from `md:` up, where it is empty anyway, so the
 * breadcrumb can use the room (Arthur, 16 October 2026).
 */
function HeaderCenter({
  hiddenFromMd,
  isHome,
  isTopLevel,
  pushed,
  expectsContext,
  title,
  confidential,
  place,
  collab,
}: {
  /** A trail route: the breadcrumb takes this room from `md:` up. */
  hiddenFromMd: boolean;
  isHome: boolean;
  /** True on a screen the reader did NOT push into (`top-level-route.ts`). */
  isTopLevel: boolean;
  /** Non-null on a screen the reader pushed into (`pushed-route.ts`). */
  pushed: PushedScreen | null;
  expectsContext: boolean;
  title: string | null;
  confidential: boolean;
  /** The quiet line under the title: the place the screen's thing is in. */
  place: HeaderPlace | null;
  /** Inside a space the centre carries the place, not just the title. */
  collab: CollabHeaderContext | null;
}) {
  return (
    <div className={cn('grid min-w-0 place-items-center', hiddenFromMd && 'md:hidden')}>
      <div
        data-active={isHome}
        inert={!isHome || undefined}
        className="col-start-1 row-start-1 transition-opacity duration-200 motion-reduce:transition-none data-[active=false]:pointer-events-none data-[active=false]:opacity-0"
      >
        <HomeTabs />
      </div>
      <div
        data-active={!isHome}
        inert={isHome || undefined}
        className="col-start-1 row-start-1 transition-opacity duration-200 motion-reduce:transition-none data-[active=false]:pointer-events-none data-[active=false]:opacity-0"
      >
        {isHome || isTopLevel ? null : collab ? (
          <CollabHeaderTitle context={collab} />
        ) : pushed ? (
          <PushedCentre pushed={pushed} title={title} />
        ) : (
          <RouteContext
            title={title}
            confidential={confidential}
            expectsContext={expectsContext}
            place={place}
          />
        )}
      </div>
    </div>
  );
}

/**
 * PushedCentre — what a pushed screen's bar says, and at which widths.
 *
 * BELOW `md:` ONLY. From `md:` up the page shows its own heading and this goes
 * `display:none`, which takes it out of the accessibility tree with the pixels,
 * so the reader meets exactly one title at every width. That is the same
 * contract the channel screen already runs on, applied to the rest of the
 * product.
 *
 * A document screen (`kind: 'none'`) renders nothing at any width: its masthead
 * IS its title. Rendering nothing here rather than an empty box keeps the
 * centre column at zero width, so the back control and the right cluster sit
 * where a two-item bar should put them.
 */
function PushedCentre({
  pushed,
  title,
}: {
  pushed: PushedScreen;
  /** The published route title — read only when the screen asked for it. */
  title: string | null;
}) {
  const slot = pushed.title;
  if (slot.kind === 'none') return null;
  return (
    <div className="md:hidden">
      <RouteContext
        title={slot.kind === 'fixed' ? slot.text : title}
        confidential={false}
        // A fixed title is known before the first paint; a scrolled one is the
        // page heading's while that heading is on screen. Neither shimmers.
        expectsContext={false}
      />
    </div>
  );
}

/**
 * RouteContext — the non-home centre payload: the published route title, with a
 * quiet title-shaped shimmer while it is still null on a context-expecting route
 * (skeleton-first — never empty-then-pop, never a placeholder string), and a
 * compact confidential badge when flagged. Skeleton and title are grid-stacked in
 * a FIXED-width box, so the null→title resolve is a jank-free opacity cross-fade
 * (the box never changes width) and the title wraps or truncates rather than
 * shoving the side clusters. A later title→title update (async name generation)
 * swaps in place inside that stable box — no layout shift.
 *
 * ── BELOW `md:` THE BOX IS THE WHOLE CENTRE TRACK (design round 4) ────────
 * The box was 96px wide below 400px, the 320px floor's budget, so on a 390px
 * phone a chat read "In one sente..." over "Contract Revie..." with 70px of
 * the track unused. Below `md:` the side clusters are fixed: the 88px nav
 * cluster and the 92px actions cluster (the HomeTabs docblock), and equal
 * `1fr` sides make each track as wide as the wider one. So the centre is the
 * viewport less the bar's 24px padding, its two 8px gaps and two 92px tracks:
 * `100vw - 14rem`, 96px at 320px as before, 136px at 360px, 166px at 390px.
 * The title takes up to two lines there, at 13px, which the 56px bar holds
 * with the place line under it (2 × 16 + 16); a title longer than two lines
 * ends in an ellipsis. From `md:` up it stays one line, and the box steps up
 * at `lg:` and `xl:` so a desktop chat's title reads whole as well.
 */
function RouteContext({
  title,
  confidential,
  expectsContext,
  place = null,
}: {
  title: string | null;
  confidential: boolean;
  expectsContext: boolean;
  /** The line under the title, when the screen published one. */
  place?: HeaderPlace | null;
}) {
  const showTitle = title !== null;
  const showSkeleton = !showTitle && expectsContext;
  const hasContent = showTitle || showSkeleton;

  return (
    <div
      className={cn(
        'grid place-items-center',
        hasContent
          ? 'w-[calc(100vw-14rem)] md:w-72 lg:w-[26rem] xl:w-[32rem]'
          : 'w-0',
      )}
    >
      {/* Title-shaped shimmer (skeleton-first). */}
      <div
        aria-hidden
        data-active={showSkeleton}
        className="col-start-1 row-start-1 w-full transition-opacity duration-200 motion-reduce:transition-none data-[active=false]:opacity-0"
      >
        <div className="mx-auto h-4 w-3/4 animate-pulse rounded-full bg-muted" />
      </div>
      {/* Resolved title + optional confidential badge, and the place under
          them when there is one. */}
      <div
        data-active={showTitle}
        className="col-start-1 row-start-1 flex w-full min-w-0 flex-col items-center transition-opacity duration-200 motion-reduce:transition-none data-[active=false]:opacity-0"
      >
        <div className="flex w-full min-w-0 items-center justify-center">
          <span className="min-w-0 text-center font-medium text-foreground max-md:line-clamp-2 max-md:text-balance max-md:text-[13px] max-md:leading-4 md:truncate md:text-sm">
            {title}
          </span>
          <ConfidentialBadge on={confidential} />
        </div>
        <HeaderPlaceLine place={showTitle ? place : null} />
      </div>
    </div>
  );
}

/**
 * HeaderPlaceLine — the space a chat is in, under its title, as a link to the
 * space (Spaces F3). It opens and closes on the grid-rows collapse the upload
 * tray and the confidential badge's siblings use, so the title eases up by
 * half a line instead of jumping when the chat's record lands.
 *
 * The LAST place is held while the line closes (adjusted during render, the
 * sanctioned reset), so its text does not vanish a frame before its height
 * does. Closed, it is `inert` and `aria-hidden`: nothing invisible takes focus.
 */
function HeaderPlaceLine({ place }: { place: HeaderPlace | null }) {
  const [shown, setShown] = useState<HeaderPlace | null>(place);
  if (place !== null && place !== shown) setShown(place);
  const open = place !== null;

  return (
    <div
      aria-hidden={!open}
      inert={!open || undefined}
      className={cn(
        'grid w-full transition-[grid-template-rows,opacity] duration-200 ease-out motion-reduce:transition-none',
        open ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0',
      )}
    >
      <div className="flex min-h-0 justify-center overflow-hidden">
        {shown ? (
          <Link
            href={shown.href}
            aria-label={`Open the space ${shown.label}`}
            className={cn(
              'v2-interactive inline-flex min-w-0 max-w-full items-center gap-1 rounded text-[11px] leading-4 text-muted-foreground transition-colors hover:text-foreground',
              FOCUS_RING,
            )}
          >
            <Blocks aria-hidden className="size-3 shrink-0" />
            <span className="min-w-0 truncate">{shown.label}</span>
          </Link>
        ) : null}
      </div>
    </div>
  );
}

/**
 * ConfidentialBadge — a compact emerald ShieldCheck marker, the header-scale echo
 * of the conversation surface's confidential language (ConversationScreen uses the
 * same ShieldCheck + emerald-500/emerald-700/400 palette), legible in both themes.
 * It expands + opacity-fades in and out SYMMETRICALLY (owner #24), so flagging (or
 * clearing) confidential is never an abrupt pop; collapsed it reserves no width and
 * is removed from the a11y tree (`aria-hidden`).
 */
function ConfidentialBadge({ on }: { on: boolean }) {
  return (
    <span
      aria-hidden={!on}
      className={cn(
        'inline-flex shrink-0 items-center overflow-hidden transition-[max-width,opacity,margin] duration-200 motion-reduce:transition-none',
        on ? 'ml-1.5 max-w-6 opacity-100' : 'ml-0 max-w-0 opacity-0',
      )}
    >
      <span
        title="Confidential"
        className="inline-flex size-5 shrink-0 items-center justify-center rounded-full border border-emerald-500/20 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
      >
        <ShieldCheck className="size-3" aria-hidden />
        <span className="sr-only">Confidential</span>
      </span>
    </span>
  );
}
