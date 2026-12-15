'use client';

import { useState } from 'react';
import Link from 'next/link';
import type { Editor } from '@tiptap/react';
import {
  ArrowUpRight,
  Check,
  ChevronDown,
  CircleEllipsis,
  Copy,
  Download,
  FolderPlus,
  History,
  Loader2,
  MoreHorizontal,
  Search,
} from 'lucide-react';

import type { DocumentExportFormat } from '@/lib/api/export';
import { cn } from '@/lib/utils';
import type { ConversationSpaceRef } from '@/types/chat';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { FOCUS_RING } from '@/v2/shell/designs/modules';
import { FolderPicker } from '@/v2/features/folders/picker/FolderPicker';
import { PILL_TRIGGER } from '@/v2/features/notes/editor/ToolbarButton';
import { SaveIndicator } from '@/v2/features/notes/editor/SaveIndicator';
import type { AutosaveView } from '@/v2/features/notes/editor/use-autosave';
import { useNoteExport } from '@/v2/features/notes/use-note-export';
import { useDraftDownload } from './use-draft-download';

/**
 * What the reader can do with a draft, beside its title (Arthur's six
 * screens, 10 December 2026, thread a5deb9ab): the save state, a download
 * button, and the ··· menu.
 *
 *   phone     the sheet's header: close, title, download, ··· (DraftHeaderActions)
 *   computer  the right of the panel's one bar, after the formatting: download
 *             and ··· (DraftSaveControl); the bar keeps its own formatting ···
 *
 * DOWNLOAD (screen 3): "Download as" Word or PDF. A draft saved as a note
 * downloads as the note, which the server renders (fonts and all); a draft
 * with nothing saved (an older version, a confidential chat, a note the reader
 * deleted, one not reached, staff reading the owner's) downloads as it stands
 * on screen, with no note made.
 *
 * ··· (screen 6): "In your notes" with Open note, Version history and Save to
 * folder; on a phone also Copy text and Find and replace, which the phone has
 * nowhere else (Arthur, 10 December 2026, 11:50 UTC: "header ..."). Every
 * draft is a note and autosaves as the reader types, so there is no Save
 * button; the note editor's `SaveIndicator` says when a save runs or fails.
 */

/** The panel's downloads and the folder picker's open state, for either place. */
export function useDraftTools(editor: Editor | null, title: string) {
  const [folderOpen, setFolderOpen] = useState(false);
  const downloads = useDraftDownload(editor, title);
  return { downloads, folderOpen, setFolderOpen };
}

export type DraftTools = ReturnType<typeof useDraftTools>;

/**
 * The draft panel's menus: its own surface (draft-panel.css), as wide as the
 * longest row so no row wraps, and never wider than the screen.
 */
export const DRAFT_MENU = 'v2-draft-menu w-max min-w-56 max-w-[calc(100vw-1rem)]';

/** The note a draft is, where there is one. */
export interface DraftNoteRef {
  id: number;
  slug: string;
}

interface DraftActionsProps {
  tools: DraftTools;
  /** The draft's note, or `null` where nothing is saved. */
  note: DraftNoteRef | null;
  /** The note's autosave, while the reader edits it; `null` when nothing saves from here. */
  autosave: (Pick<AutosaveView, 'status' | 'savedAt' | 'failure' | 'retryScheduled'> & { onRetry: () => void }) | null;
  space: ConversationSpaceRef | null;
  /** Opens the note's version history; `null` for a reader who may not edit (the server refuses them it). */
  onHistory: (() => void) | null;
}

/** The phone's ··· also holds the draft's text tools. */
interface SheetTextTools {
  /** Copies the draft's text; `null` before the editor is ready. */
  editor: Editor | null;
  /** Opens Find and replace; `null` where the draft cannot be edited. */
  onFind: (() => void) | null;
}

function folderLabel(space: ConversationSpaceRef | null): string {
  return space ? 'Save to Space folder' : 'Save to folder';
}

/** Copy the draft as it now reads, as plain text, for pasting elsewhere; "Copied" for a moment after. */
export function useCopyText(editor: Editor | null) {
  const [copied, setCopied] = useState(false);
  const copy = () => {
    if (!editor) return;
    void navigator.clipboard.writeText(editor.getText({ blockSeparator: '\n\n' })).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    });
  };
  return { copied, copy };
}

/** The phone header's buttons: 40px, round, the header's own ink. */
const HEADER_BUTTON = cn(
  'v2-interactive flex size-10 shrink-0 items-center justify-center rounded-full text-foreground/80 transition-colors hover:bg-secondary hover:text-foreground',
  'disabled:pointer-events-none disabled:opacity-40',
  FOCUS_RING,
);

/** The right of the computer's bar: the save state, download, then the note's menu. Inside `@container/draft`. */
export function DraftSaveControl({ tools, note, autosave, space, onHistory }: DraftActionsProps) {
  return (
    <div className="hidden shrink-0 items-center gap-1 xl:flex">
      {autosave ? <SaveIndicator {...autosave} /> : null}
      <DraftDownloadMenu tools={tools} note={note} place="bar" />
      {note ? (
        <NoteMenu
          note={note}
          saving={autosave !== null}
          folder={folderLabel(space)}
          onFolder={() => tools.setFolderOpen(true)}
          onHistory={onHistory}
          text={null}
          place="bar"
        />
      ) : onHistory ? (
        // Staff in the admin view read the owner's history here (the owner has it in the note's menu).
        <Tooltip>
          <TooltipTrigger asChild>
            <button type="button" onClick={onHistory} aria-label="Version history" className={cn(PILL_TRIGGER, 'size-7.5', FOCUS_RING)}>
              <History aria-hidden className="size-4" />
            </button>
          </TooltipTrigger>
          <TooltipContent side="bottom" sideOffset={6}>
            Version history
          </TooltipContent>
        </Tooltip>
      ) : null}
    </div>
  );
}

/**
 * The phone sheet's header buttons, after the title (screens 1 and 2): the
 * save state, download, and ···. Not drawn on a computer, where the sheet's
 * header is hidden and the bar holds the same.
 */
export function DraftHeaderActions({ tools, note, autosave, space, onHistory, editor, onFind }: DraftActionsProps & SheetTextTools) {
  return (
    <div className="flex shrink-0 items-center gap-0.5 xl:hidden">
      {/* Only a failed save: the title's second line already says "Editing · saved as you type" (screen 2). */}
      {autosave?.status === 'error' ? <SaveIndicator {...autosave} reserve={false} /> : null}
      <DraftDownloadMenu tools={tools} note={note} place="header" />
      {note ? (
        <NoteMenu
          note={note}
          saving={autosave !== null}
          folder={folderLabel(space)}
          onFolder={() => tools.setFolderOpen(true)}
          onHistory={onHistory}
          text={{ editor, onFind }}
          place="header"
        />
      ) : (
        <SheetMoreMenu editor={editor} onFind={onFind} onHistory={onHistory} />
      )}
    </div>
  );
}

/**
 * Where a download or ··· button sits: the computer's bar, the phone's
 * header, or the chat's draft card (screen 5: a square filled button, left of
 * Open; download only).
 */
export type Place = 'bar' | 'header' | 'card';

/** The chat card's download button: 40px square, filled, as tall as Open. */
const CARD_BUTTON = cn(
  'v2-interactive flex size-10 shrink-0 items-center justify-center rounded-xl bg-secondary text-foreground transition-colors hover:bg-primary/15 hover:text-primary',
  'disabled:pointer-events-none disabled:opacity-40',
  FOCUS_RING,
);

/** The download button and its "Download as" menu (screen 3), for a note or the draft as it stands. */
function DraftDownloadMenu({ tools, note, place }: { tools: DraftTools; note: DraftNoteRef | null; place: Place }) {
  if (note) return <NoteDownloadMenu slug={note.slug} place={place} />;
  const { download, downloading } = tools.downloads;
  return <DownloadMenu place={place} busy={downloading !== null} onDownload={(format) => void download(format)} />;
}

/** A saved draft downloads as its note, which the server renders. */
export function NoteDownloadMenu({ slug, place }: { slug: string; place: Place }) {
  const { download, exporting } = useNoteExport(slug);
  return <DownloadMenu place={place} busy={exporting} onDownload={(format) => void download(format)} />;
}

export function DownloadMenu({
  place,
  busy,
  onDownload,
}: {
  place: Place;
  /** A download runs: the button spins and the rows wait. */
  busy: boolean;
  onDownload: (format: DocumentExportFormat) => void;
}) {
  const icon = busy ? (
    <Loader2 aria-hidden className={cn(place === 'bar' ? 'size-[15px]' : 'size-5', 'motion-safe:animate-spin')} />
  ) : (
    <Download aria-hidden className={place === 'bar' ? 'size-[15px]' : 'size-5'} />
  );
  return (
    <DropdownMenu>
      <Tooltip>
        <TooltipTrigger asChild>
          <DropdownMenuTrigger
            aria-label="Download"
            className={
              place === 'header'
                ? HEADER_BUTTON
                : place === 'card'
                  ? CARD_BUTTON
                  : cn(PILL_TRIGGER, 'h-7.5 gap-1 px-2 text-[13px] font-medium', FOCUS_RING)
            }
          >
            {icon}
            {place === 'bar' ? <ChevronDown aria-hidden className="size-3.5 opacity-70" /> : null}
          </DropdownMenuTrigger>
        </TooltipTrigger>
        <TooltipContent side="bottom" sideOffset={6}>
          Download
        </TooltipContent>
      </Tooltip>
      <DropdownMenuContent align="end" className={DRAFT_MENU}>
        <DropdownMenuLabel className="px-2.5 pt-2 pb-1 text-[12px] text-muted-foreground">Download as</DropdownMenuLabel>
        <DropdownMenuItem disabled={busy} onSelect={() => onDownload('docx')}>
          <Download aria-hidden className="size-4 text-foreground/62" />
          Word
          <DropdownMenuShortcut>.docx</DropdownMenuShortcut>
        </DropdownMenuItem>
        <DropdownMenuItem disabled={busy} onSelect={() => onDownload('pdf')}>
          <Download aria-hidden className="size-4 text-foreground/62" />
          PDF
          <DropdownMenuShortcut>.pdf</DropdownMenuShortcut>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** The ··· trigger: the bar's 30px soft button, or the header's 40px round one (screen 1). */
function MoreTrigger({ place, label }: { place: Place; label: string }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <DropdownMenuTrigger aria-label={label} className={place === 'header' ? HEADER_BUTTON : cn(PILL_TRIGGER, 'size-7.5', FOCUS_RING)}>
          {place === 'header' ? (
            <CircleEllipsis aria-hidden className="size-[22px]" />
          ) : (
            <MoreHorizontal aria-hidden className="size-[17px]" />
          )}
        </DropdownMenuTrigger>
      </TooltipTrigger>
      <TooltipContent side="bottom" sideOffset={6}>
        {label}
      </TooltipContent>
    </Tooltip>
  );
}

/**
 * The note's menu (screen 6): "In your notes", then Open note, Version
 * history and Save to folder. On a phone, Copy text and Find and replace
 * follow (`text`). Word and PDF are the download button's.
 */
function NoteMenu({
  note,
  saving,
  folder,
  onFolder,
  onHistory,
  text,
  place,
}: {
  note: DraftNoteRef;
  /** The reader's edits save into it from here. */
  saving: boolean;
  folder: string;
  onFolder: () => void;
  onHistory: (() => void) | null;
  /** The phone's text tools, or `null` on a computer, whose bar has its own. */
  text: SheetTextTools | null;
  place: Place;
}) {
  return (
    <DropdownMenu>
      <MoreTrigger place={place} label="Draft note" />
      <DropdownMenuContent align="end" className={DRAFT_MENU}>
        <DropdownMenuLabel className="px-2.5 pt-2 pb-1.5 text-[11.5px]">
          <span className="mb-px block text-[12.5px] font-semibold text-foreground">In your notes</span>
          {saving ? 'Edits save as you type, and Lawexa sees them.' : 'Lawexa’s versions and your edits are kept.'}
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link href={`/notes/${note.slug}`}>
            <ArrowUpRight aria-hidden className="size-4 text-foreground/62" />
            Open note
          </Link>
        </DropdownMenuItem>
        {onHistory ? (
          <DropdownMenuItem onSelect={onHistory}>
            <History aria-hidden className="size-4 text-foreground/62" />
            Version history
          </DropdownMenuItem>
        ) : null}
        <DropdownMenuItem onSelect={onFolder}>
          <FolderPlus aria-hidden className="size-4 text-foreground/62" />
          {folder}
        </DropdownMenuItem>
        {text ? <TextToolItems {...text} /> : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** The phone's ··· where nothing is saved: the text tools, and staff's history of the owner's note. */
function SheetMoreMenu({ editor, onFind, onHistory }: SheetTextTools & { onHistory: (() => void) | null }) {
  return (
    <DropdownMenu>
      <MoreTrigger place="header" label="More" />
      <DropdownMenuContent align="end" className={DRAFT_MENU}>
        {onHistory ? (
          <DropdownMenuItem onSelect={onHistory}>
            <History aria-hidden className="size-4 text-foreground/62" />
            Version history
          </DropdownMenuItem>
        ) : null}
        <TextToolItems editor={editor} onFind={onFind} separate={onHistory !== null} />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Copy text, and Find and replace where the draft can be edited, under a rule when rows come before them. */
function TextToolItems({ editor, onFind, separate = true }: SheetTextTools & { separate?: boolean }) {
  const { copied, copy } = useCopyText(editor);
  return (
    <>
      {separate ? <DropdownMenuSeparator /> : null}
      {/* The menu stays open after a copy, so "Copied" is seen. */}
      <DropdownMenuItem
        disabled={!editor}
        onSelect={(event) => {
          event.preventDefault();
          copy();
        }}
      >
        {copied ? <Check aria-hidden className="size-4 text-foreground/62" /> : <Copy aria-hidden className="size-4 text-foreground/62" />}
        {copied ? 'Copied' : 'Copy text'}
      </DropdownMenuItem>
      {onFind ? (
        <DropdownMenuItem onSelect={onFind}>
          <Search aria-hidden className="size-4 text-foreground/62" />
          Find and replace
        </DropdownMenuItem>
      ) : null}
    </>
  );
}

/** The one folder picker, for either place's Save to folder. */
export function DraftFolderPicker({
  tools,
  note,
  space,
}: {
  tools: DraftTools;
  note: DraftNoteRef | null;
  space: ConversationSpaceRef | null;
}) {
  if (!note) return null;
  return (
    <FolderPicker
      target={{ type: 'note', contentId: note.id }}
      title={folderLabel(space)}
      space={space ?? undefined}
      open={tools.folderOpen}
      onOpenChange={tools.setFolderOpen}
    />
  );
}
