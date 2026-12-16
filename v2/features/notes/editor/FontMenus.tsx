'use client';

import { useEditorState, type Editor } from '@tiptap/react';
import { ChevronDown, Minus, Plus } from 'lucide-react';

import { cn } from '@/lib/utils';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { FOCUS_RING } from '@/v2/shell/designs/modules';
import { FONT_STYLE } from './font-style';
import { PILL_TRIGGER } from './ToolbarButton';
import { HOUSE_FONT_LABEL, NOTE_FONTS, NOTE_SIZES, noteFont, noteSize, type NoteFont, type NoteSize } from '@/lib/notes/note-fonts';

/**
 * FontMenu and SizeMenu — the toolbar's font type and size (the draft editor,
 * Stay 23 October 2026), each a dropdown like the text style one
 * (StyleSelect.tsx): it names what is under the caret, a choice SETS it, and
 * closing hands focus back to the editor. "Default" goes back to the house
 * font or size, which carries no attribute at all.
 *
 * Each font's name is set in that font, so the reader sees what they pick.
 *
 * FontSizeMenu is the two in one control, for the draft panel's bar
 * (take B, Stay 24 October 2026): the trigger reads "Times New Roman 14", the
 * name in its own face, and one menu holds both lists.
 *
 * The draft's phone row (Arthur's screen 4, 10 December 2026) has FontMenu
 * `compact` ("Font" until one is set) and SizeStepper, − 12 +.
 */

const TRIGGER = cn(
  'v2-interactive inline-flex h-8 shrink-0 items-center justify-between gap-1 rounded-lg px-2 text-sm text-foreground',
  'transition-colors duration-150 hover:bg-secondary/70 disabled:pointer-events-none disabled:opacity-40',
  'data-[state=open]:bg-secondary',
  FOCUS_RING,
);

const FONT_FACE: Readonly<Record<NoteFont, string>> = {
  'Times New Roman': "font-['Times_New_Roman',Times,serif]",
  Arial: 'font-[Arial,Helvetica,sans-serif]',
  Georgia: 'font-[Georgia,serif]',
};

const DEFAULT_VALUE = 'default';

function useFontState(editor: Editor): { font: NoteFont | null; size: NoteSize | null; disabled: boolean } {
  return (
    useEditorState({
      editor,
      selector: ({ editor: instance }) => {
        const attributes = instance.getAttributes(FONT_STYLE);
        return {
          font: noteFont(attributes.font),
          size: noteSize(attributes.size),
          disabled: instance.isActive('codeBlock'),
        };
      },
    }) ?? { font: null, size: null, disabled: false }
  );
}

export function FontMenu({ editor, compact = false }: { editor: Editor; compact?: boolean }) {
  const { font, disabled } = useFontState(editor);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        disabled={disabled}
        aria-label={`Font: ${font ?? HOUSE_FONT_LABEL}`}
        onMouseDown={(event) => event.preventDefault()}
        // 9.5rem holds "Times New Roman" without an ellipsis; the phone row's is as wide as its word.
        className={cn(TRIGGER, compact ? 'h-9 max-w-[7.5rem] text-[15px]' : 'w-[9.5rem]')}
      >
        <span className={cn('truncate', font && FONT_FACE[font])}>
          {font ?? (compact ? 'Font' : HOUSE_FONT_LABEL)}
        </span>
        <ChevronDown aria-hidden className="size-4 shrink-0 text-muted-foreground" />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        className="w-52"
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          editor.commands.focus();
        }}
      >
        <DropdownMenuRadioGroup value={font ?? DEFAULT_VALUE}>
          <DropdownMenuRadioItem value={DEFAULT_VALUE} onSelect={() => editor.chain().focus().setNoteFont(null).run()}>
            {HOUSE_FONT_LABEL}
          </DropdownMenuRadioItem>
          {NOTE_FONTS.map((option) => (
            <DropdownMenuRadioItem
              key={option}
              value={option}
              onSelect={() => editor.chain().focus().setNoteFont(option).run()}
              className={FONT_FACE[option]}
            >
              {option}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function SizeMenu({ editor }: { editor: Editor }) {
  const { size, disabled } = useFontState(editor);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        disabled={disabled}
        aria-label={`Size: ${size ? `${size} point` : HOUSE_FONT_LABEL}`}
        onMouseDown={(event) => event.preventDefault()}
        className={cn(TRIGGER, 'w-[4.5rem] tabular-nums')}
      >
        <span className="truncate">{size ?? '–'}</span>
        <ChevronDown aria-hidden className="size-4 shrink-0 text-muted-foreground" />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        className="w-32"
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          editor.commands.focus();
        }}
      >
        <DropdownMenuRadioGroup value={size ? String(size) : DEFAULT_VALUE}>
          <DropdownMenuRadioItem value={DEFAULT_VALUE} onSelect={() => editor.chain().focus().setNoteSize(null).run()}>
            {HOUSE_FONT_LABEL}
          </DropdownMenuRadioItem>
          {NOTE_SIZES.map((option) => (
            <DropdownMenuRadioItem
              key={option}
              value={String(option)}
              onSelect={() => editor.chain().focus().setNoteSize(option).run()}
              className="tabular-nums"
            >
              {option} pt
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function FontSizeMenu({ editor, menuClassName }: { editor: Editor; menuClassName?: string }) {
  const { font, size, disabled } = useFontState(editor);
  const name = font ?? HOUSE_FONT_LABEL;
  return (
    <DropdownMenu>
      <Tooltip>
        <TooltipTrigger asChild>
          <DropdownMenuTrigger
            disabled={disabled}
            aria-label={`Font and size: ${name}, ${size ? `${size} point` : `${HOUSE_FONT_LABEL} size`}`}
            onMouseDown={(event) => event.preventDefault()}
            className={cn(PILL_TRIGGER, 'gap-1.5 pr-1.75 pl-2.25 text-[13px] text-foreground', FOCUS_RING)}
          >
            <span className={cn('max-w-[9.5rem] truncate', font && cn(FONT_FACE[font], 'text-sm'))}>{name}</span>
            {size ? <span className="text-muted-foreground tabular-nums">{size}</span> : null}
            <ChevronDown aria-hidden className="size-3.25 shrink-0 text-muted-foreground" />
          </DropdownMenuTrigger>
        </TooltipTrigger>
        <TooltipContent side="bottom" sideOffset={6}>
          Font and size
        </TooltipContent>
      </Tooltip>
      <DropdownMenuContent
        align="start"
        className={cn('w-52', menuClassName)}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          editor.commands.focus();
        }}
      >
        <DropdownMenuLabel>Font</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={font ?? DEFAULT_VALUE}>
          <DropdownMenuRadioItem value={DEFAULT_VALUE} onSelect={() => editor.chain().focus().setNoteFont(null).run()}>
            {HOUSE_FONT_LABEL}
          </DropdownMenuRadioItem>
          {NOTE_FONTS.map((option) => (
            <DropdownMenuRadioItem
              key={option}
              value={option}
              onSelect={() => editor.chain().focus().setNoteFont(option).run()}
              className={FONT_FACE[option]}
            >
              {option}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        <DropdownMenuLabel>Size</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={size ? String(size) : DEFAULT_VALUE}>
          <DropdownMenuRadioItem value={DEFAULT_VALUE} onSelect={() => editor.chain().focus().setNoteSize(null).run()}>
            {HOUSE_FONT_LABEL}
          </DropdownMenuRadioItem>
          {NOTE_SIZES.map((option) => (
            <DropdownMenuRadioItem
              key={option}
              value={String(option)}
              onSelect={() => editor.chain().focus().setNoteSize(option).run()}
              className="tabular-nums"
            >
              {option} pt
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/**
 * The size as − 12 +, one step along NOTE_SIZES a tap. The house size has no
 * number of its own (it carries no attribute), so it reads "–" and steps out
 * from 12, the size most documents use: + gives 14, − gives 11.
 */
export function SizeStepper({ editor }: { editor: Editor }) {
  const { size, disabled } = useFontState(editor);
  const at = size === null ? null : NOTE_SIZES.indexOf(size);
  const middle = NOTE_SIZES.indexOf(12);
  const smaller = at === null ? NOTE_SIZES[middle - 1] : at > 0 ? NOTE_SIZES[at - 1] : null;
  const larger = at === null ? NOTE_SIZES[middle + 1] : at < NOTE_SIZES.length - 1 ? NOTE_SIZES[at + 1] : null;
  const step = (to: NoteSize | null) => {
    if (to !== null) editor.chain().focus().setNoteSize(to).run();
  };
  const button = cn(
    'v2-interactive flex size-9 shrink-0 items-center justify-center rounded-lg text-foreground transition-colors',
    'hover:bg-background/70 disabled:pointer-events-none disabled:opacity-40',
    FOCUS_RING,
  );
  return (
    <div role="group" aria-label="Font size" className="flex h-9 shrink-0 items-center rounded-xl bg-secondary">
      <button
        type="button"
        aria-label={smaller ? `Smaller, ${smaller} point` : 'Smaller'}
        disabled={disabled || smaller === null}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => step(smaller)}
        className={button}
      >
        <Minus aria-hidden className="size-4" />
      </button>
      <span aria-live="polite" className="min-w-7 text-center text-[15px] tabular-nums">
        <span className="sr-only">Size </span>
        {size ?? '–'}
        {size === null ? <span className="sr-only">{HOUSE_FONT_LABEL}</span> : null}
      </span>
      <button
        type="button"
        aria-label={larger ? `Larger, ${larger} point` : 'Larger'}
        disabled={disabled || larger === null}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => step(larger)}
        className={button}
      >
        <Plus aria-hidden className="size-4" />
      </button>
    </div>
  );
}
